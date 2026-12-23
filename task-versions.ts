// What the server keeps of each task to update it: its words, who it is for, which task replaced it, and the updates
// under way. `task-update.ts` says how an update goes.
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
	type EpochMs,
	eq,
	type FacetHost,
	int,
	invalid,
	isChordError,
	json,
	method,
	nul,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	query,
	type Reference,
	Request,
	type RequestId,
	type RequestView,
	reportError,
	SessionId,
	SessionRequests,
	SessionRequestWrites,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { othersAt } from "./giving.ts";
import { Task, TaskCurrent, type TaskInput, TaskUpdates, TaskVersions } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { Audience, currentOf, finishAll, Intent, openAfter, type Rows, updateTask, Version } from "./task-update.ts";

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

const Intents = wowInboxPlugin.table("task-update-intents", {
	version: 1,
	columns: { request: str<RequestId>(), session: SessionId, intent: str() },
	key: ["request"],
	indexes: { by_session: ["session", "request"] },
});

/** Exported for the test of an update cut off halfway. */
export const VersionStore = wowInboxPlugin.local("task-version-store", {
	// 2: `intend`, `underWay` and `finish`.
	version: 2,
	params: {},
	members: {
		intend: method(Intent),
		/** The session's updates that never finished. */
		underWay: method(obj({ session: SessionId }), arr(Intent)),
		finish: method(obj({ request: str<RequestId>() })),
		of: method(obj({ request: str<RequestId>() }), union([Version, nul()])),
		/** Keeps a task that isn't known yet; from the tool that `sent` it, also over what a page told. */
		keep: method(obj({ version: Version, sent: bool() })),
		/** Keeps `version` as the replacement of the task it names as `previous`. */
		link: method(Version),
		/** Forgets that a version followed `request`. */
		unlinkAfter: method(obj({ request: str<RequestId>() })),
	},
});

const storedWords = (words: Version["words"]) => (words === null ? "" : JSON.stringify(words));

export function serveTaskVersions(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VersionStore, (_params, self) => {
		const versions = self.table(Versions);
		const intents = self.table(Intents);
		return {
			intend: (intent, ctx) =>
				self.tx(async (tx) => {
					const { request, session } = intent;
					tx.put(intents, { request, session, intent: JSON.stringify(intent) });
					return null;
				}, ctx),
			underWay: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const found: Intent[] = [];
					// by_session.
					const mine = query(Intents)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.request);
					for await (const row of tx.rows(intents, mine)) {
						const intent: unknown = JSON.parse(row.intent);
						// Checked just now: `checkValue` doesn't narrow.
						if (checkValue(Intent, intent) === undefined) found.push(intent as Intent);
					}
					return found;
				}, ctx),
			finish: ({ request }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(intents, { request });
					return null;
				}, ctx),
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
			unlinkAfter: ({ request }, ctx) =>
				self.tx(async (tx) => {
					tx.update(versions, { request }, { next: "" });
					return null;
				}, ctx),
		};
	});
	/** What each session does with its updates, one after the other: two at once could leave two versions. */
	const queues = new Map<SessionId, Promise<unknown>>();
	const inTurn = <T>(session: SessionId, run: () => Promise<T>): Promise<T> => {
		const done = (queues.get(session) ?? Promise.resolve()).then(run);
		const ended: Promise<unknown> = done
			.catch(() => {})
			.then(() => {
				if (queues.get(session) === ended) queues.delete(session);
			});
		queues.set(session, ended);
		return done;
	};
	const workersOnly = (_params: object, principal: PiRoamPrincipal) =>
		constant(
			principal.kind === "worker"
				? allow({ session: principal.session })
				: deny("wow-inbox: a session's worker only"),
		);
	host.serve(
		TaskUpdates,
		(_params, _principal, { session }, self) => {
			const store = self.get(VersionStore, {});
			return {
				sent: async ({ request, input, why, to }, ctx) => {
					const rows = await rowsOf(session, store, ctx);
					const row = await (await ctx.get(SessionRequests, { session })).read({ request }, ctx);
					if (row.type !== Task.name) throw invalid("args", `${request} is no task.`);
					const audience = { known: true, ...(to === undefined ? {} : { to }) };
					await store.keep(
						{ version: { request, words: input, why, audience, firstAt: row.raisedAt, ...ALONE }, sent: true },
						ctx,
					);
					await inTurn(session, () => finishAll(rows));
					return null;
				},
				update: async (args, ctx) => {
					const rows = await rowsOf(session, store, ctx);
					return inTurn(session, () => updateTask(args, rows));
				},
			};
		},
		{ admit: workersOnly },
	);
	host.serve(
		TaskCurrent,
		(_params, _principal, { session }, self) => {
			const store = self.get(VersionStore, {});
			return {
				after: async ({ request }, ctx) => {
					const rows = await rowsOf(session, store, ctx);
					return inTurn(session, () => openAfter(request, rows));
				},
			};
		},
		{ admit: workersOnly },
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
							const current = replaced
								? await currentOf(version, (of) => store.of({ request: of as RequestId }, ctx))
								: "";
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

/**
 * The session's own requests and what is kept about them, held for one call. No step ends with that call, though: a Stop
 * halfway must not leave two tasks.
 */
async function rowsOf(
	session: SessionId,
	store: Reference<typeof VersionStore>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Rows> {
	const requests = await ctx.get(SessionRequests, { session });
	const writes = await ctx.get(SessionRequestWrites, { session });
	const steady = BACKGROUND_CONTEXT;
	const read: Rows["read"] = (request) =>
		requests.read({ request: request as RequestId }, steady).catch((error: unknown) => {
			if (isChordError(error, "forbidden")) return undefined;
			throw error;
		});
	return {
		session,
		read,
		raise: async ({ words: input, why, origin, invocation, to }) => {
			const raised = { type: Task.name, input, why, origin, invocation, ...(to === undefined ? {} : { to }) };
			return (await writes.raise(raised, steady)).request;
		},
		withdraw: async (request) => {
			try {
				return (await writes.withdraw({ request }, steady)).status;
			} catch (error) {
				// Over by its date, which Pi Roam refuses to withdraw.
				const now = (await read(request))?.status ?? "closed";
				if (now === "open") throw error;
				return now;
			}
		},
		versionOf: (request) => store.of({ request: request as RequestId }, steady),
		link: (version) => store.link(version, steady),
		unlinkAfter: (request) => store.unlinkAfter({ request }, steady),
		intend: (intent) => store.intend(intent, steady),
		intents: () => store.underWay({ session }, steady),
		finish: (request) => store.finish({ request }, steady),
		report: (error) => reportError("wow-inbox: an update that was cut off is not finished yet", error, steady),
	};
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
