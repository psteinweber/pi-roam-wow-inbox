// Snoozing items of every type, on Pi Roam's own Inbox page.
import assert from "node:assert/strict";
import { afterEach, it, mock } from "node:test";
import { epochNow, epochPlus, Question, type RequestId } from "@earendil-works/pi-roam/v1";
import { waitFor, within } from "@testing-library/dom";
import { DAY_MS, type Snooze, Task } from "../own.ts";
import { card, closePage, type More, page, request } from "./card.tsx";

afterEach(closePage);

const INBOX = "/-/~inbox?app=pi.coding.app";
const TASK = { number: 12, title: "Renew the domain", context: "It runs out.", steps: "Press Renew" };
const later = (...requests: string[]): Snooze[] =>
	requests.map((each) => ({ request: each as RequestId, until: epochPlus(epochNow(), DAY_MS) }));
const MORE: readonly More[] = [
	{ request: "task", type: Task.name, input: TASK },
	{ request: "sign-in", type: "pi.mcp.sign-in", input: {} },
	{ request: "access", type: "pi.things.elevation", input: {} },
	{ request: "create", type: "pi.things.thing", input: {} },
	{ request: "other", type: "acme.polls.vote", input: {} },
];

const own = () =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-wow-inbox-tabs]");
		assert.ok(found !== null, "the plugin's tabs");
		return within(found);
	});
const tab = async (name: string | RegExp) => (await own()).findByRole("tab", { name });
const gone = () =>
	waitFor(() => assert.ok(document.querySelector("[data-wow-inbox-tabs]") === null, "Pi Roam's own heading again"));
const shown = () =>
	[...document.querySelectorAll("[data-coding-inbox-item]:not([data-wow-inbox-hidden])")].map((row) =>
		row.getAttribute("data-coding-inbox-item"),
	);
const shows = (...requests: string[]) => waitFor(() => assert.deepEqual(shown(), requests));
const rowOf = (of: string) => within(document.querySelector<HTMLElement>(`[data-coding-inbox-item="${of}"]`)!);
/** The snoozes the page wrote last. */
const written = () =>
	page.log.calls
		.filter(({ contract, method }) => contract === "pi.preferences.mine" && method === "set")
		.map(({ args }) => (args as { value: Snooze[] }).value.map((each) => each.request))
		.at(-1);

afterEach(() => mock.timers.reset());

it("keeps snoozed items of every type in a tab of their own, each with its return time, and brings them back", async () => {
	const all = MORE.map((each) => each.request);
	await card({ address: INBOX, history: true, more: MORE, snoozes: later(...all) });
	await tab("Waiting for me 1");
	await shows(request);
	await page.user.click(await tab("Snoozed 5"));
	await shows(...all);
	assert.equal((await tab("Snoozed 5")).getAttribute("aria-selected"), "true");
	assert.equal((await tab("Waiting for me 1")).getAttribute("aria-selected"), "false");
	for (const each of all) {
		await rowOf(each).findByText(/^Back /);
		await page.user.click(await rowOf(each).findByRole("button", { name: "Bring back now" }));
	}
	await gone();
	await shows(request, ...all);
	assert.equal(document.querySelectorAll("[data-wow-inbox-back]").length, all.length, "marked for the top");
});

it("passes History on to Pi Roam's own tabs, and comes back from there", async () => {
	await card({ address: INBOX, history: true, more: MORE, snoozes: later("task") });
	await page.user.click(await tab("Snoozed 1"));
	await shows("task");
	await page.user.click(await tab("History"));
	await shows("old");
	assert.equal((await tab("History")).getAttribute("aria-selected"), "true");
	await page.user.click(await tab("Snoozed 1"));
	await shows("task");
	await page.user.click(await tab("Waiting for me 5"));
	await waitFor(() => assert.equal(shown().length, 5));
});

it("moves between the tabs with the arrow keys", async () => {
	await card({ address: INBOX, history: true, more: MORE, snoozes: later("task") });
	(await tab("Waiting for me 5")).focus();
	await page.user.keyboard("{ArrowRight}{Enter}");
	await shows("task");
	assert.ok(document.activeElement === (await tab("Snoozed 1")), "the focus is on the tab chosen");
	await page.user.keyboard("{ArrowRight}{Enter}");
	await shows("old");
});

it("offers the tab without History too, and on a phone in German", async () => {
	await card({ address: INBOX, more: MORE, snoozes: later("sign-in"), phone: true });
	await page.user.click(await tab("Snoozed 1"));
	await shows("sign-in");
	assert.equal((await own()).getAllByRole("tab").length, 2);
	await closePage();
	await card({ address: INBOX, history: true, more: MORE, snoozes: later("sign-in"), language: "de" });
	await tab("Zurückgestellt 1");
});

it("finds a snoozed item beyond the 25 Pi Roam loads first", async () => {
	const many = Array.from({ length: 40 }, (_, at) => ({ ...MORE[4]!, request: `n${at}` }));
	await card({ address: INBOX, more: many, snoozes: later("n39") });
	await page.user.click(await tab("Snoozed 1"));
	await shows("n39");
	await page.user.click(await tab("Waiting for me 40"));
	await waitFor(() => assert.equal(shown().length, 40));
});

it("opens a snoozed item, and returns to what waits when its time comes", async () => {
	await card({
		address: INBOX,
		history: true,
		more: MORE,
		snoozes: [{ request: "task" as RequestId, until: epochPlus(epochNow(), 4_000) }],
	});
	await page.user.click(await tab("Snoozed 1"));
	await shows("task");
	await page.user.click(document.querySelector('[data-coding-inbox-row="task"]')!);
	await waitFor(() => assert.ok(document.querySelector('[data-coding-inbox-detail="task"]')));
	await gone();
	assert.equal(shown().length, 6);
	assert.ok(document.querySelector('[data-coding-inbox-detail="task"]'), "still open");
});

it("forgets the snooze of a closed item of any type, and only of closed ones", async () => {
	const { server } = await card({ address: INBOX, more: MORE, snoozes: later("task", "sign-in", "other") });
	await tab("Snoozed 3");
	assert.equal(written(), undefined, "open ones stay");
	server.closed.add("sign-in").add("other");
	server.changed();
	await waitFor(() => assert.deepEqual(written(), ["task"]));
	await tab("Snoozed 1");
});

it("snoozes a question beside Decline, never past its expiry, and says until when", async () => {
	mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 23, 10, 15) });
	const { sent } = await card({ choices: ["Yes", "No"], expiresIn: 2 * DAY_MS, why: "Urgent: Stopped." });
	await page.user.click(await page.screen.findByRole("button", { name: "Snooze" }));
	await page.screen.findByRole("menuitem", {
		name: "Later today back 12:30 to 14:00",
	});
	assert.ok(page.screen.queryByRole("menuitem", { name: /^Next/ }) === null, "expired by then");
	await page.screen.findByText("At most until Fri, Dec 25, 10:14");
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Tomorrow back in the morning" }));
	await page.screen.findByText(/^Back /);
	assert.deepEqual(written(), [request]);
	assert.deepEqual(sent, [], "the agent isn't told");
	await page.screen.findByText("Urgent");
});

it("sends no answer with Enter in the date field", async () => {
	const { sent } = await card({ choices: ["Yes", "No"], expiresIn: 7 * DAY_MS });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.click(await page.screen.findByRole("button", { name: "Snooze" }));
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Pick a date" }));
	await page.user.type(await page.screen.findByLabelText("Pick a date"), "{Enter}");
	await new Promise((done) => setTimeout(done, 100));
	assert.deepEqual(sent, []);
});

for (const reachable of [true, false])
	it(`snoozes a request of another type where it is opened, ${reachable ? "beside" : "without"} the note`, async () => {
		const { sent } = await card({
			type: "pi.mcp.sign-in",
			input: {},
			address: `/-/~inbox/${request}?app=pi.coding.app`,
			reachable,
			expiresIn: 7 * DAY_MS,
		});
		await page.user.click(await page.screen.findByRole("button", { name: "Snooze" }));
		await page.user.click(await page.screen.findByRole("menuitem", { name: /^Tomorrow/ }));
		await page.screen.findByRole("button", { name: "Bring back now" });
		assert.deepEqual(written(), [request]);
		assert.equal(page.screen.queryByLabelText("Note to the agent") !== null, reachable);
		assert.deepEqual(sent, []);
	});

it("puts nothing of its own on a question in the list while nothing is snoozed", async () => {
	await card({
		address: INBOX,
		history: true,
		more: [{ request: "q2", type: Question.name, input: { question: "B?" } }],
	});
	await shows(request, "q2");
	await gone();
	assert.ok(page.screen.queryByRole("button", { name: "Bring back now" }) === null, "no line");
});
