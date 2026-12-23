// A failure at any step of an update leaves exactly one open task, or both until the same call runs again.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { type Status, type SwapSteps, swapTask } from "../task-swap.ts";

const OLD = "old" as RequestId;
const NEW = "new" as RequestId;

/** Two requests as Pi Roam keeps them; `before` runs ahead of each step and may throw. */
function server(before: (step: string, of: string) => void) {
	const at = new Map<string, Status>([[OLD, "open"]]);
	const links = new Set<string>();
	const steps: SwapSteps = {
		raise: async () => {
			before("raise", NEW);
			if (!at.has(NEW)) at.set(NEW, "open");
			return { request: NEW, status: at.get(NEW)! };
		},
		link: async (next) => {
			before("link", next);
			links.add(next);
		},
		unlink: async (next) => links.delete(next),
		withdraw: async (request) => {
			before("withdraw", request);
			if (at.get(request) === "open") at.set(request, "closed");
			return at.get(request)!;
		},
		status: async (request) => at.get(request)!,
	};
	return {
		at,
		links,
		steps,
		open: () => [...at].filter(([, status]) => status === "open").map(([request]) => request),
	};
}

for (const [step, of] of [
	["raise", NEW],
	["link", NEW],
	["withdraw", OLD],
] as const)
	it(`leaves only the old task when it fails at: ${step}`, async () => {
		const { steps, open, links } = server((now, request) => {
			if (now === step && request === of) throw new Error("broken");
		});
		await assert.rejects(swapTask(OLD, steps), /broken/);
		assert.deepEqual(open(), [OLD]);
		assert.equal(links.size, 0);
	});

it("replaces the task, and does nothing twice when it runs again", async () => {
	const { steps, open } = server(() => {});
	assert.equal(await swapTask(OLD, steps), NEW);
	assert.equal(await swapTask(OLD, steps), NEW);
	assert.deepEqual(open(), [NEW]);
});

it("goes on where it stopped when everything failed at once", async () => {
	let down = false;
	const { steps, open } = server((step) => {
		if (step === "withdraw") down = true;
		if (down) throw new Error("the server stopped");
	});
	await assert.rejects(swapTask(OLD, steps));
	assert.deepEqual(open(), [OLD, NEW], "both, for the moment");
	const again = server(() => {});
	again.at.set(NEW, "open");
	assert.equal(await swapTask(OLD, again.steps), NEW);
	assert.deepEqual(again.open(), [NEW]);
});

it("takes the new one back when the person was faster", async () => {
	const { at, steps, open, links } = server((step) => {
		if (step === "link") at.set(OLD, "resolved");
	});
	await assert.rejects(swapTask(OLD, steps), /settled the task meanwhile \(resolved\)/);
	assert.deepEqual(open(), []);
	assert.equal(links.size, 0);
});
