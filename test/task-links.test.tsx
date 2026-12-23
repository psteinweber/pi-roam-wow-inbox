// What a person sees of an updated task: the hint, the links, their snooze and their draft.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { epochNow, epochPlus, type RequestId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DAY_MS, type Snooze, Task } from "../own.ts";
import { card, closePage, page, request } from "./card.tsx";

afterEach(closePage);

const INPUT = { number: 12, title: "Renew the domain", context: "It runs out.", steps: "Press Renew" };
const OLD = "old-one" as RequestId;
const task = (more: Omit<Parameters<typeof card>[0], "type">) => card({ type: Task.name, input: INPUT, ...more });

it("says Updated and links to the version before it", async () => {
	await task({ versions: [{ request, updated: true, replaced: false, previous: OLD }] });
	const link = await page.screen.findByRole("link", { name: "Previous version" });
	assert.match(link.getAttribute("href") ?? "", /\/-\/~inbox\/old-one\?app=pi\.coding\.app$/);
	assert.ok(page.screen.getByText(/^Updated/));
});

it("says only Updated when the version before can't be read", async () => {
	await task({ versions: [{ request, updated: true, replaced: false }] });
	await page.screen.findByText(/^Updated/);
	assert.ok(page.screen.queryByRole("link", { name: "Previous version" }) === null);
});

it("marks a replaced task beside its number, and links to the current one", async () => {
	await task({ settled: true, versions: [{ request, updated: false, replaced: true, current: OLD }] });
	const link = await page.screen.findByRole("link", { name: "Open the current one" });
	assert.match(link.getAttribute("href") ?? "", /~inbox\/old-one/);
	assert.equal(document.querySelector("h3")?.textContent, "Renew the domain #12 · Replaced");
	assert.ok(page.screen.queryByText(/^Updated/) === null);
});

it("shows a task that was never updated without a hint", async () => {
	await task({});
	await page.screen.findByRole("button", { name: "Decline" });
	assert.ok(page.screen.queryByText(/Updated|earlier version/) === null);
});

it("moves a snooze to the new version", async () => {
	const until = epochPlus(epochNow(), DAY_MS);
	const snoozes: Snooze[] = [{ request: OLD, until }];
	const { server } = await task({
		address: "/-/~inbox?app=pi.coding.app",
		expiresIn: 7 * DAY_MS,
		more: [{ request: OLD, type: Task.name, input: INPUT }],
		snoozes,
		versions: [{ request: OLD, updated: false, replaced: true, current: request }],
	});
	await page.screen.findByRole("tab", { name: "Snoozed 1" });
	server.closed.add(OLD);
	server.changed();
	const written = () =>
		page.log.calls
			.filter(({ contract, method }) => contract === "pi.preferences.mine" && method === "set")
			.map(({ args }) => (args as { value: Snooze[] }).value)
			.at(-1);
	await waitFor(() => assert.deepEqual(written(), [{ request, until }]));
	await page.screen.findByRole("tab", { name: "Snoozed 1" });
});

it("keeps what the person typed when the task is updated", async () => {
	const { server } = await task({
		body: <Two />,
		more: [{ request: OLD, type: Task.name, input: INPUT }],
	});
	const [, old] = await waitFor(() => {
		const fields = page.screen.getAllByLabelText<HTMLTextAreaElement>("Note (optional)");
		assert.equal(fields.length, 2);
		return fields;
	});
	await page.user.type(old!, "Which card?");
	server.versions = [{ request, updated: true, replaced: false, previous: OLD }];
	server.changed();
	await waitFor(() =>
		assert.equal(page.screen.getAllByLabelText<HTMLTextAreaElement>("Note (optional)")[0]?.value, "Which card?"),
	);
});

/** The new version above the old one. */
function Two() {
	return (
		<>
			<RequestSheet state={useRequest(request)} />
			<RequestSheet state={useRequest(OLD)} />
		</>
	);
}
