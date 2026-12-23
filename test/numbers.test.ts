// The Inbox numbers on a real server: one count for every type, for whoever may read an item, and the agent's line.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Question,
	Request,
	type RequestId,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, person } from "@earendil-works/pi-roam/v1/testing";
import { InboxNumbers, NUMBERS_MAX, type TaskInput } from "../own.ts";
import { as, asWorker, inbox, script, send, type World, world } from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world();
});
afterEach(() => w?.close());

const ask = (question: string) => `tools.pi__things__workspace__ask(${JSON.stringify({ question })})`;
const numbersOf = async (who: Parameters<typeof as>[1], requests: readonly string[]) => {
	const found = await as(w, who, async (ctx) =>
		(await ctx.get(InboxNumbers, {})).of({ requests: requests as RequestId[] }, ctx),
	);
	return new Map(found.map(({ request, number }) => [request as string, number]));
};
const waiting = async () => (await inbox(w, await owner(w.t, context))).map(({ request }) => request);

it("counts questions, admin requests and tasks in one count, and tells the agent, also from inside a script", async () => {
	const { text } = await script(
		w,
		`const a = await ${ask("Now?")}; const b = await ${send()}; ` +
			"const c = await tools.pi__things__workspace__ask_elevation" +
			`({ workspace: ${JSON.stringify(w.h.workspace)}, why: "To make a project." }); ` +
			"return [a.request, b.request, c.request];",
	);
	const boss = await owner(w.t, context);
	const rows = await inbox(w, boss);
	const numbers = await numbersOf(
		boss,
		rows.map(({ request }) => request),
	);
	const inOrder = rows.toReversed();
	assert.deepEqual(
		inOrder.map(({ type }) => type),
		["pi.things.question", "wow.inbox.task", "pi.things.elevation"],
	);
	assert.deepEqual(
		inOrder.map(({ request }) => numbers.get(request)),
		[1, 2, 3],
	);
	assert.equal((inOrder[1]?.input as TaskInput).number, 2, "the task's own number is the one");
	for (const [at, { request }] of inOrder.entries())
		assert.ok(text.includes(`Inbox number: #${at + 1} (request ${request})`), text);
});

it("gives an item without a number one when it is first seen, the same to two at once and after a restart", async () => {
	const boss = await owner(w.t, context);
	// Raised without the hook, as every item from before.
	const requests = await raiseUnseen(3);
	const both = await Promise.all([numbersOf(boss, requests), numbersOf(asWorker(w.h.session), requests)]);
	assert.deepEqual(both[0], both[1]);
	assert.deepEqual(
		requests.map((request) => both[0].get(request)),
		[1, 2, 3],
		"in the order they were raised",
	);
	await w.h.close(context);
	w.t = await w.t.restart(context);
	assert.deepEqual(await numbersOf(boss, requests), both[0]);
	const [later] = await raiseUnseen(1);
	assert.equal((await numbersOf(boss, [later!])).get(later!), 4);
});

it("tells a stranger and another session nothing, and uses up no number for them", async () => {
	const requests = await raiseUnseen(1);
	const stranger = await person(w.t, { name: "Sam" }, context);
	const other = asWorker(w.h.session.replace(/^./, (first) => (first === "0" ? "1" : "0")) as SessionId);
	for (const who of [stranger, other]) assert.equal((await numbersOf(who, requests)).size, 0);
	const boss = await owner(w.t, context);
	assert.equal((await numbersOf(boss, ["no-such-request", ...requests])).get(requests[0]!), 1);
	await assert.rejects(
		numbersOf(
			boss,
			Array.from({ length: NUMBERS_MAX + 1 }, (_, at) => `r${at}`),
		),
	);
});

it("leaves an item without a number that closed before anyone saw it", async () => {
	const [request] = await raiseUnseen(1);
	const boss = await owner(w.t, context);
	await as(w, boss, async (ctx) => {
		await (await ctx.get(Request, { request: request as RequestId })).decline!({}, ctx);
	});
	assert.equal((await numbersOf(boss, [request!])).size, 0);
});

/** Questions the server raises itself, for the session's people: no tool, so no hook. Oldest first. */
async function raiseUnseen(count: number): Promise<readonly string[]> {
	const before = new Set(await waiting());
	await w.t.host.root(async (ctx) => {
		for (let at = 0; at < count; at++)
			await raiseAsServer(
				await ctx.get(Things, {}),
				Question,
				{
					workspace: w.h.workspace,
					input: { question: `Question ${at}?` },
					why: "",
					by: { kind: "agent", session: w.h.session },
				},
				ctx,
			);
	}, context);
	return (await waiting()).filter((request) => !before.has(request)).toReversed();
}
