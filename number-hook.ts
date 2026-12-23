// Tells the agent the Inbox number of what it asked a person for, after every tool that raises a request, and which
// request id counts for a task that was updated.
//
// It only ever adds a line to a result, and none when the number can't be read in time. A script gets a tool's value, not
// its text, so the line of a call inside a script goes on the script's own result.

import {
	agentTool,
	type Context,
	type Ctx,
	checkValue,
	int,
	lit,
	obj,
	opt,
	type PiRoamPrincipal,
	type RequestId,
	type Static,
	str,
	Workspace,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { chord, hook, type ToolExecutionResult, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { InboxNumbers, NumberedItem, SEND_TASK, TaskCurrent, UPDATE_TASK } from "./own.ts";

const WITHDRAW = agentTool(Workspace.name, "withdraw");

/** What every tool that raises a request answers, among other fields: Pi Roam's receipt. */
const Receipt = obj(
	{ request: str<RequestId>({ min: 1, max: 200 }), status: lit("open"), number: opt(int()) },
	{ open: true },
);

const WAIT_MS = 5_000;

/** Scripts whose lines are kept at most: one that never ends must not keep them for good. */
const SCRIPTS_MAX = 100;

export function numberHook() {
	/** The lines of calls inside a running script, by the script's task: one for each request. */
	const inside = new Map<string, ReadonlyMap<string, string>>();
	return hook(ToolTask, {
		afterTool: async (call, result, api, context) => {
			const task = String(api.taskId);
			const lines = new Map(inside.get(task));
			inside.delete(task);
			const receipt = receiptOf(result);
			const asked = String(call.arguments.request);
			if (call.name === UPDATE_TASK) {
				const updated = updatedOf(result);
				// Inside a script, the line of the version it replaced goes.
				if (updated !== undefined) lines.set(asked, "").set(updated.request, updatedLine(updated, asked));
			} else if (call.name === WITHDRAW && result.isError !== true) {
				const current = await read(
					async (ctx) => (await ctx.get(TaskCurrent, {})).after({ request: asked as RequestId }, ctx),
					context,
				);
				if (current) lines.set(current.request, stillOpenLine(current, asked));
			} else if (receipt !== undefined) {
				const { request } = receipt;
				const number =
					call.name === SEND_TASK
						? receipt.number
						: (
								await read(
									async (ctx) => (await ctx.get(InboxNumbers, {})).of({ requests: [request] }, ctx),
									context,
								)
							)?.[0]?.number;
				if (number !== undefined) lines.set(request, numberLine(number, request));
			}
			if (lines.size === 0) return undefined;
			if (call.parent !== undefined) {
				const script = String(call.parent.taskId);
				inside.set(script, new Map([...(inside.get(script) ?? []), ...lines]));
				const oldest = inside.keys().next().value;
				if (inside.size > SCRIPTS_MAX && oldest !== undefined) inside.delete(oldest);
				return undefined;
			}
			const text = [...lines.values()].filter((line) => line !== "").join("\n");
			return { ...result, output: [...(result.output ?? []), { type: "text", text }] };
		},
	});
}

const numberLine = (number: number, request: RequestId) =>
	`Inbox number: #${number} (request ${request}). People may call it that.`;

const updatedLine = ({ number, request }: NumberedItem, old: string) =>
	`Inbox number: #${number}, as before. Its request id is now ${request}. The old one (${old}) is closed: don't use it.`;

const stillOpenLine = ({ number, request }: NumberedItem, old: string) =>
	`Task #${number} is still open: ${old} was another version of it. To take the task back, withdraw ${request}.`;

/** What the server answers in time, or nothing. */
const read = <T>(ask: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, context: Context): Promise<T | undefined> =>
	chord(ask, withAbortSignal(AbortSignal.timeout(WAIT_MS), context)).catch(() => undefined);

/** What a finished update answered. */
function updatedOf({ isError, structuredOutput }: ToolExecutionResult): NumberedItem | undefined {
	const { request, number } = (structuredOutput ?? {}) as Partial<NumberedItem>;
	const updated = { request, number };
	if (isError === true || checkValue(NumberedItem, updated) !== undefined) return undefined;
	// Checked just now: `checkValue` doesn't narrow.
	return updated as NumberedItem;
}

/** The open request a call answered with. The server checks that it is real and this session's. */
function receiptOf({ isError, structuredOutput }: ToolExecutionResult): Static<typeof Receipt> | undefined {
	if (isError === true || checkValue(Receipt, structuredOutput) !== undefined) return undefined;
	// Checked just now: `checkValue` doesn't narrow.
	return structuredOutput as Static<typeof Receipt>;
}
