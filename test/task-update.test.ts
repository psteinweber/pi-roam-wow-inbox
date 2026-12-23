// Every order of what can happen around an update that is cut off: at most one version stays open, and what the person
// settled never comes back.
import assert from "node:assert/strict";
import { it } from "node:test";
import { epochNow, invalid, type RequestId, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Task, type TaskUpdate } from "../own.ts";
import { finishAll, type Intent, openAfter, type Rows, type Status, updateTask, type Version } from "../task-update.ts";

const FIRST = "v1" as RequestId;
const WORDS = { number: 1, title: "Old", context: "c", steps: "s" };
class Cut extends Error {}

/** Pi Roam's requests and the plugin's rows, in memory. `cutAt`: the server stops at that write, before or after it. */
class World {
	readonly how = new Map<string, Status>([[FIRST, "open"]]);
	readonly raised = new Map<string, RequestId>();
	readonly versions = new Map<string, Version>();
	readonly intents = new Map<string, Intent>();
	cutAt = Number.POSITIVE_INFINITY;
	#writes = 0;
	#stopped = false;

	constructor() {
		const version = { request: FIRST, words: WORDS, why: "w", audience: { known: true }, firstAt: epochNow() };
		this.versions.set(FIRST, { ...version, previous: "", next: "", call: "" });
	}

	open = () => [...this.how].filter(([, status]) => status === "open").map(([request]) => request);

	/** Runs `work` as one call to a server that may stop during it; whether it stopped. */
	async call(work: (rows: Rows) => Promise<unknown>, cutAt = Number.POSITIVE_INFINITY): Promise<boolean> {
		this.cutAt = cutAt;
		this.#writes = 0;
		this.#stopped = false;
		try {
			await work(this.#rows());
		} catch (error) {
			// A refusal is an answer; anything else is a mistake.
			if (!this.#stopped && (error as { code?: string }).code !== "invalid") throw error;
		}
		return this.#stopped;
	}

	#rows(): Rows {
		const alive = () => {
			if (this.#stopped) throw new Cut();
		};
		/** Each write can be the last thing that happened, or the first that didn't. */
		const write = <T>(change: () => T): T => {
			alive();
			this.#stopped = ++this.#writes === this.cutAt;
			alive();
			const done = change();
			this.#stopped = ++this.#writes === this.cutAt;
			alive();
			return done;
		};
		return {
			session: "s" as SessionId,
			read: async (request) => {
				alive();
				const status = this.how.get(request);
				return status && { type: Task.name, status };
			},
			raise: async ({ invocation }) =>
				write(() => {
					const known = this.raised.get(invocation);
					if (known !== undefined) return known;
					const request = `v${this.how.size + 1}` as RequestId;
					this.raised.set(invocation, request);
					this.how.set(request, "open");
					return request;
				}),
			withdraw: async (request) =>
				write(() => {
					if (this.how.get(request) === "open") this.how.set(request, "closed");
					return this.how.get(request)!;
				}),
			versionOf: async (request) => {
				alive();
				return this.versions.get(request) ?? null;
			},
			link: async (version) =>
				write(() => {
					this.versions.set(version.request, version);
					this.versions.set(version.previous, { ...this.versions.get(version.previous)!, next: version.request });
				}),
			unlinkAfter: async (request) =>
				write(() => {
					this.versions.set(request, { ...this.versions.get(request)!, next: "" });
				}),
			intend: async (intent) => write(() => this.intents.set(intent.request, intent)),
			intents: async () => {
				alive();
				return [...this.intents.values()];
			},
			finish: async (request) => write(() => this.intents.delete(request)),
			report: () => {},
		};
	}
}

const change = (request: string, invocation: string): TaskUpdate => ({
	request: request as RequestId,
	changes: { title: `By ${invocation}` },
	origin: { conversation: "1" as ConversationKey, toolCall: "call" },
	invocation,
});

/** What can happen next. `older` and `newer`: the first version, and the last one there is. */
type Step = (world: World, at: number) => Promise<unknown>;
const newest = (world: World) => [...world.how.keys()].at(-1)!;
const person =
	(status: Status, of: (world: World) => string): Step =>
	async (world) => {
		if (world.how.get(of(world)) === "open") world.how.set(of(world), status);
	};
const first = () => FIRST;
const agentWithdraws =
	(of: (world: World) => string): Step =>
	async (world) => {
		const request = of(world) as RequestId;
		await world.call(async (rows) => {
			await rows.withdraw(request);
			const left = await openAfter(request, rows);
			assert.deepEqual(world.open(), left === null ? [] : [left.request], "told what is still open");
		});
	};
const STEPS: Readonly<Record<string, Step>> = {
	retry: (world) => world.call((rows) => updateTask(change(FIRST, "1"), rows)),
	"update the first": (world, at) => world.call((rows) => updateTask(change(FIRST, `${at + 10}`), rows)),
	"update the newest": (world, at) => world.call((rows) => updateTask(change(newest(world), `${at + 20}`), rows)),
	"update the newest, cut off": (world, at) =>
		world.call((rows) => updateTask(change(newest(world), `${at + 30}`), rows), 6),
	"withdraw the first": agentWithdraws(first),
	"withdraw the newest": agentWithdraws(newest),
	"done on the first": person("resolved", first),
	"decline on the newest": person("declined", newest),
	"clean up": (world) => world.call((rows) => finishAll(rows)),
	"clean up, cut off": (world) => world.call((rows) => finishAll(rows), 4),
};

/** Whether the person settled a version. */
const settled = (world: World) =>
	[...world.how.values()].some((status) => status === "resolved" || status === "declined");

it("leaves at most one task open, and none that was settled, in every order of up to three things", async () => {
	const names = Object.keys(STEPS);
	const orders: string[][] = [[], ...names.map((a) => [a])];
	for (const a of names) for (const b of names) orders.push([a, b], ...names.map((c) => [a, b, c]));
	let cuts = 0;
	for (let cutAt = 1; ; cutAt++) {
		const probe = new World();
		if (!(await probe.call((rows) => updateTask(change(FIRST, "1"), rows), cutAt))) break;
		cuts++;
		for (const order of orders) {
			const world = new World();
			await world.call((rows) => updateTask(change(FIRST, "1"), rows), cutAt);
			let over = false;
			let withdrawn = false;
			for (const [at, name] of order.entries()) {
				await STEPS[name]!(world, at).catch((error: unknown) => {
					throw new Error(`cut at ${cutAt}, then ${order.join(", ")}: ${JSON.stringify([...world.how])}`, {
						cause: error,
					});
				});
				over ||= settled(world);
				withdrawn ||= name.startsWith("withdraw");
			}
			await world.call((rows) => finishAll(rows));
			const open = world.open();
			const what = `cut at ${cutAt}, then ${order.join(", ")}: ${JSON.stringify([...world.how])}`;
			assert.ok(open.length <= 1, `more than one, ${what}`);
			if (over) assert.equal(open.length, 0, `settled and back, ${what}`);
			else if (!withdrawn) assert.equal(open.length, 1, `lost, ${what}`);
			assert.equal(world.intents.size, 0, `unfinished, ${what}`);
			if (open[0] !== undefined) assert.equal(world.versions.get(open[0])?.next, "", `linked on, ${what}`);
		}
	}
	assert.ok(cuts >= 10, `${cuts} places to stop at`);
});

it("answers the same call with the same version, however it was cut off", async () => {
	for (let cutAt = 1; cutAt <= 12; cutAt++) {
		const world = new World();
		await world.call((rows) => updateTask(change(FIRST, "1"), rows), cutAt);
		await world.call(async (rows) => {
			const done = await updateTask(change(FIRST, "1"), rows);
			assert.deepEqual(world.open(), [done.request]);
			assert.deepEqual(await updateTask(change(FIRST, "1"), rows), done);
		});
	}
});

it("forgets an update Pi Roam refused, and says why", async () => {
	const world = new World();
	await world.call(async (rows) => {
		const raise = async () => {
			throw invalid("args", "Nobody may answer this request.");
		};
		await assert.rejects(updateTask(change(FIRST, "1"), { ...rows, raise }), /Nobody may answer/);
	});
	assert.deepEqual(world.open(), [FIRST]);
	assert.equal(world.intents.size, 0);
});
