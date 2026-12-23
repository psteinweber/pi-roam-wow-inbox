// What a person sees of an updated task: the hint, the links, their snooze and their draft.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { epochNow, epochPlus, Question, type RequestId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DAY_MS, type Snooze, Task } from "../own.ts";
import { pressItself } from "../press.ts";
import { card, closePage, type More, page, request } from "./card.tsx";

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

it("keeps it also after two updates, without the version between", async () => {
	const { server } = await task({ body: <Two />, more: [{ request: OLD, type: Task.name, input: INPUT }] });
	const fields = () => page.screen.getAllByLabelText<HTMLTextAreaElement>("Note (optional)");
	await waitFor(() => assert.equal(fields().length, 2));
	await page.user.type(fields()[1]!, "Which card?");
	const middle = "middle" as RequestId;
	server.versions = [
		{ request, updated: true, replaced: false, previous: middle },
		{ request: middle, updated: true, replaced: true, previous: OLD },
	];
	server.changed();
	await waitFor(() => assert.equal(fields()[0]?.value, "Which card?"));
});

const DETAIL = "data-coding-inbox-detail";
const detail = () => document.querySelector(`[${DETAIL}]`);
const shows = (of: string) => waitFor(() => assert.equal(detail()?.getAttribute(DETAIL), of), { timeout: 3_000 });

/** The Inbox with the task `OLD` open: its next version is above it in the list, another task below. */
async function openOld(...further: More[]) {
	const other = { ...INPUT, number: 13, title: "Pay the invoice" };
	const made = await task({
		address: "/-/~inbox?app=pi.coding.app",
		more: [
			{ request: OLD, type: Task.name, input: INPUT },
			{ request: "other", type: Task.name, input: other },
			...further,
		],
	});
	const row = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-coding-inbox-row="${OLD}"]`);
		assert.ok(found !== null);
		return found;
	});
	await page.user.click(row);
	await shows(OLD);
	await page.screen.findByRole("button", { name: "Done" });
	/** What was open since, and which of it took presses. */
	const opened = new Set<string>();
	const pressable = new Set<string>();
	const observer = new MutationObserver(() => {
		const now = detail()?.getAttribute(DETAIL);
		if (!now) return;
		opened.add(now);
		if (!detail()?.hasAttribute("inert")) pressable.add(now);
	});
	observer.observe(document.body, { subtree: true, childList: true, attributes: true });
	return { ...made, opened, pressable, stop: () => observer.disconnect(), ...update(made.server) };
}

it("stays on a task updated while it is open in the Inbox, and takes no press on another meanwhile", async () => {
	const { server, opened, pressable, stop } = await openOld();
	server.versions = [{ request: OLD, updated: false, replaced: true, current: request }];
	server.closed.add(OLD);
	server.changed();
	await shows(request);
	assert.ok(opened.has("other"), "Pi Roam moved on, which this is about");
	assert.ok(detail()?.hasAttribute("inert"), "not at once");
	await waitFor(() => assert.ok(!detail()?.hasAttribute("inert")), { timeout: 3_000 });
	stop();
	assert.ok(!pressable.has("other"), "the other task never took a press");
	await shows(request);
});

/** The agent updates the open task; the server says so only once `say` is called. */
function update(server: Awaited<ReturnType<typeof task>>["server"]) {
	return {
		update: async () => {
			const { promise, resolve: say } = Promise.withResolvers<void>();
			server.versionsHeld = promise;
			server.versions = [{ request: OLD, updated: false, replaced: true, current: request }];
			server.closed.add(OLD);
			server.changed();
			await shows("other");
			await waitFor(() => assert.ok(detail()?.hasAttribute("inert"), "blocked while it waits"));
			return say;
		},
	};
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("leaves the person where they are when the server answers only after the block ended", async () => {
	const { update, opened, stop } = await openOld();
	const say = await update();
	await waitFor(() => assert.ok(!detail()?.hasAttribute("inert")), { timeout: 4_000 });
	const field = await page.screen.findByLabelText<HTMLTextAreaElement>("Note (optional)");
	await page.user.type(field, "For the neighbour");
	say();
	await pause(300);
	stop();
	assert.ok(!opened.has(request), "never moved");
	await page.screen.findByText(/^The task you had open was updated/);
	assert.ok(document.activeElement === field, "the focus stays");
	assert.ok(!detail()?.hasAttribute("inert"));
});

/** Something to press that another part of the page draws; the press lands on what is inside it. */
function control(tag: string, attributes: Readonly<Record<string, string>>): Element {
	const made = document.body.appendChild(document.createElement(tag));
	for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
	drawn.push(made);
	return made.appendChild(document.createElement("b"));
}
const drawn: Element[] = [];
afterEach(() => {
	for (const each of drawn.splice(0)) each.remove();
});

for (const [does, act] of [
	["picks another item", () => page.user.click(document.querySelector(`[data-coding-inbox-row="${request}"]`)!)],
	["presses a filter", async () => page.user.click(await page.screen.findByRole("button", { name: /^All types/ }))],
	["presses Escape", () => page.user.keyboard("{Escape}")],
	["moves with Tab", () => page.user.keyboard("{Tab}")],
	[
		"types something",
		() => {
			const field = document.body.appendChild(document.createElement("input"));
			field.focus();
			return page.user.keyboard("A").finally(() => field.remove());
		},
	],
	["presses an arrow", () => page.user.click(document.querySelector("[data-coding-inbox-previous]")!)],
	["closes the item", () => page.user.click(page.screen.getByRole("button", { name: /^Close/ }))],
	["follows a link", () => page.user.click(control("a", { href: "#x" }))],
	["picks from a menu", () => page.user.click(control("span", { role: "menuitemradio" }))],
	["goes back", () => window.dispatchEvent(new PopStateEvent("popstate"))],
	["picks a choice", () => page.user.click(control("span", { role: "radio" }))],
] as const)
	it(`ends the wait at once when the person ${does}`, async () => {
		const { update } = await openOld({
			request: "question",
			type: Question.name,
			input: { question: "Which one?" },
		});
		const say = await update();
		await act();
		await waitFor(() => assert.ok(!detail()?.hasAttribute("inert"), "free"), { timeout: 500 });
		const chosen = detail()?.getAttribute(DETAIL);
		say();
		await pause(300);
		assert.equal(detail()?.getAttribute(DETAIL), chosen, "not moved");
		assert.ok(!detail()?.hasAttribute("inert"));
	});

it("keeps the block, and goes back to the task, for a modifier alone, a shortcut and a key that does nothing", async () => {
	const { update, opened, pressable, stop } = await openOld();
	const say = await update();
	const alone = ["Shift", "Meta", "Control", "Alt", "CapsLock", "Fn"].map((key) => ({ key }));
	const shortcuts = [
		{ key: "c", metaKey: true },
		{ key: "Tab", altKey: true },
		{ key: "ArrowDown", ctrlKey: true },
	];
	for (const press of [...alone, ...shortcuts, { key: "x" }]) {
		for (const type of ["keydown", "keyup"])
			document.body.dispatchEvent(new KeyboardEvent(type, { ...press, bubbles: true }));
		assert.ok(detail()?.hasAttribute("inert"), press.key);
	}
	say();
	await shows(request);
	stop();
	assert.ok(opened.has("other") && !pressable.has("other"));
});

it("keeps the block when the person presses the blocked item", async () => {
	const { update, stop } = await openOld();
	const say = await update();
	detail()?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
	detail()?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	assert.ok(detail()?.hasAttribute("inert"));
	say();
	await shows(request);
	stop();
});

it("waits for the list, which Pi Roam takes away while it reads it again", async () => {
	const { update, server, pressable, stop } = await openOld();
	const say = await update();
	// The server is slow with the list, and fast with the answer.
	const { promise, resolve: list } = Promise.withResolvers<void>();
	server.listHeld = promise;
	server.changed();
	await waitFor(() => assert.ok(document.querySelector("[data-coding-inbox-list]") === null));
	say();
	await pause(300);
	assert.ok(detail()?.hasAttribute("inert"), "still blocked");
	list();
	await shows(request);
	stop();
	assert.ok(!pressable.has("other"));
});

it("leaves the person at the next item with a link when the new version never gets a row", async () => {
	const { update, server, opened, stop } = await openOld();
	server.unlisted.add(request);
	const say = await update();
	say();
	await pause(300);
	assert.ok(detail()?.hasAttribute("inert"), "it may still come");
	const link = await waitFor(() => page.screen.getByRole("link", { name: "Open the current one" }), {
		timeout: 4_000,
	});
	assert.ok(link.getAttribute("href")?.includes(`~inbox/${request}`));
	stop();
	assert.ok(!detail()?.hasAttribute("inert"));
	assert.ok(!opened.has(request));
});

it("keeps the block when the answer can't be read, and while the plugin presses something itself", async () => {
	const { update, server, stop } = await openOld();
	const say = await update();
	pressItself(document.querySelector<HTMLElement>("[data-coding-inbox-previous]")?.parentElement);
	pressItself(control("button", {}).parentElement);
	assert.ok(detail()?.hasAttribute("inert"));
	server.versionsFail = true;
	say();
	await pause(300);
	assert.ok(detail()?.hasAttribute("inert"));
	await waitFor(() => assert.ok(!detail()?.hasAttribute("inert")), { timeout: 4_000 });
	stop();
	assert.equal(detail()?.getAttribute(DETAIL), "other");
});

it("doesn't open the task again when the person closed it", async () => {
	const { update } = await openOld();
	const say = await update();
	await page.user.click(page.screen.getByRole("button", { name: /^Close/ }));
	say();
	await pause(500);
	assert.ok(detail() === null);
});

it("keeps the block when a press lands below the next item, which is a line high while it loads", async () => {
	const { update, pressable, stop } = await openOld();
	const say = await update();
	const item = detail()!;
	item.getBoundingClientRect = () => new DOMRect(800, 60, 480, 24);
	// Where Done was, and will be again.
	const at = { bubbles: true, clientX: 1_200, clientY: 570, detail: 1 };
	for (const around of [item.parentElement!, document.querySelector("[data-coding-inbox]")!, document.body])
		for (const type of ["pointerdown", "click"]) around.dispatchEvent(new MouseEvent(type, at));
	assert.ok(detail()?.hasAttribute("inert"));
	say();
	await shows(request);
	stop();
	assert.ok(!pressable.has("other"));
});

it("keeps the block for a press on a control of the blocked item", async () => {
	const { update, pressable, stop } = await openOld();
	const say = await update();
	const done = await waitFor(() => {
		const found = [...detail()!.querySelectorAll("button")].find((each) => each.textContent === "Done");
		assert.ok(found !== undefined);
		return found;
	});
	done.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, detail: 1 }));
	assert.ok(detail()?.hasAttribute("inert"));
	say();
	await shows(request);
	stop();
	assert.ok(!pressable.has("other"));
});

it("goes back to the person's own task when the one Pi Roam opened instead is updated too", async () => {
	const { server, update, stop } = await openOld({
		request: "last",
		type: Task.name,
		input: { ...INPUT, number: 14 },
	});
	const say = await update();
	// Its title is there: from now on the plugin knows it as a task.
	await waitFor(() => assert.ok(detail()?.querySelector('[data-wow-inbox-slot="task"]')));
	server.versions = [
		...server.versions,
		{ request: "other" as RequestId, updated: false, replaced: true, current: "last" as RequestId },
	];
	server.closed.add("other");
	server.changed();
	await waitFor(() => assert.notEqual(detail()?.getAttribute(DETAIL), "other"));
	say();
	await shows(request);
	await pause(300);
	stop();
	await shows(request);
});

it("lets Pi Roam move on from a task that was settled, and takes presses again", async () => {
	const { server, stop } = await openOld();
	server.closed.add(OLD);
	server.changed();
	await shows("other");
	await waitFor(() => assert.ok(!detail()?.hasAttribute("inert")));
	await new Promise((done) => setTimeout(done, 200));
	stop();
	await shows("other");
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
