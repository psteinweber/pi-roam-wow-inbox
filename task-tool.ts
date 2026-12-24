// The agents' tools that give a person a task and update it. They answer at once; the person's words come later as a message.

import {
	agentTool,
	arr,
	described,
	epochNow,
	int,
	invalid,
	isChordError,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type RequestId,
	type Static,
	sleep,
	str,
	union,
	Workspace,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	DAY_MS,
	SEND_TASK,
	TASK_DAYS,
	Task,
	type TaskChanges,
	TaskId,
	TaskNumbers,
	TaskUpdates,
	UPDATE_TASK,
} from "./own.ts";

const ASK = agentTool(Workspace.name, "ask");

export const TOOLS_DESCRIPTION =
	"Tasks for people: give a person something only they can do, and update it; it waits in their Inbox.";

/** The longest the answer waits until the task's words are kept for an update. */
const KEEP_MS = 5_000;

const UPDATE_TRIES = 5;

const NEW_ID =
	"Use this request id from now on, also to withdraw the task. The old id is closed: withdrawing it leaves the task open.";

const CONTEXT_HELP =
	"What this is about, what has happened so far, and what waits on it. Write 2 to 4 short sentences for someone who " +
	"hasn't followed this session, so that they can act without opening it.";

/** For every text of a task. */
const PICTURES_HELP = "Show a picture by its full path: `![what it shows](/full/path.png)`.";

/** Pi Roam's receipt, and the task's number. */
const Sent = obj({
	request: str<RequestId>(),
	status: oneOf("open", "resolved", "declined", "expired", "closed"),
	number: int(),
});

export function taskTool() {
	return defineTool({
		name: SEND_TASK,
		description:
			"Gives a person a task in their Inbox: something they must do themselves, such as an approval in another tool, a " +
			`purchase or a phone call. If a person must decide or tell you something, ask a question with ${ASK} instead. ` +
			"Do what you can do yourself. One task per call. Answers `{ request, status, number }` at once: carry on with " +
			"other work, don't wait. What the person did comes to this conversation as a message. People know the task as " +
			`#<number>. ${UPDATE_TASK} changes one, ${agentTool(Workspace.name, "withdraw")} takes one back. Everyone in the session can read it: no ` +
			"passwords or keys.",
		parameters: obj({
			title: described(
				str({ min: 1, max: 200 }),
				"What to do, as a short instruction: `Renew the example.com domain`.",
			),
			context: described(str({ max: 2_000 }), CONTEXT_HELP),
			steps: described(
				str({ max: 8_000 }),
				"How to do it, click by click, in Markdown. Link every page; put text to copy in a code block. " +
					PICTURES_HELP,
			),
			why: described(
				str({ max: 1_000 }),
				"One sentence: why a person has to do it. Start it with exactly `Urgent: ` only if something has stopped " +
					"working, loses money today or has a real deadline within a day.",
			),
			due: opt(described(str(), "The day it must be done by, `YYYY-MM-DD`, at most 90 days away. Only a real one.")),
			to: opt(described(arr(PersonId), "Eligible people in this session. Omit to use the session's recipients.")),
		}),
		structuredOutputSchema: Sent,
		execute: async ({ title, context: about, steps, why, due, to }, _api, context) => {
			if (title.trim() === "") throw invalid("args", "`title` is empty. Say what to do in a few words.");
			if (about.trim() === "") throw invalid("args", `\`context\` is empty. ${CONTEXT_HELP}`);
			if (steps.trim() === "") throw invalid("args", "`steps` is empty. Say how to do it, click by click.");
			if (why.trim() === "") throw invalid("args", "`why` is empty. Say in one sentence why a person has to do it.");
			if (due !== undefined) checkDue(due);
			const number = await chord(async (ctx) => (await ctx.get(TaskNumbers, {})).next({}, ctx), context);
			const input = {
				number,
				title: title.trim(),
				context: about.trim(),
				steps: steps.trim(),
				...(due === undefined ? {} : { due }),
			};
			const receipt = await raiseAsAgents(
				Task,
				{ input, why: why.trim(), ...(to === undefined ? {} : { to }) },
				context,
			);
			// Only for a later update, which can also learn it from the person's page: the task is out either way.
			await chord(
				async (ctx) =>
					(await ctx.get(TaskUpdates, {})).sent(
						{ request: receipt.request, input, why: why.trim(), ...(to === undefined ? {} : { to }) },
						ctx,
					),
				withAbortSignal(AbortSignal.timeout(KEEP_MS), context),
			).catch(() => {});
			return answered({ ...receipt, number });
		},
	});
}

export function updateTool() {
	return defineTool({
		name: UPDATE_TASK,
		description:
			"Changes an open task this session sent, for example after the person wrote about it: they see the new text under " +
			"the same number, marked as updated, and nobody is alerted again. Give only the fields that change, each as its " +
			"whole new text; the others stay. Answers `{ request, number, note }`: the task has a new request id from now on, and only " +
			"that one updates or withdraws it. A status update `closed` for the old id follows and only confirms it, so ignore it. A task that is settled, or was given or handed to " +
			`someone else, can't be changed. If the task is no longer needed, use ${agentTool(Workspace.name, "withdraw")}.`,
		parameters: obj({
			request: described(TaskId, "The task's request id."),
			title: opt(described(str({ max: 200 }), "What to do, as a short instruction.")),
			context: opt(described(str({ max: 2_000 }), CONTEXT_HELP)),
			steps: opt(described(str({ max: 8_000 }), `How to do it, click by click, in Markdown. ${PICTURES_HELP}`)),
			why: opt(described(str({ max: 1_000 }), "One sentence: why a person has to do it.")),
			due: opt(described(union([str(), nul()]), "The day it must be done by, `YYYY-MM-DD`. `null` removes it.")),
		}),
		// No `status`: with one it would look like a new request to plugins that alert people about those.
		structuredOutputSchema: obj({ request: str<RequestId>(), number: int(), note: str() }),
		// Safe to run again after a restart: the server takes one call once, and it must not stop halfway.
		replay: "safe",
		execute: async ({ request, title, context: about, steps, why, due }, api, context) => {
			const texts = { title, context: about, steps, why };
			const changes: { -readonly [Key in keyof Static<typeof TaskChanges>]: Static<typeof TaskChanges>[Key] } = {};
			for (const name of ["title", "context", "steps", "why"] as const) {
				const text = texts[name]?.trim();
				if (text === "") throw invalid("args", `\`${name}\` is empty. Leave it out to keep it.`);
				if (text !== undefined) changes[name] = text;
			}
			if (due !== undefined) {
				if (due !== null) checkDue(due);
				changes.due = due;
			}
			const origin = { conversation: conversationKey(api.conversationId), toolCall: api.callId };
			const once = () =>
				chord(
					async (ctx) =>
						(await ctx.get(TaskUpdates, {})).update(
							{ request, changes, origin, invocation: String(api.taskId) },
							ctx,
						),
					context,
				);
			for (let left = UPDATE_TRIES; ; left--) {
				try {
					return answered({ ...(await once()), note: NEW_ID });
				} catch (error) {
					// The server stopped in the middle, perhaps between the new version and closing the old one: the same call
					// goes on there. A refusal is an answer.
					const refused = isChordError(error, "invalid") || isChordError(error, "forbidden");
					if (refused || left <= 1 || context.abortSignal?.aborted) throw error;
					await sleep(1_000, context);
				}
			}
		},
	});
}

/** Refuses what is no day, is over in every time zone, or comes after the task is gone. */
function checkDue(due: string): void {
	const at = /^\d{4}-\d{2}-\d{2}$/.test(due) ? Date.parse(`${due}T00:00:00Z`) : Number.NaN;
	// `2026-02-31` parses as a day in March.
	if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== due)
		throw invalid("args", "`due` is a day written as YYYY-MM-DD, such as 2026-12-31.");
	const today = epochNow();
	if (at + 1.5 * DAY_MS < today) throw invalid("args", "`due` is in the past.");
	if (at > today + (TASK_DAYS - 1) * DAY_MS) throw invalid("args", `\`due\` is at most ${TASK_DAYS - 1} days away.`);
}
