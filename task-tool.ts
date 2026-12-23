// The agents' tool that gives a person a task. It answers at once; the person's words come later as a message.

import {
	agentTool,
	arr,
	described,
	epochNow,
	int,
	invalid,
	obj,
	oneOf,
	opt,
	PersonId,
	type RequestId,
	str,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { DAY_MS, TASK_DAYS, Task, TaskNumbers, TaskToolsKind } from "./own.ts";

const ASK = agentTool(Workspace.name, "ask");

export const TOOLS_DESCRIPTION = "Tasks for people: give a person something only they can do; it waits in their Inbox.";

const CONTEXT_HELP =
	"What this is about, what has happened so far, and what waits on it. Write 2 to 4 short sentences for someone who " +
	"hasn't followed this session, so that they can act without opening it.";

/** Pi Roam's receipt, and the task's number. */
const Sent = obj({
	request: str<RequestId>(),
	status: oneOf("open", "resolved", "declined", "expired", "closed"),
	number: int(),
});

export function taskTool() {
	return defineTool({
		name: agentTool(TaskToolsKind.name, "send"),
		description:
			"Gives a person a task in their Inbox: something they must do themselves, such as an approval in another tool, a " +
			`purchase or a phone call. If a person must decide or tell you something, ask a question with ${ASK} instead. ` +
			"Do what you can do yourself. One task per call. Answers `{ request, status, number }` at once: carry on with " +
			"other work, don't wait. What the person did comes to this conversation as a message. People know the task as " +
			`#<number>. ${agentTool(Workspace.name, "withdraw")} takes one back. Everyone in the session can read it: no ` +
			"passwords or keys.",
		parameters: obj({
			title: described(
				str({ min: 1, max: 200 }),
				"What to do, as a short instruction: `Renew the example.com domain`.",
			),
			context: described(str({ max: 2_000 }), CONTEXT_HELP),
			steps: described(
				str({ max: 8_000 }),
				"How to do it, click by click, in Markdown. Link every page; put text to copy in a code block.",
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
			return answered({ ...receipt, number });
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
