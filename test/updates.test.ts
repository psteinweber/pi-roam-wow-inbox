// Updating a task end to end, on a real server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, person } from "@earendil-works/pi-roam/v1/testing";
import { Task, type TaskAnswer, TaskGiving, type TaskInput, TaskToolsKind, TaskUpdates, TaskVersions } from "../own.ts";
import { VersionStore } from "../task-versions.ts";
import { goBack, HAS_BEFORE } from "./plugin-copy.ts";
import { as, asWorker, inbox, script, send, type World, world } from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world();
});
afterEach(() => w?.close());

const change = (request: string, changes: object) =>
	`tools.wow__inbox__tasks__update(${JSON.stringify({ request, ...changes })})`;
const versionsOf = (who: Parameters<typeof as>[1], ...requests: RequestId[]) =>
	as(w, who, async (ctx) => (await ctx.get(TaskVersions, {})).of({ requests }, ctx));
/** The one open task of `who`. */
async function only(who: Parameters<typeof as>[1]) {
	const rows = await inbox(w, who);
	assert.equal(rows.length, 1, "exactly one open task");
	return { ...rows[0]!, input: rows[0]!.input as TaskInput };
}
const settle = (who: Parameters<typeof as>[1], request: RequestId, answer: TaskAnswer) =>
	as(w, who, async (ctx) => withTicks(await ctx.get(Request, { request }), "respond")!.answer({ answer }, ctx));

it("changes only what is given, under the same number, and links the versions both ways", async () => {
	const boss = await owner(w.t, context);
	await script(w, `return await ${send({ due: day(3), why: "Urgent: It runs out." })};`);
	const old = await only(boss);
	const { text, isError } = await script(
		w,
		`return await ${change(old.request, { title: " Renew it for 2 years " })};`,
	);
	assert.equal(isError, false, text);
	const now = await only(boss);
	assert.notEqual(now.request, old.request);
	assert.deepEqual(now.input, { ...old.input, title: "Renew it for 2 years" });
	assert.equal(now.why, "Urgent: It runs out.");
	assert.ok(now.conversation, "the person can still write to the agent about it");
	assert.match(text, /"number":\s*1\b/);
	assert.doesNotMatch(text, /"status"/, "it must not look like a new request");
	await script(w, `return await ${change(now.request, { due: null, steps: "Call them." })};`);
	const last = await only(boss);
	const { due, ...undated } = now.input;
	assert.equal(due, day(3));
	assert.deepEqual(last.input, { ...undated, steps: "Call them." });
	assert.deepEqual(await versionsOf(boss, old.request, now.request, last.request), [
		{ request: old.request, updated: false, replaced: true, current: last.request },
		{ request: now.request, updated: true, replaced: true, previous: old.request, current: last.request },
		{ request: last.request, updated: true, replaced: false, previous: now.request },
	]);
	const { text: refused } = await script(w, `return await ${change(old.request, { title: "x" })};`);
	assert.match(refused, new RegExp(`updated before\\. Its request id is now ${last.request}`));
	await only(boss);
});

it("keeps who it was sent to, and gives no link to a version the reader may not see", async () => {
	const boss = await owner(w.t, context);
	const ann = await person(w.t, { name: "Ann", in: [w.h.workspace], role: "participant" }, context);
	const bob = await person(w.t, { name: "Bob", in: [w.h.workspace], role: "participant" }, context);
	await script(w, `return await ${send({ to: [ann.person] })};`);
	const old = await only(ann);
	await script(w, `return await ${change(old.request, { title: "Renew it" })};`);
	const now = await only(ann);
	assert.deepEqual(await inbox(w, bob), []);
	assert.deepEqual(await inbox(w, boss), []);
	assert.deepEqual(await versionsOf(bob, old.request, now.request), []);
	// Sent to everyone: someone who came after the first version reads only the second.
	await settle(ann, now.request, { did: "done" });
	await script(w, `return await ${send()};`);
	const first = await only(ann);
	const cid = await person(w.t, { name: "Cid", in: [w.h.workspace], role: "participant" }, context);
	await script(w, `return await ${change(first.request, { title: "Renew it" })};`);
	const second = await only(cid);
	assert.deepEqual(await versionsOf(cid, second.request), [
		{ request: second.request, updated: true, replaced: false },
	]);
	assert.equal((await versionsOf(ann, second.request))[0]?.previous, first.request);
});

it("refuses a settled task, a given one, another session's, and a change that is none", async () => {
	const boss = await owner(w.t, context);
	const ann = await person(w.t, { name: "Ann", in: [w.h.workspace], role: "participant" }, context);
	await script(w, `return await ${send({ to: [ann.person] })};`);
	const task = await only(ann);
	const other = asWorker(w.h.session.replace(/^./, (first) => (first === "0" ? "1" : "0")) as SessionId);
	await assert.rejects(updateAs(other, task.request, { title: "x" }), /no task this session sent/);
	await assert.rejects(updateAs(boss, task.request, { title: "x" }));
	const says = async (request: string, changes: object) =>
		(await script(w, `return await ${change(request, changes)};`)).text;
	assert.match(await says(task.request, { title: "Renew the domain" }), /says that already/);
	assert.match(await says(task.request, { title: " " }), /`title` is empty/);
	assert.equal((await only(ann)).request, task.request, "as it was");
	const bob = await person(w.t, { name: "Bob", in: [w.h.workspace], role: "participant" }, context);
	await as(w, ann, async (ctx) =>
		(await ctx.get(TaskGiving, {})).give({ request: task.request, to: bob.person, note: "" }, ctx),
	);
	let given = await inbox(w, bob);
	for (let left = 100; given.length === 0 && left > 0; left--) {
		await new Promise((done) => setTimeout(done, 50));
		given = await inbox(w, bob);
	}
	assert.match(await says(task.request, { title: "x" }), /not open any more \(resolved\)/);
	await versionsOf(bob, given[0]!.request);
	assert.match(await says(given[0]!.request, { title: "x" }), /given to someone else/);
	assert.equal((await only(bob)).request, given[0]!.request);
	await settle(bob, given[0]!.request, { did: "done" });
	assert.match(await says(given[0]!.request, { title: "x" }), /not open any more/);
});

it("updates once for one call, and one after the other for two at once", async () => {
	const boss = await owner(w.t, context);
	await script(w, `return await ${send()};`);
	const { request } = await only(boss);
	const me = asWorker(w.h.session);
	const [first, again] = [await updateAs(me, request, { title: "A" }), await updateAs(me, request, { title: "A" })];
	assert.deepEqual(first, again);
	const both = await Promise.allSettled([
		updateAs(me, first.request, { title: "B" }, "901"),
		updateAs(me, first.request, { title: "C" }, "902"),
	]);
	assert.deepEqual(both.map(({ status }) => status).toSorted(), ["fulfilled", "rejected"]);
	assert.equal((await only(boss)).input.number, 1);
});

it("learns a task from before updates from the person's page, then updates it, also after a restart", async () => {
	const boss = await owner(w.t, context);
	const me = asWorker(w.h.session);
	// Raised as the tool did before: nothing is kept of it.
	const { request } = await as(w, me, async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session: w.h.session })).raise(
			{
				type: Task.name,
				input: { number: 7, title: "Old", context: "Old", steps: "Old" },
				why: "Old",
				origin: { conversation: "1", toolCall: "before" },
				invocation: "899",
			},
			ctx,
		),
	);
	await assert.rejects(updateAs(me, request, { title: "New" }), /once the person opened it/);
	assert.deepEqual(await versionsOf(boss, request), []);
	await w.h.close(context);
	w.t = await w.t.restart(context);
	await updateAs(me, request, { title: "New" });
	assert.deepEqual((await only(boss)).input, { number: 7, title: "New", context: "Old", steps: "Old" });
});

/** An update of `old`, cut off after it raised the new version, or after it also linked it. Its call is `updateAs`' own. */
async function cutOff(old: Awaited<ReturnType<typeof only>>, stopped: "raised" | "linked") {
	const { session } = w.h;
	const words = { ...old.input, title: "Cut off" };
	const call = { origin: { conversation: "1" as ConversationKey, toolCall: "call" }, invocation: "900" };
	const { why } = old;
	await w.t.host.root(
		async (ctx) =>
			(await ctx.get(VersionStore, {})).intend({ request: old.request, session, words, why, ...call }, ctx),
		context,
	);
	const { request } = await as(w, asWorker(session), async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session })).raise({ type: Task.name, input: words, why, ...call }, ctx),
	);
	const version = { request, words, why, audience: { known: true }, firstAt: old.raisedAt };
	if (stopped === "linked")
		await w.t.host.root(
			async (ctx) =>
				(await ctx.get(VersionStore, {})).link(
					{ ...version, previous: old.request, next: "", call: "1:900:call" },
					ctx,
				),
			context,
		);
	return request;
}

/** The owner, and a task just sent to them. */
async function sent() {
	const boss = await owner(w.t, context);
	await script(w, `return await ${send()};`);
	return { boss, old: await only(boss) };
}

for (const stopped of ["raised", "linked"] as const) {
	it(`leaves one task when an update was cut off once it ${stopped}, and another one follows`, async () => {
		const { boss, old } = await sent();
		await cutOff(old, stopped);
		assert.equal((await inbox(w, boss)).length, 2);
		// The one that was cut off is finished first, so the old id is no longer the task's.
		const me = asWorker(w.h.session);
		await assert.rejects(updateAs(me, old.request, { title: "Renew it" }, "901"), /updated before/);
		const now = await only(boss);
		assert.equal(now.input.title, "Cut off");
		await updateAs(me, now.request, { title: "Renew it" }, "902");
		assert.equal((await only(boss)).input.title, "Renew it");
	});

	it(`goes on with the same call when it was cut off once it ${stopped}`, async () => {
		const { boss, old } = await sent();
		const next = await cutOff(old, stopped);
		const done = await updateAs(asWorker(w.h.session), old.request, { title: "Cut off" });
		assert.deepEqual(done, { request: next, number: 1 });
		assert.equal((await only(boss)).request, next);
	});

	for (const press of ["Done", "Decline"] as const)
		it(`takes the new version back after ${press} on the old one, when it was cut off once it ${stopped}`, async () => {
			const { boss, old } = await sent();
			await cutOff(old, stopped);
			if (press === "Done") await settle(boss, old.request, { did: "done" });
			else
				await as(w, boss, async (ctx) =>
					withTicks(await ctx.get(Request, { request: old.request }), "respond")!.decline({}, ctx),
				);
			await assert.rejects(
				updateAs(asWorker(w.h.session), old.request, { title: "Cut off" }),
				/settled already, so it wasn't updated/,
			);
			assert.deepEqual(await inbox(w, boss), []);
		});
}

it("finishes an update that was cut off when the session sends its next task", async () => {
	const { boss, old } = await sent();
	await cutOff(old, "raised");
	await script(w, `return await ${send({ title: "Pay the invoice" })};`);
	assert.deepEqual(
		(await inbox(w, boss)).map(({ description }) => description),
		["Pay the invoice #2", "Cut off #1"],
	);
});

it("updates the new version of an update that was cut off", async () => {
	const { boss, old } = await sent();
	const next = await cutOff(old, "linked");
	const last = await updateAs(asWorker(w.h.session), next, { title: "Third" }, "901");
	const now = await only(boss);
	assert.equal(now.request, last.request);
	assert.equal(now.input.title, "Third");
	assert.equal(now.input.number, 1);
});

it("closes the first version when only the one between was closed, as the version before could leave it", async () => {
	const { boss, old } = await sent();
	const me = asWorker(w.h.session);
	const between = await cutOff(old, "linked");
	await w.t.host.root(async (ctx) => (await ctx.get(VersionStore, {})).finish({ request: old.request }, ctx), context);
	const third = await as(w, me, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: w.h.session });
		const origin = { conversation: "1", toolCall: "third" };
		const words = { ...old.input, title: "Third" };
		const { request } = await writes.raise(
			{ type: Task.name, input: words, why: old.why, origin, invocation: "902" },
			ctx,
		);
		await writes.withdraw({ request: between }, ctx);
		return { request, words };
	});
	await w.t.host.root(async (ctx) => {
		const store = await ctx.get(VersionStore, {});
		const version = (await store.of({ request: between }, ctx))!;
		await store.link({ ...version, ...third, previous: between, next: "", call: "1:902:third" }, ctx);
	}, context);
	assert.equal((await inbox(w, boss)).length, 2);
	await updateAs(me, third.request, { title: "Fourth" }, "903");
	assert.equal((await only(boss)).input.title, "Fourth");
});

it("ends at versions that go in a circle", async () => {
	const { boss, old } = await sent();
	const now = await updateAs(asWorker(w.h.session), old.request, { title: "B" });
	await w.t.host.root(async (ctx) => {
		const store = await ctx.get(VersionStore, {});
		await store.link({ ...(await store.of({ request: old.request }, ctx))!, previous: now.request }, ctx);
	}, context);
	const [version] = await versionsOf(boss, old.request);
	assert.equal(version?.replaced, true);
	assert.equal(version?.current, undefined);
});

it("tells the agent which request id counts, and that withdrawing the old one took nothing back", async () => {
	const boss = await owner(w.t, context);
	const { text } = await script(
		w,
		`const a = await ${send()}; const b = await tools.wow__inbox__tasks__update({ request: a.request, title: "B" }); ` +
			"return b.note;",
	);
	const now = await only(boss);
	const old = (await versionsOf(boss, now.request))[0]!.previous!;
	assert.match(text, /Use this request id from now on, also to withdraw/);
	assert.ok(text.includes(`Inbox number: #1, as before. Its request id is now ${now.request}.`), text);
	assert.ok(!text.includes(`(request ${old})`), "not the old one's line");
	const withdraw = async (request: string) =>
		(await script(w, `return await tools.pi__things__workspace__withdraw(${JSON.stringify({ request })});`)).text;
	const missed = await withdraw(old);
	assert.ok(missed.includes("Task #1 is still open") && missed.includes(`withdraw ${now.request}`), missed);
	await only(boss);
	assert.doesNotMatch(await withdraw(now.request), /still open/);
	assert.deepEqual(await inbox(w, boss), []);
});

it("leaves one task whenever the call is stopped", async () => {
	const boss = await owner(w.t, context);
	await script(w, `return await ${send()};`);
	const link = await w.t.client(asWorker(w.h.session), context);
	for (let wait = 0; wait < 12; wait++) {
		const { request } = await only(boss);
		const { context: call, cancel } = withCancel(context);
		const origin = { conversation: "1" as ConversationKey, toolCall: "stopped" };
		const args = { request, changes: { title: `Try ${wait}` }, origin, invocation: String(1_000 + wait) };
		const done = link.root(async (ctx) => (await ctx.get(TaskUpdates, {})).update(args, ctx), call).catch(() => {});
		await new Promise((next) => setTimeout(next, wait));
		cancel("stopped");
		await done;
		await new Promise((next) => setTimeout(next, 300));
	}
	assert.equal((await only(boss)).input.number, 1);
});

it("gives both tools with one switch", async () => {
	const has = "return ['send', 'update'].map((name) => 'wow__inbox__tasks__' + name in tools).join();";
	assert.match((await script(w, has)).text, /true,true/);
	const boss = await owner(w.t, context);
	await w.t.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				TaskToolsKind,
				{
					workspace: w.h.workspace,
					name: "Tasks for people",
					input: { disabled: ["send"] },
					by: { kind: "person", person: boss.person },
				},
				ctx,
			),
		context,
	);
	for (let left = 40; left > 0; left--) {
		if ((await script(w, has)).text.includes("false,false")) return;
		await new Promise((next) => setTimeout(next, 100));
	}
	assert.fail("a tool is still there");
});

it("keeps a cut-off update through a time on the version before", { skip: !HAS_BEFORE }, async () => {
	const { boss, old } = await sent();
	const next = await cutOff(old, "linked");
	await w.h.close(context);
	await goBack(w.copy);
	w.t = await w.t.restart(context);
	assert.equal((await inbox(w, boss)).length, 2, "both are there, and can be answered");
	const third = await updateAs(asWorker(w.h.session), next, { title: "Third" }, "901");
	await settle(boss, third.request, { did: "done" });
	await w.copy.refresh();
	w.t = await w.t.restart(context);
	await assert.rejects(updateAs(asWorker(w.h.session), old.request, { title: "x" }, "902"), /settled already/);
	assert.deepEqual(await inbox(w, boss), []);
});

it("serves a session's worker that still runs the version before", { skip: !HAS_BEFORE }, async () => {
	await w.close();
	w = await world(undefined, goBack);
	const { boss, old } = await sent();
	await w.copy.refresh();
	await w.t.apply(context);
	const { text, isError } = await script(w, `return await ${change(old.request, { title: "Renew it" })};`);
	assert.equal(isError, false, text);
	assert.doesNotMatch(text, /"note"/, "the worker is the old one");
	const now = await only(boss);
	assert.equal(now.input.title, "Renew it");
	await cutOff(now, "raised");
	await script(w, `return await ${send({ title: "Pay the invoice" })};`);
	assert.deepEqual(
		(await inbox(w, boss)).map(({ description }) => description),
		["Pay the invoice #2", "Cut off #1"],
	);
});

function updateAs(
	who: Parameters<typeof as>[1],
	request: RequestId,
	changes: { readonly title: string },
	invocation = "900",
) {
	const origin = { conversation: "1" as ConversationKey, toolCall: "call" };
	return as(w, who, async (ctx) =>
		(await ctx.get(TaskUpdates, {})).update({ request, changes, origin, invocation }, ctx),
	);
}

function day(from: number): string {
	return new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
}
