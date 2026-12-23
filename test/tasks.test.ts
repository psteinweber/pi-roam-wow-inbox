// Tasks end to end: an agent's script sends one, a person settles it, and the agent hears of it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	Request,
	type RequestId,
	type SessionId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { owner, person, within } from "@earendil-works/pi-roam/v1/testing";
import { HandoverStore } from "../giving.ts";
import { type Handing, handToSession, NotTaken } from "../hand-off.ts";
import { Snoozes, Task, type TaskAnswer, TaskGiving, type TaskInput, TaskNumbers } from "../own.ts";
import { taskMessage } from "../task-message.ts";
import { as, asWorker, heard, inbox, say, script, send, session, type View, type World, world } from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world();
});
afterEach(() => w?.close());

const next = (principal: Parameters<typeof as>[1]) =>
	as(w, principal, async (ctx) => (await ctx.get(TaskNumbers, {})).next({}, ctx));

it("puts an agent's task in the Inbox at once, with a number of its own", async () => {
	const { text, isError } = await script(w, `return await ${send({ due: day(3) })};`);
	assert.equal(isError, false);
	assert.match(text, /"status":\s*"open"/);
	assert.match(text, /"number":\s*1\b/);
	const [row] = await inbox(w, await owner(w.t, context));
	assert.equal(row?.type, Task.name);
	assert.equal(row?.description, "Renew the domain #1");
	assert.equal(row?.why, "Only you have the login.");
	const days = ((row?.expiresAt ?? 0) - (row?.raisedAt ?? 0)) / 86_400_000;
	assert.equal(days, 90);
});

it("refuses a task nobody could act on, saying what to write", async () => {
	const tries = [
		{ context: "  " },
		{ steps: "" },
		{ why: " " },
		{ title: " " },
		{ due: "2026-02-31" },
		{ due: day(-3) },
		{ due: day(95) },
	];
	const { text } = await script(
		w,
		`const said = []; for (const run of [${tries.map((more) => `() => ${send(more)}`).join(", ")}]) ` +
			"try { await run(); said.push('sent'); } catch (error) { said.push(String(error.message)); } return said;",
	);
	assert.match(text, /`context` is empty\. What this is about, what has happened so far, and what waits on it/);
	for (const says of [
		/`steps` is empty/,
		/`why` is empty/,
		/`title` is empty/,
		/written as YYYY-MM-DD/,
		/in the past/,
		/at most 89 days away/,
	])
		assert.match(text, says);
	assert.doesNotMatch(text, /"sent"/);
	assert.deepEqual(await inbox(w, await owner(w.t, context)), []);
});

it("gives every task its own number: at once, from several sessions, and after a restart", async () => {
	const { text } = await script(
		w,
		`return (await Promise.all([${Array.from({ length: 8 }, () => send()).join(", ")}])).map((each) => each.number);`,
	);
	const numbers = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)) as number[];
	const other = asWorker(w.h.session.replace(/^./, (first) => (first === "0" ? "1" : "0")) as typeof w.h.session);
	numbers.push(...(await Promise.all([next(other), next(asWorker(w.h.session)), next(other)])));
	assert.deepEqual(
		numbers.toSorted((a, b) => a - b),
		Array.from({ length: 11 }, (_, at) => at + 1),
	);
	await w.h.close(context);
	w.t = await w.t.restart(context);
	assert.equal(await next(other), 12);
});

it("lets only sessions' workers take a number, and only agents send a task", async () => {
	const boss = await owner(w.t, context);
	await assert.rejects(next(boss));
	await assert.rejects(
		as(w, boss, async (ctx) => {
			const input = { number: 1, title: "x", context: "x", steps: "x" };
			await withTicks(await ctx.get(Workspace, { workspace: w.h.workspace }), "request")!.raise(
				{ type: Task.name, input, why: "" },
				ctx,
			);
		}),
	);
});

for (const [press, answer, status] of [
	["done", { did: "done" }, "resolved"],
	["back", { did: "back" }, "resolved"],
	["declined", undefined, "declined"],
] as const)
	it(`tells the agent what the person pressed and wrote, in a session of its own: ${press}`, async () => {
		const boss = await owner(w.t, context);
		const asking = await session(w, `return await ${send()};`, ["Sent.", "Heard.", "Heard."]);
		await say(w, boss, asking, "Go.");
		await heard(w, asking, (texts) => texts.includes("Sent."));
		const [row] = await inbox(w, boss);
		const { request } = row!;
		// Ann came later: she wasn't asked, and can't settle it.
		const ann = await person(w.t, { name: "Ann", in: [row!.workspace], role: "participant" }, context);
		await assert.rejects(settle(w, ann, request, answer));
		const words = taskMessage(press, { number: 1, title: "Renew the domain" }, request, "See the invoice.");
		await say(w, boss, asking, words);
		await settle(w, boss, request, answer);
		const notice = `"status":"${status}"`;
		const texts = await heard(
			w,
			asking,
			(all) => all.some((text) => text.includes(notice)) && all.at(-1) === "Heard.",
		);
		const told = texts.findIndex((text) => text.includes(words));
		assert.ok(told >= 0, "what they pressed and wrote");
		assert.ok(told < texts.findIndex((text) => text.includes(notice)), "before Pi Roam's own notice");
		assert.deepEqual(await inbox(w, boss), []);
	});

/** A task of a session of its own, open for the owner; its agent answers every later message with "Heard.". */
async function asked() {
	const boss = await owner(w.t, context);
	const asking = await session(w, `return await ${send()};`, ["Sent.", "Heard."]);
	await say(w, boss, asking, "Go.");
	await heard(w, asking, (texts) => texts.includes("Sent."));
	const [row] = await inbox(w, boss);
	return { boss, asking, row: row! };
}
const participant = (name: string, row: View) =>
	person(w.t, { name, in: [row.workspace], role: "participant" }, context);
const give = (who: Parameters<typeof as>[1], request: RequestId, to: PersonId, note = "") =>
	as(w, who, async (ctx) => (await ctx.get(TaskGiving, {})).give({ request, to, note }, ctx));
/** What `who` may answer, once there is something. */
async function waiting(who: Parameters<typeof as>[1]): Promise<readonly View[]> {
	for (let left = 200; left > 0; left--) {
		const rows = await inbox(w, who);
		if (rows.length > 0) return rows;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	assert.fail("nothing arrived in 10 s");
}

it("gives a task on, twice, under one number, and tells the first agent how it ended", async () => {
	const { boss, asking, row } = await asked();
	const ann = await participant("Ann", row);
	const bob = await participant("Bob", row);
	const people = await as(w, boss, async (ctx) =>
		(await ctx.get(TaskGiving, {})).people({ request: row.request }, ctx),
	);
	assert.deepEqual(
		people.map(({ name }) => name),
		["Ann", "Bob"],
	);
	await give(boss, row.request, ann.person, "You have the card.");
	const [hers, ...more] = await waiting(ann);
	assert.deepEqual(more, []);
	assert.equal(hers?.description, "Renew the domain #1");
	const { given, ...input } = hers?.input as TaskInput;
	assert.deepEqual(input, row.input);
	assert.equal(given?.note, "You have the card.");
	assert.equal(given?.origin.session, asking);
	assert.ok(Math.abs((hers?.expiresAt ?? 0) - row.expiresAt) < 10_000, "it ends when the first would have");
	assert.deepEqual(await inbox(w, boss), [], "the first copy is closed, the second is hers");
	const closed = await as(w, boss, async (ctx) => (await ctx.get(Request, { request: row.request })).read!({}, ctx));
	assert.equal(closed.outcome?.kind === "resolved" && (closed.outcome.result as TaskAnswer).to?.name, "Ann");
	await give(ann, hers!.request, bob.person);
	const [his] = await waiting(bob);
	assert.equal((his?.input as TaskInput).given?.origin.session, asking, "still the first agent's");
	await settle(w, bob, his!.request, { did: "done" });
	const texts = await heard(w, asking, (all) => all.some((text) => text.includes("Bob pressed")));
	const told = texts.filter((text) => text.includes("Update on a task"));
	assert.equal(told.length, 1, "one message, from the last who had it");
	assert.match(told[0]!, /Bob pressed "Done": the task is done\.[\s\S]*Task: #1 Renew the domain/);
});

it("loses and doubles nothing when the server stops at any point of a handover", async () => {
	const { boss, asking, row } = await asked();
	const ann = await participant("Ann", row);
	const input = row.input as TaskInput;
	const origin = { session: asking, conversation: row.conversation!.key as ConversationKey };
	const handover = { request: row.request, to: ann.person, input, why: row.why, workspace: row.workspace, origin };
	const prepare = () =>
		w.t.host.root(
			async (ctx) => (await ctx.get(HandoverStore, {})).prepare({ ...handover, expiresAt: row.expiresAt }, ctx),
			context,
		);
	await w.h.close(context);
	// Stopped before the first copy closed: it is still the owner's, and Ann has nothing.
	await prepare();
	await prepare();
	w.t = await w.t.restart(context);
	assert.equal((await inbox(w, boss)).length, 1);
	assert.deepEqual(await inbox(w, ann), []);
	// Stopped right after it closed: Ann gets it, once.
	await settle(w, boss, row.request, { did: "given", to: { person: ann.person, name: "Ann" } });
	w.t = await w.t.restart(context);
	const hers = await waiting(ann);
	assert.equal(hers.length, 1);
	// Stopped while she has it: her result still reaches the agent, once.
	w.t = await w.t.restart(context);
	assert.equal((await inbox(w, ann)).length, 1);
	await settle(w, ann, hers[0]!.request, undefined);
	const texts = await heard(w, asking, (all) => all.some((text) => text.includes('Ann pressed "Decline"')));
	assert.equal(texts.filter((text) => text.includes("Update on a task")).length, 1);
});

/** Hands `row`'s task to `to` as `who`'s page does, stopping with an error before the step `stop`. */
async function hand(who: Parameters<typeof as>[1], row: View, asking: SessionId, to: SessionId, stop?: "tell") {
	let kept: Handing | null = null;
	const run = (last: Handing | null) =>
		as(w, who, (ctx) =>
			handToSession(
				{
					request: row.request,
					input: row.input as TaskInput,
					urgent: false,
					origin: { session: asking, conversation: (row.conversation?.key ?? "1") as ConversationKey },
					asker: "Asking",
					to: { session: to, name: "Library" },
					note: "Thanks.",
					images: [],
					last,
					keep: (now) => {
						kept = now;
						if (stop === "tell" && last === null && now?.arrived) throw new Error("the page was closed");
					},
				},
				ctx,
			),
		);
	if (stop === undefined) await run(null);
	else {
		await assert.rejects(run(null), /the page was closed/);
		// As if the page didn't even learn that the message had arrived.
		await run({ ...(kept as unknown as Handing), arrived: false });
	}
	return kept;
}

it("hands a task to a second session once, also when it was cut off, and closes it as handed", async () => {
	const { boss, asking, row } = await asked();
	const second = await session(w, 'return "Ready";', ["Ready.", "Heard."]);
	await say(w, boss, second, "Go.");
	await heard(w, second, (texts) => texts.includes("Ready."));
	assert.equal(await hand(boss, row, asking, second, "tell"), null, "nothing left to finish");
	const there = await heard(
		w,
		second,
		(texts) => texts.some((text) => text.includes("Task #1")) && texts.at(-1) === "Heard.",
	);
	assert.equal(there.filter((text) => text.includes("Task #1: Renew the domain")).length, 1, "once");
	assert.ok(there.some((text) => text.includes(`session: "${asking}"`) && text.includes("From me: Thanks.")));
	const here = await heard(w, asking, (texts) => texts.some((text) => text.includes('"status":"resolved"')));
	assert.equal(here.filter((text) => text.includes(`session "Library" (session id ${second})`)).length, 1);
	assert.deepEqual(await inbox(w, boss), []);
	const closed = await as(w, boss, async (ctx) => (await ctx.get(Request, { request: row.request })).read!({}, ctx));
	assert.deepEqual(closed.outcome?.kind === "resolved" && closed.outcome.result, {
		did: "handed",
		session: { session: second, name: "Library" },
	});
});

it("hands nothing to a session the person may not write to", async () => {
	const { asking, row } = await asked();
	const { workspace } = row;
	const ann = await person(w.t, { name: "Ann", in: [workspace], role: "participant" }, context);
	const second = await session(w, 'return "Ready";', ["Ready."]);
	await give(await owner(w.t, context), row.request, ann.person);
	const [hers] = await waiting(ann);
	await assert.rejects(hand(ann, hers!, asking, second), NotTaken);
	assert.equal((await inbox(w, ann)).length, 1, "still hers");
});

it("tells the first agent when someone who was given the task hands it to a session", async () => {
	const { boss, asking, row } = await asked();
	const ann = await participant("Ann", row);
	await give(boss, row.request, ann.person);
	const [hers] = await waiting(ann);
	const session = { session: asking, name: "Library" };
	await settle(w, ann, hers!.request, { did: "handed", session });
	const texts = await heard(w, asking, (all) => all.some((text) => text.includes("Update on a task")));
	assert.match(texts.join("\n"), /Ann handed it to the agent of the session "Library"[\s\S]*It isn't done yet/);
});

it("keeps open and closed tasks of the version before `handed`", async () => {
	await w.close();
	w = await world(asBefore);
	const boss = await owner(w.t, context);
	await script(w, `${"await "}${send()}; await ${send({ title: "Pay the invoice" })};`);
	const [newer, older] = await inbox(w, boss);
	await settle(w, boss, older!.request, { did: "done" });
	await w.h.close(context);
	await w.copy.refresh();
	w.t = await w.t.restart(context);
	assert.deepEqual(
		(await inbox(w, boss)).map(({ description }) => description),
		["Pay the invoice #2"],
	);
	const closed = await as(w, boss, async (ctx) =>
		(await ctx.get(Request, { request: older!.request })).read!({}, ctx),
	);
	assert.equal(closed.available, true);
	assert.deepEqual(closed.outcome?.kind === "resolved" && closed.outcome.result, { did: "done" });
	const session = { session: w.h.session, name: "Library" };
	await settle(w, boss, newer!.request, { did: "handed", session });
	assert.deepEqual(await inbox(w, boss), []);
});

/** `own.ts` as it was at version 1 of the task request. */
function asBefore(own: string): string {
	let before = own;
	for (const [now, then] of [
		["	// 2: `handed`.\n	version: 2,\n", "	version: 1,\n"],
		[', "given", "handed")', ', "given")'],
		["	session: opt(obj({ session: SessionId, name: str() })),\n", ""],
		["	migrate: { input: (old) => old as TaskInput, answer: (old) => old as TaskAnswer },\n", ""],
	] as const) {
		assert.equal(before.split(now).length, 2, now);
		before = before.replace(now, then);
	}
	return before;
}

it("does nothing when the task was settled otherwise after all", async () => {
	const { boss, asking, row } = await asked();
	const ann = await participant("Ann", row);
	const origin = { session: asking, conversation: row.conversation!.key as ConversationKey };
	await w.t.host.root(async (ctx) => {
		const { request, why, workspace, expiresAt } = row;
		const input = row.input as TaskInput;
		await (await ctx.get(HandoverStore, {})).prepare(
			{ request, to: ann.person, input, why, workspace, origin, expiresAt },
			ctx,
		);
	}, context);
	await settle(w, boss, row.request, { did: "done" });
	await new Promise((resolve) => setTimeout(resolve, 1_000));
	assert.deepEqual(await inbox(w, ann), []);
});

it("lets only someone who may answer a task give it, and only to someone who may", async () => {
	const { boss, asking, row } = await asked();
	const ann = await participant("Ann", row);
	const viewer = await person(w.t, { name: "Vi", in: [row.workspace], role: "viewer" }, context);
	const stranger = await person(w.t, { name: "Sam" }, context);
	const names = await as(w, boss, async (ctx) =>
		(await ctx.get(TaskGiving, {})).people({ request: row.request }, ctx),
	);
	assert.deepEqual(
		names.map(({ name }) => name),
		["Ann"],
	);
	for (const who of [ann, viewer, stranger, asWorker(asking)])
		await assert.rejects(give(who, row.request, ann.person));
	for (const to of [viewer.person, stranger.person, boss.person]) await assert.rejects(give(boss, row.request, to));
	assert.equal((await inbox(w, boss)).length, 1, "still open");
	assert.deepEqual(await inbox(w, ann), []);
});

it("keeps each person's snoozes to themselves, across a restart", async () => {
	const boss = await owner(w.t, context);
	const ann = await person(w.t, { name: "Ann" }, context);
	const value = [{ request: "r1", until: 1 }];
	const read = (who: typeof boss) =>
		as(w, who, async (ctx) => {
			const mine = await ctx.get(MyPreferences, { key: Snoozes.name });
			return (await until(mine.current, ({ version }) => version === 1, within("the snoozes", ctx))).value;
		});
	await as(w, boss, async (ctx) =>
		(await ctx.get(MyPreferences, { key: Snoozes.name })).set({ version: 1, value }, ctx),
	);
	await w.h.close(context);
	w.t = await w.t.restart(context);
	assert.deepEqual(await read(boss), value);
	assert.deepEqual(await read(ann), []);
});

function settle(on: World, who: Parameters<typeof as>[1], request: RequestId, answer: TaskAnswer | undefined) {
	return as(on, who, async (ctx) => {
		const respond = withTicks(await ctx.get(Request, { request }), "respond")!;
		return answer === undefined ? respond.decline({}, ctx) : respond.answer({ answer }, ctx);
	});
}

function day(from: number): string {
	return new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
}
