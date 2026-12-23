// Updating a task. Pi Roam can't change a request once it is raised, so a new version is raised and the old one withdrawn.
//
// An update is written down first, as an intent, and then only ever finished, by its own call or by whatever the session
// does next: each step can run again, and the same raise answers the same request. So nothing has to be undone, and it
// doesn't matter who gets to it first, or when.
//
// One rule says which version stays (`keepOne`): none if the person settled any of them, otherwise the newest open one.

import {
	arr,
	bool,
	EpochMs,
	epochNow,
	epochPlus,
	invalid,
	isChordError,
	nul,
	obj,
	opt,
	PersonId,
	type RequestId,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { DAY_MS, type NumberedItem, TASK_DAYS, Task, type TaskInput, type TaskUpdate } from "./own.ts";

/** Who a task is for: the people named, everyone it was for by default, or not known. */
export const Audience = obj({ known: bool(), to: opt(arr(PersonId)) });
/** What a task says; `null` when an older version of this plugin's schema can't be read. */
const Words = union([Task.input, nul()]);

export const Version = obj({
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
export type Version = Static<typeof Version>;

/** An update under way: what its call raises, so that the same raise finds the request again. */
export const Intent = obj({
	/** The version it replaces. */
	request: str<RequestId>(),
	session: SessionId,
	words: Task.input,
	why: str(),
	origin: obj({ conversation: ConversationKey, toolCall: str() }),
	invocation: str(),
	to: opt(arr(PersonId)),
});
export type Intent = Static<typeof Intent>;

export type Status = "open" | "resolved" | "declined" | "expired" | "closed";

/** One session's requests, and what the plugin keeps about them. */
export type Rows = {
	readonly session: SessionId;
	/** `undefined` for one that isn't this session's. */
	readonly read: (request: string) => Promise<{ readonly type: string; readonly status: Status } | undefined>;
	/** Raises an intent's new version once, however often it is called. */
	readonly raise: (intent: Intent) => Promise<RequestId>;
	/** Closes an open request; how it stands then. */
	readonly withdraw: (request: RequestId) => Promise<Status>;
	readonly versionOf: (request: string) => Promise<Version | null>;
	readonly link: (version: Version) => Promise<unknown>;
	/** Forgets that a version followed `request`. */
	readonly unlinkAfter: (request: RequestId) => Promise<unknown>;
	readonly intend: (intent: Intent) => Promise<unknown>;
	readonly intents: () => Promise<readonly Intent[]>;
	readonly finish: (request: RequestId) => Promise<unknown>;
	/** An update that couldn't be finished yet. */
	readonly report: (error: unknown) => void;
};

/** The most versions followed; more would be a circle. */
const VERSIONS_MAX = 500;

const settled = (status: Status) => status === "resolved" || status === "declined";
const callOf = ({ origin, invocation }: Pick<Intent, "origin" | "invocation">) =>
	`${origin.conversation}:${invocation}:${origin.toolCall}`;
const notTask = (request: string) => invalid("args", `${request} is no task this session sent.`);

/** The newest version after `version`; `""` for none, or when there is no end to them. */
export async function currentOf(
	version: Version,
	versionOf: (request: string) => Promise<Version | null>,
): Promise<RequestId | ""> {
	let current = "";
	let { next } = version;
	for (let left = VERSIONS_MAX; next !== ""; left--) {
		if (left === 0) return "";
		current = next;
		next = (await versionOf(current))?.next ?? "";
	}
	return current as RequestId | "";
}

/** `request` among its versions, oldest first. */
async function chainOf(request: RequestId, { versionOf }: Rows): Promise<readonly RequestId[]> {
	const chain = [request];
	const known = (next: string) => next === "" || chain.length > VERSIONS_MAX || chain.includes(next as RequestId);
	let version = await versionOf(request);
	for (let next = version?.next ?? ""; !known(next); next = (await versionOf(next))?.next ?? "")
		chain.push(next as RequestId);
	while (version !== null && !known(version.previous)) {
		const before = await versionOf(version.previous);
		// It went on with another version instead.
		if (before?.next !== version.request) break;
		chain.unshift(before.request);
		version = before;
	}
	return chain;
}

/** Leaves at most one version of `request` open, and answers it. `stray`: one that isn't among its versions. */
async function keepOne(request: RequestId, rows: Rows, stray?: RequestId): Promise<RequestId | undefined> {
	const chain = await chainOf(request, rows);
	const how = new Map<RequestId, Status>();
	for (const each of stray === undefined ? chain : [stray, ...chain])
		how.set(each, (await rows.read(each))?.status ?? "closed");
	const newest = chain.findLast((each) => how.get(each) === "open");
	for (const [each, status] of how) if (status === "open" && each !== newest) how.set(each, await rows.withdraw(each));
	// Also one the person settled just now, before it could be withdrawn.
	const over = [...how.values()].some(settled);
	if (over && newest !== undefined) how.set(newest, await rows.withdraw(newest));
	// A newer version that was taken back is none.
	const last = chain.findLast((each) => how.get(each) === "open" || settled(how.get(each) ?? "closed"));
	if (last !== undefined && last !== chain.at(-1)) await rows.unlinkAfter(last);
	return over ? undefined : newest;
}

/** Finishes an update, from wherever it stopped. Answers the version it `made`, and the one that is `open` then. */
async function complete(
	intent: Intent,
	rows: Rows,
): Promise<{ readonly made: RequestId; readonly open: RequestId | undefined }> {
	const { request, words, why } = intent;
	let made: RequestId;
	try {
		made = await rows.raise(intent);
	} catch (error) {
		// Refused, so there is no new version: Pi Roam finds one that exists before it checks who may answer.
		if (isChordError(error, "invalid")) await rows.finish(request);
		throw error;
	}
	const old = await rows.versionOf(request);
	let next = old?.next;
	// The link comes before the old one closes: closed without it, someone else closed it.
	if (old !== null && next === "" && (await rows.read(request))?.status === "open") {
		const { audience, firstAt } = old;
		const call = callOf(intent);
		await rows.link({ request: made, words, why, audience, firstAt, previous: request, next: "", call });
		next = made;
	}
	const open = await keepOne(request, rows, next === made ? undefined : made);
	await rows.finish(request);
	return { made, open };
}

/**
 * Finishes the session's updates that were cut off, and answers what each replaced, by the version it made. Throws only
 * when that fails for the task `number`.
 */
export async function finishAll(rows: Rows, number?: number): Promise<ReadonlyMap<string, RequestId>> {
	const replaced = new Map<string, RequestId>();
	for (const intent of await rows.intents()) {
		try {
			replaced.set((await complete(intent, rows)).made, intent.request);
		} catch (error) {
			if (isChordError(error, "invalid")) continue;
			if (intent.words.number === number) throw error;
			rows.report(error);
		}
	}
	return replaced;
}

/** The open version of the task that the closed `request` was one of; `replaced` as `finishAll` answers it. */
async function openOf(
	request: RequestId,
	rows: Rows,
	replaced: ReadonlyMap<string, RequestId>,
): Promise<NumberedItem | null> {
	const own = await rows.versionOf(request);
	// One that was taken back still names the one it was to replace.
	for (const from of [own, await rows.versionOf(own?.previous || (replaced.get(request) ?? ""))]) {
		if (from === null) continue;
		const at = (await currentOf(from, rows.versionOf)) || from.request;
		const number = (await rows.versionOf(at))?.words?.number;
		if (number !== undefined && (await rows.read(at))?.status === "open") return { request: at, number };
	}
	return null;
}

/** The version that is still open though the agent withdrew `request`, if any. */
export async function openAfter(request: RequestId, rows: Rows): Promise<NumberedItem | null> {
	const replaced = await finishAll(rows);
	return (await rows.read(request))?.status === "closed" ? openOf(request, rows, replaced) : null;
}

/** Replaces the open task `request` by one with the `changes`, under its number. The same call twice updates once. */
export async function updateTask(
	{ request, changes, origin, invocation }: TaskUpdate,
	rows: Rows,
): Promise<NumberedItem> {
	if ((await rows.read(request))?.type !== Task.name) throw notTask(request);
	const replaced = await finishAll(rows, (await rows.versionOf(request))?.words?.number);
	// Two that are open without an intent are from the version of this plugin that kept none.
	await keepOne(request, rows);
	const status = (await rows.read(request))?.status ?? "closed";
	const version = await rows.versionOf(request);
	if (status !== "open") {
		const next = settled(status) || version === null ? null : await rows.versionOf(version.next);
		// This call again, after a restart: it is done.
		if (next?.words && next.call === callOf({ origin, invocation }))
			return { request: (await currentOf(next, rows.versionOf)) || next.request, number: next.words.number };
		const open = settled(status) ? null : await openOf(request, rows, replaced);
		throw invalid(
			"args",
			open === null
				? `The task is not open any more (${status}): it was settled already, so it wasn't updated. If it was given or ` +
						"handed to someone else, it can't be changed from here."
				: `The task was updated before. Its request id is now ${open.request}: use that one.`,
		);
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
	const intent = { request, session: rows.session, words: input, why, origin, invocation };
	const whole: Intent = to === undefined ? intent : { ...intent, to };
	await rows.intend(whole);
	const { open } = await complete(whole, rows);
	if (open === undefined) throw invalid("args", "The person settled the task meanwhile. It wasn't changed.");
	if (open === request) throw invalid("args", "The update failed, and the task is as it was. Try again.");
	return { request: open, number: input.number };
}
