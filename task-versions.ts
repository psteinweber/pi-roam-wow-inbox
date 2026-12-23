// What the server keeps of each task to update it: its words, who it is for, and which task replaced it.
//
// Pi Roam lets neither a session nor a plugin's server part read what a request says, so the plugin keeps it: from the
// tool that sends a task, and for one sent before that, from the first person who opens it, read as that person.

import {
	allow,
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	checkValue,
	constant,
	deny,
	EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	int,
	invalid,
	isChordError,
	json,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	type RequestView,
	type SessionId,
	SessionRequests,
	SessionRequestWrites,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { othersAt } from "./giving.ts";
import { DAY_MS, TASK_DAYS, Task, type TaskInput, type TaskUpdate, TaskUpdates, TaskVersions } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { type Status, swapTask } from "./task-swap.ts";

/** Who a task is for: the people named, everyone it was for by default, or not known. */
const Audience = obj({ known: bool(), to: opt(arr(PersonId)) });
/** What a task says; `null` when an older version of this plugin's schema can't be read. */
const Words = union([Task.input, nul()]);

const Version = obj({
	request: str<RequestId>(),
	words: Words,
	why: str(),
	audience: Audience,
	/** When the first version was sent. */
	firstAt: EpochMs,
	/** The request it replaced, and the one that replaced it; `""` for none. */
	previous: str(),
	next: str(),
	/** The tool call that made it by an update; `""` for one that was sent. */
	call: str(),
});
type Version = Static<typeof Version>;
/** A task that was sent, not updated. */
const ALONE = { previous: "", next: "", call: "" };

const Versions = wowInboxPlugin.table("task-versions", {
	version: 1,
	columns: {
		request: str<RequestId>(),
		// Not checked here, so that a change to the task's own schema leaves this table as it is.
		words: str(),
		why: str(),
		audience: json(Audience, { version: 1 }),
		firstAt: int(),
		previous: str(),
		next: str(),
		call: str(),
	},
	key: ["request"],
});

/** Exported for the test of an update cut off halfway. */
export const VersionStore = wowInboxPlugin.local("task-version-store", {
	version: 1,
	params: {},
	members: {
		of: method(obj({ request: str<RequestId>() }), union([Version, nul()])),
		/** Keeps a task that isn't known yet; from the tool that `sent` it, also over what a page told. */
		keep: method(obj({ version: Version, sent: bool() })),
		/** Keeps `version` as the replacement of the task it names as `previous`. */
		link: method(Version),
		unlink: method(obj({ request: str<RequestId>(), next: str<RequestId>() })),
	},
});

const storedWords = (words: Version["words"]) => (words === null ? "" : JSON.stringify(words));

export function serveTaskVersions(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VersionStore, (_params, self) => {
		const versions = self.table(Versions);
		return {
			of: ({ request }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(versions, { request });
					if (row === undefined) return null;
					const words: unknown = row.words === "" ? null : JSON.parse(row.words);
					// Checked here: words of another version of the schema count as not known.
					const known = checkValue(Task.input, words) === undefined ? (words as TaskInput) : null;
					return { ...row, words: known, firstAt: row.firstAt as EpochMs };
				}, ctx),
			keep: ({ version, sent }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(versions, { request: version.request });
					if (row === undefined || (sent && row.previous === "" && row.next === ""))
						tx.put(versions, { ...version, words: storedWords(version.words) });
					return null;
				}, ctx),
			link: (version, ctx) =>
				self.tx(async (tx) => {
					tx.put(versions, { ...version, words: storedWords(version.words) });
					tx.update(versions, { request: version.previous as RequestId }, { next: version.request });
					return null;
				}, ctx),
			unlink: ({ request, next }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(versions, { request }))?.next === next) tx.update(versions, { request }, { next: "" });
					tx.delete(versions, { request: next });
					return null;
				}, ctx),
		};
	});
	host.serve(
		TaskUpdates,
		(_params, _principal, { session }, self) => {
			const store = self.get(VersionStore, {});
			/** One update after the other in a session: two at once would leave two new versions. */
			let last: Promise<unknown> = Promise.resolve();
			return {
				sent: async ({ request, input, why, to }, ctx) => {
					const row = await (await ctx.get(SessionRequests, { session })).read({ request }, ctx);
					if (row.type !== Task.name) throw notTask(request);
					const audience = { known: true, ...(to === undefined ? {} : { to }) };
					await store.keep(
						{ version: { request, words: input, why, audience, firstAt: row.raisedAt, ...ALONE }, sent: true },
						ctx,
					);
					return null;
				},
				update: (args, ctx) => {
					const done = last.then(() => update(args, session, store, ctx));
					last = done.catch(() => {});
					return done;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("wow-inbox: a session's worker only"),
				),
		},
	);
	host.serve(
		TaskVersions,
		(_params, _principal, { person }, self) => {
			const store = self.get(VersionStore, {});
			return {
				of: async ({ requests }, ctx) => {
					const found = await Promise.all(
						[...new Set(requests)].map(async (request) => {
							const view = await readAs(request, ctx);
							if (view?.type !== Task.name) return [];
							const version = await store.of({ request }, ctx);
							if (version === null) {
								if (view.outcome !== null || checkValue(Task.input, view.input) !== undefined) return [];
								const { why, raisedAt: firstAt } = view;
								const audience = await audienceOf(view, person, ctx);
								// Checked just now: `checkValue` doesn't narrow.
								const words = view.input as TaskInput;
								await store.keep(
									{ version: { request, words, why, audience, firstAt, ...ALONE }, sent: false },
									ctx,
								);
								return [];
							}
							const previous = version.previous as RequestId | "";
							const replaced = view.outcome?.kind === "closed" && version.next !== "";
							const current = replaced ? await currentOf(version, store, ctx) : "";
							const readable = async (other: RequestId | "") =>
								other !== "" && (await readAs(other, ctx)) !== undefined ? other : undefined;
							const [before, after] = await Promise.all([readable(previous), readable(current)]);
							return [
								{
									request,
									updated: previous !== "",
									replaced,
									...(before === undefined ? {} : { previous: before }),
									...(after === undefined ? {} : { current: after }),
								},
							];
						}),
					);
					return found.flat();
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" ? allow({ person: principal.person }) : deny("wow-inbox: a person only"),
				),
		},
	);
}

type Store = {
	of(args: { readonly request: RequestId }, ctx: typeof BACKGROUND_CONTEXT): Promise<Version | null>;
	link(args: Version, ctx: typeof BACKGROUND_CONTEXT): Promise<unknown>;
	unlink(
		args: { readonly request: RequestId; readonly next: RequestId },
		ctx: typeof BACKGROUND_CONTEXT,
	): Promise<unknown>;
};

/** The newest version after `version`. */
async function currentOf(version: Version, store: Store, ctx: typeof BACKGROUND_CONTEXT): Promise<RequestId | ""> {
	let current: RequestId | "" = "";
	for (let next = version.next; next !== ""; ) {
		current = next as RequestId;
		next = (await store.of({ request: current }, ctx))?.next ?? "";
	}
	return current;
}

/** `request` as the calling person may read it. */
async function readAs(request: RequestId, ctx: Ctx<PiRoamPrincipal>) {
	try {
		return await (await ctx.get(Request, { request })).read?.({}, ctx);
	} catch (error) {
		if (isChordError(error, "forbidden") || isChordError(error, "gone")) return undefined;
		throw error;
	}
}

/**
 * Who an open task is for, which Pi Roam tells by number only: the person alone, or everyone who may answer there, if
 * that is as many.
 */
async function audienceOf(
	view: RequestView,
	person: PersonId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Version["audience"]> {
	if (!view.canAnswer) return { known: false };
	const others = view.eligible === 1 ? [] : await othersAt(view.workspace, person, ctx);
	const to = [person, ...others.map((other) => other.person)];
	return to.length === view.eligible ? { known: true, to } : { known: false };
}

const notTask = (request: string) => invalid("args", `${request} is no task this session sent.`);

async function update(
	{ request, changes, origin, invocation }: TaskUpdate,
	session: SessionId,
	store: Store,
	ctx: Ctx<PiRoamPrincipal>,
) {
	// All held before the first step, and no step ends with the call: a Stop halfway must not leave two tasks.
	const requests = await ctx.get(SessionRequests, { session });
	const writes = await ctx.get(SessionRequestWrites, { session });
	const steady = BACKGROUND_CONTEXT;
	const asked = await requests.read({ request }, ctx).catch((error: unknown) => {
		throw isChordError(error, "forbidden") ? notTask(request) : error;
	});
	if (asked.type !== Task.name) throw notTask(request);
	const call = `${origin.conversation}:${invocation}:${origin.toolCall}`;
	const version = await store.of({ request }, ctx);
	const next = version?.next ? await store.of({ request: version.next as RequestId }, ctx) : null;
	if (asked.status !== "open") {
		// This call again, after a restart: it had finished.
		if (next?.call === call && next.words !== null) return { request: next.request, number: next.words.number };
		const current = version === null ? "" : await currentOf(version, store, ctx);
		throw invalid(
			"args",
			current === ""
				? `The task is not open any more (${asked.status}), so it can't be updated. If it was given or handed to ` +
						"someone else, it can't be changed from here."
				: `The task was updated before. Its request id is now ${current}: use that one.`,
		);
	}
	if (next !== null && next.call !== call) {
		// An earlier update was cut off for good with both open: only one stays.
		const how = (await writes.withdraw({ request: next.request }, steady)).status;
		if (how !== "closed") {
			await writes.withdraw({ request }, steady);
			throw invalid("args", `The person settled the task meanwhile (${how}). It wasn't changed.`);
		}
		await store.unlink({ request, next: next.request }, steady);
	}
	const words = version?.words ?? null;
	if (version === null || words === null)
		throw invalid(
			"args",
			"What this task says isn't known here, as it is from before updates existed. It can be updated once the person opened it.",
		);
	if (words.given !== undefined)
		throw invalid(
			"args",
			"The task was given to someone else, so it can't be changed. Answer in this conversation instead.",
		);
	if (!version.audience.known)
		throw invalid(
			"args",
			"It isn't known who the task was sent to, as it is from before updates existed. Withdraw it and send a new one.",
		);
	if (epochNow() > epochPlus(version.firstAt, TASK_DAYS * DAY_MS))
		throw invalid(
			"args",
			`The task was first sent more than ${TASK_DAYS} days ago, so it can't be updated any more. If it still matters, ` +
				"withdraw it and send a new one.",
		);
	const { why = version.why, due, ...texts } = changes;
	const { due: dueBefore, ...before } = words;
	const dueNow = due === undefined ? dueBefore : (due ?? undefined);
	const input: TaskInput = { ...before, ...texts, ...(dueNow === undefined ? {} : { due: dueNow }) };
	const same = (["title", "context", "steps", "due"] as const).every((name) => input[name] === words[name]);
	if (same && why === version.why) throw invalid("args", "The task says that already. Give the fields that change.");
	const { to } = version.audience;
	const swapped = await swapTask(request, {
		raise: () =>
			writes.raise({ type: Task.name, input, why, origin, invocation, ...(to === undefined ? {} : { to }) }, steady),
		link: (made) =>
			store.link(
				{
					request: made,
					words: input,
					why,
					audience: version.audience,
					firstAt: version.firstAt,
					previous: request,
					next: "",
					call,
				},
				steady,
			),
		unlink: (made) => store.unlink({ request, next: made }, steady),
		withdraw: async (each): Promise<Status> => (await writes.withdraw({ request: each }, steady)).status,
		status: async (each): Promise<Status> => (await requests.read({ request: each }, steady)).status,
	});
	return { request: swapped, number: input.number };
}
