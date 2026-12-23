// Giving a task to another person, on the server.
//
// Pi Roam fixes who a request is for when it is raised, so the first copy closes and the new person gets a copy with the
// same number. The person's own answer (`did: "given"`) is what decides: a persisted job is started before it, waits for
// it, and only then raises the copy, under a key that raises it once. A crash at any point leaves either the open first
// copy or a job that goes on.
//
// The copy has no conversation of its own, so Pi Roam tells no agent how it ended. The same job waits for that too and
// tells the conversation that first asked.

import {
	allow,
	type Ctx,
	checkValue,
	constant,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	invalid,
	isChordError,
	type JsonValue,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	type RequestOutcome,
	reportError,
	sleep,
	str,
	EpochMs as Time,
	until,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	People,
	RequestOutcomeOf,
	RolePersons,
	raiseAsServer,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { Origin, Task, type TaskAnswer, TaskGiving, TaskId, type TaskInput } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { givenNotice } from "./task-message.ts";

const Handover = obj({
	request: TaskId,
	to: PersonId,
	input: Task.input,
	why: str(),
	workspace: WorkspaceId,
	origin: Origin,
	/** The copy ends when the first one would have. */
	expiresAt: Time,
});

const HandoverJob = wowInboxPlugin.job("handover", {
	version: 1,
	args: Handover,
	result: obj({}),
	persist: { resume: "rerun" },
});

/** Exported for the test of a handover cut off halfway. */
export const HandoverStore = wowInboxPlugin.local("handover-store", {
	version: 1,
	params: {},
	members: { prepare: method(Handover) },
});

export function serveGiving(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(HandoverStore, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const keyOf = ({ request, to }: { readonly request: string; readonly to: string }) => `${request}:${to}`;
		const job = self.job(HandoverJob, {
			run: async (args, ctx) => {
				await retrying((once) => handOver(args, runtime.value, once), ctx);
				return {};
			},
			finish: async (outcome, tx) => {
				// Cut off by crashes again and again: started once more rather than lost.
				if (outcome.kind === "failed" && outcome.error.kind === "restart_limit")
					tx.start(job, outcome.args, { key: keyOf(outcome.args) });
			},
		});
		return {
			prepare: async (args, ctx) => {
				await job.start(args, ctx, { key: keyOf(args) });
				return null;
			},
		};
	});
	host.serve(
		TaskGiving,
		(_params, _principal, { person }, self) => {
			const store = self.get(HandoverStore, {});
			const runtime = self.registry(ServerRuntime);
			return {
				people: async ({ request }, ctx) => {
					const { workspace } = await openTask(request, ctx);
					return runtime.value.host.root((root) => othersAt(workspace, person, root), ctx);
				},
				give: async ({ request, to, note }, ctx) => {
					const { view, input, workspace, origin } = await openTask(request, ctx);
					const others = await runtime.value.host.root((root) => othersAt(workspace, person, root), ctx);
					const receiver = others.find((other) => other.person === to);
					if (receiver === undefined) throw invalid("args", "wow-inbox: this person can't answer the task");
					const { why, expiresAt } = view;
					await store.prepare({ request, to, input, why, workspace, origin, expiresAt }, ctx);
					const answer: TaskAnswer = { did: "given", to: receiver, ...(note === "" ? {} : { note }) };
					// As the caller: whether they may is Pi Roam's to say.
					const respond = (await ctx.get(Request, { request })).answer;
					if (respond === undefined) throw notOpen();
					await respond({ answer }, ctx);
					return null;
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

const notOpen = () => invalid("args", "wow-inbox: the task can't be given away any more");

/** The open task `request` as the caller of `ctx` reads it, and the conversation that first asked for it. */
async function openTask(request: RequestId, ctx: Ctx<PiRoamPrincipal>) {
	const view = await (await ctx.get(Request, { request })).read?.({}, ctx);
	if (view?.type !== Task.name || !view.canAnswer || checkValue(Task.input, view.input) !== undefined) throw notOpen();
	// Checked just now: `checkValue` doesn't narrow.
	const input = view.input as TaskInput;
	const asked = view.conversation;
	const origin =
		input.given?.origin ?? (asked && { session: asked.session, conversation: asked.key as ConversationKey });
	if (origin === undefined) throw notOpen();
	return { view, input, workspace: view.workspace, origin };
}

/** Everyone but `person` who may answer a task at `workspace`, by name. Server code's own read. */
export async function othersAt(workspace: WorkspaceId, person: PersonId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(Things, {});
	const people = await ctx.get(People, {});
	// Anyone with a role anywhere, as a role may come down from above.
	const { persons } = await ctx.get(RolePersons, { workspace: "" as WorkspaceId });
	const found = await Promise.all(
		persons.value.map(async (other) => {
			if (other === person) return [];
			const named = await people.named({ person: other }, ctx);
			if (named === null) return [];
			const key = callerKey({ kind: "person", person: other, name: named.name });
			const answer = await things.answerOf({ workspace, thing: workspace, callerKey: key }, ctx);
			return answer?.ticks.includes("request") ? [named] : [];
		}),
	);
	return found.flat().sort((a, b) => a.name.localeCompare(b.name));
}

/** One handover, from the first copy's answer to the second copy's end. Every step may run again. */
async function handOver(
	{ request, to, input, why, workspace, origin, expiresAt }: HandoverArgs,
	runtime: ServerRuntime,
	context: Ctx<PiRoamPrincipal>,
): Promise<void> {
	await runtime.host.root(async (ctx) => {
		const first = await settled(request, ctx);
		if (first?.kind !== "resolved") return;
		const answer = first.result as TaskAnswer;
		// Settled otherwise, or given to someone else: that one has a job of its own.
		if (answer.did !== "given" || answer.to?.person !== to) return;
		const by = first.answers[0]?.name ?? "Someone";
		const things = await ctx.get(Things, {});
		/** Whether the asking session still works. An archived or removed one takes neither a task nor a message. */
		const live = async () => {
			const [found] = await things.archivedOf({ workspaces: [origin.session] }, ctx);
			return found?.archived === false;
		};
		if (!(await live())) return;
		const left = expiresAt - epochNow();
		const copy =
			left <= 0
				? undefined
				: await raiseAsServer(
						things,
						Task,
						{
							workspace,
							input: { ...input, given: { by, note: answer.note ?? "", origin } },
							why,
							// The task stays the asking session's; Pi Roam takes one from agents only.
							by: { kind: "agent", session: origin.session },
							key: `given:${request}`,
							lasts: left,
							to: [to],
						},
						ctx,
					).catch((error: unknown) => {
						// They lost their role in between: the agent hears that nobody has the task. Anything else is tried again.
						if (isChordError(error) && NOBODY.has(messageKey(error) ?? "")) return undefined;
						throw error;
					});
		const end = copy === undefined ? undefined : await settled(copy.request, ctx);
		// Its place or its session is gone, or it was given on: nobody to tell, or another job tells.
		if (end?.kind === "closed" || (end === undefined && copy !== undefined)) return;
		if (end?.kind === "resolved" && (end.result as TaskAnswer).did === "given") return;
		if (!(await live())) return;
		const text = givenNotice(input, copy?.request, answer.to.name, end);
		const id = `wow-inbox:given:${request}`;
		const control = await ctx.get(SessionControl, { session: origin.session });
		const send = (conversation: { conversation?: ConversationKey }) =>
			control.send(
				{
					...conversation,
					text,
					author: { kind: "plugin", plugin: wowInboxPlugin.name, name: "Wow Inbox" },
					requestId: id,
					whenBusy: "steer",
				},
				ctx,
			);
		await send({ conversation: origin.conversation }).catch((error: unknown) => {
			// The conversation is gone (an archived subagent's): the session's main one hears it.
			if (isChordError(error, "invalid")) return send({});
			throw error;
		});
	}, context);
}

type HandoverArgs = {
	readonly request: RequestId;
	readonly to: PersonId;
	readonly input: TaskInput;
	readonly why: string;
	readonly workspace: WorkspaceId;
	readonly origin: Origin;
	readonly expiresAt: EpochMs;
};

/** Pi Roam's words for a request nobody named may answer. */
const NOBODY: ReadonlySet<string> = new Set(["requestNobody", "requestRecipients"]);

function messageKey({ details }: { readonly details: JsonValue | undefined }): string | undefined {
	const { message } = (details ?? {}) as { readonly message?: { readonly key?: string } };
	return message?.key;
}

/** How `request` ended, once it has; none when it was removed. */
async function settled(request: RequestId, ctx: Ctx<PiRoamPrincipal>): Promise<RequestOutcome | undefined> {
	const { outcome } = await ctx.get(RequestOutcomeOf, { request });
	const end = await until(outcome, (now) => now.kind !== "open", ctx);
	return end.kind === "open" || end.kind === "gone" ? undefined : end;
}

/** Tries `once` until it succeeds, waiting 1 s after the first failure and at most a minute. */
async function retrying(once: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	for (let wait = 1_000; ; wait = Math.min(wait * 2, 60_000)) {
		try {
			return await once(ctx);
		} catch (error) {
			if (ctx.abortSignal?.aborted) throw error;
			reportError("wow-inbox: a task's handover failed and is tried again", error, ctx);
			await sleep(wait, ctx);
		}
	}
}
