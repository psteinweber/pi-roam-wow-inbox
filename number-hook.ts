// Tells the agent the Inbox number of what it asked a person for, after every tool that raises a request.
//
// It only ever adds a line to a result, and none when the number can't be read in time. A script gets a tool's value, not
// its text, so the line of a call inside a script goes on the script's own result.

import {
	checkValue,
	int,
	lit,
	obj,
	opt,
	type RequestId,
	type Static,
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { chord, hook, type ToolExecutionResult, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { InboxNumbers, SEND_TASK } from "./own.ts";

/** What every tool that raises a request answers, among other fields: Pi Roam's receipt. */
const Receipt = obj(
	{ request: str<RequestId>({ min: 1, max: 200 }), status: lit("open"), number: opt(int()) },
	{ open: true },
);

const WAIT_MS = 5_000;

/** Scripts whose lines are kept at most: one that never ends must not keep them for good. */
const SCRIPTS_MAX = 100;

export function numberHook() {
	/** The lines of calls inside a running script, by the script's task. */
	const inside = new Map<string, readonly string[]>();
	return hook(ToolTask, {
		afterTool: async (call, result, api, context) => {
			const task = String(api.taskId);
			const lines = [...(inside.get(task) ?? [])];
			inside.delete(task);
			const receipt = receiptOf(result);
			if (receipt !== undefined) {
				const { request } = receipt;
				const number =
					call.name === SEND_TASK
						? receipt.number
						: await chord(
								async (ctx) => (await ctx.get(InboxNumbers, {})).of({ requests: [request] }, ctx),
								withAbortSignal(AbortSignal.timeout(WAIT_MS), context),
							).then(
								([item]) => item?.number,
								() => undefined,
							);
				if (number !== undefined) lines.push(numberLine(number, request));
			}
			if (lines.length === 0) return undefined;
			if (call.parent !== undefined) {
				const script = String(call.parent.taskId);
				inside.set(script, [...(inside.get(script) ?? []), ...lines]);
				const oldest = inside.keys().next().value;
				if (inside.size > SCRIPTS_MAX && oldest !== undefined) inside.delete(oldest);
				return undefined;
			}
			const text = [...new Set(lines)].join("\n");
			return { ...result, output: [...(result.output ?? []), { type: "text", text }] };
		},
	});
}

const numberLine = (number: number, request: RequestId) =>
	`Inbox number: #${number} (request ${request}). People may call it that.`;

/** The open request a call answered with. The server checks that it is real and this session's. */
function receiptOf({ isError, structuredOutput }: ToolExecutionResult): Static<typeof Receipt> | undefined {
	if (isError === true || checkValue(Receipt, structuredOutput) !== undefined) return undefined;
	// Checked just now: `checkValue` doesn't narrow.
	return structuredOutput as Static<typeof Receipt>;
}
