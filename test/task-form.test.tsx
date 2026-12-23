// A task's form and its snoozes.
import assert from "node:assert/strict";
import { afterEach, it, mock } from "node:test";
import { waitFor } from "@testing-library/dom";
import { DAY_MS, Task } from "../own.ts";
import { card, closePage, page, request, session } from "./card.tsx";

afterEach(closePage);

const INPUT = {
	number: 12,
	title: "Renew the domain",
	context: "The domain runs out on Friday. **The shop** stops without it.",
	steps: "1. Open [the registrar](https://example.com)\n2. Press Renew",
};
const INBOX_ITEM = `/-/~inbox/${request}?app=pi.coding.app`;
const button = (name: string) => page.screen.findByRole("button", { name });
const task = (more: Omit<Parameters<typeof card>[0], "type"> = {}) =>
	card({ type: Task.name, input: INPUT, why: "Only you have the login.", ...more });

/** The snoozes the page wrote last. */
const written = () =>
	page.log.calls
		.filter(({ contract, method }) => contract === "pi.preferences.mine" && method === "set")
		.map(({ args }) => (args as { value: unknown }).value)
		.at(-1);

afterEach(() => mock.timers.reset());

it("shows the title, the number, what it is about and the steps, in that order", async () => {
	await task({ input: { ...INPUT, due: "2030-01-31" } });
	await page.screen.findByRole("link", { name: "the registrar" });
	const text = document.body.textContent ?? "";
	const places = ["Renew the domain", "#12", "runs out on Friday", "Only you have the login.", "Press Renew", "Due "];
	const found = places.map((each) => text.lastIndexOf(each));
	assert.ok(!found.includes(-1), `all there: ${found}`);
	assert.deepEqual(
		found,
		found.toSorted((a, b) => a - b),
	);
	assert.match(text, /Due Thu, 31 Jan/);
});

for (const [name, answer, says] of [
	["Done", { to: "answer", text: '{"did":"done"}' }, /pressed "Done"[\s\S]*Carry on/],
	["Decline", { to: "decline", text: "" }, /pressed "Decline"[\s\S]*Don't send it again/],
] as const)
	it(`tells the agent, then closes the task: ${name}, with and without words`, async () => {
		const { sent } = await task();
		await page.user.type(await page.screen.findByLabelText("Note (optional)"), "See the invoice.");
		await page.user.click(await button(name));
		await waitFor(() => assert.equal(sent.length, 2));
		assert.equal(sent[0]?.to, "agent");
		assert.match(sent[0]?.text ?? "", says);
		assert.match(
			sent[0]?.text ?? "",
			/Task: #12 Renew the domain\nRequest id: r1\n\nFrom the user: See the invoice\.$/,
		);
		assert.deepEqual(sent[1], answer);
		await closePage();
		const again = await task();
		await page.user.click(await button(name));
		await waitFor(() => assert.equal(again.sent.length, 2));
		assert.doesNotMatch(again.sent[0]?.text ?? "", /From the user/);
	});

/** Opens "Hand off to…" and types `query` into its search. */
const handOff = async (query = "") => {
	await page.user.click(await button("Hand off to…"));
	const field = await page.screen.findByRole("combobox");
	await row("Library");
	if (query !== "") await page.user.type(field, query);
	return field;
};
const rows = () =>
	[...document.querySelectorAll("[data-command-row]")].map((each) => each.getAttribute("data-command-row"));
const row = (name: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-command-row="${name}"]`);
		assert.ok(found !== null, `${name} among ${rows()}`);
		return found;
	});

it("lists the agent that asked, then people, then the sessions the person may write to", async () => {
	await task();
	await handOff();
	await row("Ann");
	assert.deepEqual(rows(), ["Back to Ads", "Ann", "Library", "Mail"]);
	assert.match((await row("Mail")).textContent ?? "", /Sales/);
	await page.screen.findByText("Sessions. Everyone in the session can then read the task");
});

it("finds a target by name and by project, and hands it over with the keyboard alone", async () => {
	const { sent } = await task();
	const field = await handOff("sales");
	await waitFor(() => assert.deepEqual(rows(), ["Mail"]));
	await page.user.clear(field);
	await page.user.type(field, "ann");
	await waitFor(() => assert.deepEqual(rows(), ["Ann"]));
	await page.user.keyboard("{Enter}");
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "given"],
		),
	);
});

it("gives the task back to the agent", async () => {
	const { sent } = await task();
	await handOff();
	await page.user.click(await row("Back to Ads"));
	await waitFor(() => assert.equal(sent.length, 2));
	assert.match(sent[0]?.text ?? "", /handed the task below back to you[\s\S]*Do it yourself if you can/);
	assert.deepEqual(sent[1], { to: "answer", text: '{"did":"back"}' });
});

const HANDED = { to: "answer", text: '{"did":"handed","session":{"session":"s2","name":"Library"}}' };
const toLibrary = async () => {
	await handOff();
	await page.user.click(await row("Library"));
};

it("hands the task to another session, tells the agent that asked, then closes it", async () => {
	const { sent } = await task({ input: { ...INPUT, due: "2030-01-31" }, why: "Urgent: The shop stops." });
	await page.user.type(await page.screen.findByLabelText("Note (optional)"), "You know the registrar.");
	await toLibrary();
	await waitFor(() => assert.equal(sent.length, 3));
	const [there, told, answer] = sent;
	assert.equal(there?.to, "other");
	assert.match(there?.text ?? "", /^I'm handing you a task that the agent of the session "Ads" had sent to me/);
	assert.match(
		there?.text ?? "",
		/> \*\*Task #12: Renew the domain\*\* \(marked urgent\)[\s\S]*> 2\. Press Renew\n>\n> Due: 2030-01-31/,
	);
	assert.match(there?.text ?? "", /\n\nFrom me: You know the registrar\.\n\n/);
	assert.match(
		there?.text ?? "",
		/pi__agent_to_agent__messages__send\(\{ session: "s1", message \}\)[\s\S]*tell me here instead/,
	);
	assert.equal(told?.to, "agent");
	assert.match(
		told?.text ?? "",
		/handed the task below to the agent of the session "Library" \(session id s2\)\. It isn't done yet/,
	);
	assert.deepEqual(answer, HANDED);
	assert.equal(localStorageOf("handovers"), 0, "nothing left to finish");
});

const localStorageOf = (name: string) =>
	Object.keys(localStorage).filter((key) => key.includes(`wow.inbox.${name}`)).length;

it("hands a task over from the Inbox on a phone", async () => {
	const { sent } = await task({ address: INBOX_ITEM, phone: true });
	await handOff("lib");
	await page.user.click(await row("Library"));
	await waitFor(() => assert.deepEqual(sent.at(-1), HANDED));
});

it("says that nothing was sent when the other session refuses", async () => {
	const { sent, server } = await task();
	server.other = "refuses";
	await toLibrary();
	await page.screen.findByText("You can't hand tasks to Library. Nothing was sent.");
	assert.deepEqual(sent, []);
	await button("Hand off to…");
});

it("finishes a handover whose first message may have arrived, under the same id", async () => {
	const { sent, server } = await task();
	server.other = "lost";
	await toLibrary();
	await page.screen.findByText(/It isn't clear whether Library got the task/);
	assert.ok(page.screen.queryByRole("button", { name: "Hand off to…" }) === null, "to no other target meanwhile");
	server.other = "takes";
	await page.user.click(await button("Try again"));
	await waitFor(() => assert.equal(sent.length, 4));
	assert.deepEqual(
		sent.map(({ to }) => to),
		["other", "other", "agent", "answer"],
	);
	assert.equal(sent[0]?.id, sent[1]?.id);
	assert.equal(sent[0]?.text, sent[1]?.text);
});

it("finishes a handover without telling the other session again", async () => {
	const { sent, server } = await task();
	server.refuseContext = true;
	await toLibrary();
	await page.screen.findByText(/^Library has the task, but it couldn't be closed here/);
	server.refuseContext = false;
	server.refuseAnswer = true;
	await page.user.click(await button("Try again"));
	await waitFor(() => assert.equal(sent.length, 3));
	await page.screen.findByText(/^Library has the task/);
	server.refuseAnswer = false;
	await page.user.click(await button("Try again"));
	await waitFor(() => assert.deepEqual(sent.at(-1), HANDED));
	assert.deepEqual(
		sent.map(({ to }) => to),
		["other", "agent", "agent", "agent", "answer"],
	);
	assert.equal(new Set(sent.filter(({ to }) => to === "agent").map(({ id }) => id)).size, 1);
});

it("tells the other session nothing while the agent that asked can't be told", async () => {
	const { sent, server } = await task();
	server.mayWrite = false;
	await toLibrary();
	await page.screen.findByText(/the task is still open/);
	assert.deepEqual(sent, []);
});

it("offers the text alone only once there is some, sends it, and leaves the task open", async () => {
	const { sent } = await task();
	const field = await page.screen.findByLabelText("Note (optional)");
	assert.ok(page.screen.queryByRole("button", { name: "Send text" }) === null);
	await page.user.type(field, "Which card?");
	await page.user.click(await button("Send text"));
	await page.screen.findByText(/^Sent\. The task is still open/);
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
	);
	assert.match(
		sent[0]?.text ?? "",
		/question or note from the user on the open task[\s\S]*wow__inbox__tasks__update: it keeps its number[\s\S]*withdraw it with pi__things__workspace__withdraw[\s\S]*Task: #12 Renew the domain[\s\S]*From the user: Which card\?$/,
	);
	assert.equal((field as HTMLTextAreaElement).value, "");
	assert.ok(page.screen.queryByRole("button", { name: "Send text" }) === null);
	await page.user.type(field, "Which card?");
	await page.user.click(await button("Send text"));
	await waitFor(() => assert.equal(sent.length, 2));
	assert.notEqual(sent[0]?.id, sent[1]?.id, "asked again on purpose");
	await page.user.click(await button("Done"));
	await waitFor(() => assert.deepEqual(sent.at(-1), { to: "answer", text: '{"did":"done"}' }));
});

it("keeps text that couldn't be sent alone, and sends it once on a retry", async () => {
	const { sent, server } = await task();
	server.refuseContext = true;
	const field = await page.screen.findByLabelText("Note (optional)");
	await page.user.type(field, "Which card?");
	await page.user.click(await button("Send text"));
	await page.screen.findByText(/^Couldn't send it\. Your text is still here/);
	assert.equal((field as HTMLTextAreaElement).value, "Which card?");
	server.refuseContext = false;
	await page.user.click(await button("Send text"));
	await page.screen.findByText(/^Sent\./);
	assert.equal(sent.length, 2);
	assert.equal(sent[0]?.id, sent[1]?.id);
});

it("asks the first agent about a task that was given on, with an image alone", async () => {
	const given = { by: "Paul", note: "", origin: { session, conversation: "1" } };
	const { sent, server } = await task({ reachable: false, input: { ...INPUT, given }, address: INBOX_ITEM });
	const field = await page.screen.findByLabelText("Note (optional)");
	const event = new Event("paste", { bubbles: true, cancelable: true });
	const files = [new File(["x"], "shot.png", { type: "image/png" })];
	Object.defineProperty(event, "clipboardData", { value: { files, types: ["Files"], getData: () => "" } });
	field.dispatchEvent(event);
	await waitFor(async () => assert.equal(((await button("Send text")) as HTMLButtonElement).disabled, false));
	await page.user.click(await button("Send text"));
	await page.screen.findByText(/^Sent\./);
	assert.deepEqual(server.uploaded, ["shot.png"]);
	assert.match(
		sent[0]?.text ?? "",
		/open task[\s\S]*so you can't change or withdraw it[\s\S]*Images from the user: @shot\.png$/,
	);
	assert.equal(sent.length, 1);
});

it("closes nothing when the agent can't be told, and retries under the same id", async () => {
	const { sent, server } = await task();
	server.refuseContext = true;
	await page.user.click(await button("Done"));
	await page.screen.findByText(/the task is still open/);
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
	);
	server.refuseContext = false;
	await page.user.click(await button("Done"));
	await waitFor(() => assert.equal(sent.length, 3));
	assert.equal(sent[0]?.id, sent[1]?.id);
	assert.equal(sent[2]?.to, "answer");
});

it("lets someone who can't read the conversation close the task", async () => {
	const { sent } = await task({ reachable: false, address: INBOX_ITEM });
	await page.user.click(await button("Done"));
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: '{"did":"done"}' }]));
	assert.ok(page.screen.queryByLabelText("Note (optional)") === null, "no words that would go nowhere");
});

it("snoozes until tomorrow, says when it is back, and brings it back", async () => {
	await task({ expiresIn: 60 * DAY_MS });
	await page.user.click(await button("Snooze"));
	await page.user.click(await page.screen.findByRole("menuitem", { name: /^Tomorrow/ }));
	await page.screen.findByText(/^Back /);
	const [snooze] = written() as { request: string; until: number }[];
	assert.equal(snooze?.request, request);
	const back = new Date(snooze?.until ?? 0);
	const tomorrow = new Date();
	tomorrow.setDate(tomorrow.getDate() + 1);
	assert.equal(back.toDateString(), tomorrow.toDateString());
	assert.ok(back.getHours() >= 8 && back.getHours() < 11);
	await page.user.click(await button("Bring back now"));
	await button("Snooze");
});

it("offers no snooze past the due date or the expiry", async () => {
	mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 23, 10, 15) });
	await task({ expiresIn: 7 * DAY_MS });
	await page.user.click(await button("Snooze"));
	await page.screen.findByRole("menuitem", { name: "Next week back Mon or Tue" });
	assert.ok(page.screen.queryByRole("menuitem", { name: /^Next month/ }) === null, "the task is gone by then");
	await closePage();
	await task({ expiresIn: 60 * DAY_MS });
	await page.user.click(await button("Snooze"));
	await page.screen.findByRole("menuitem", { name: "Next month back 4 to 6 Jan" });
	await closePage();
	await task({ expiresIn: 60 * DAY_MS, input: { ...INPUT, due: "2020-01-01" } });
	await button("Done");
	assert.ok(page.screen.queryByRole("button", { name: "Snooze" }) === null, "overdue");
});

it("sends only the text with Cmd+Enter, and nothing from an empty field", async () => {
	const { sent } = await task();
	const field = await page.screen.findByLabelText("Note (optional)");
	await page.user.type(field, "{Meta>}{Enter}{/Meta}");
	await page.user.type(field, "Which card?{Meta>}{Enter}{/Meta}");
	await waitFor(() => assert.equal((field as HTMLTextAreaElement).value, ""));
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
		"the task stays open",
	);
	assert.match(sent[0]?.text ?? "", /isn't done, and it stays open[\s\S]*From the user: Which card\?$/);
});

const giveToAnn = async () => {
	await handOff();
	await page.user.click(await row("Ann"));
};

it("tells the agent, then gives the task and the note to the person chosen", async () => {
	const { sent } = await task();
	await page.user.type(await page.screen.findByLabelText("Note (optional)"), "You have the card.");
	await giveToAnn();
	await waitFor(() => assert.equal(sent.length, 2));
	assert.match(sent[0]?.text ?? "", /giving the task below to Ann[\s\S]*From the user to Ann: You have the card\.$/);
	assert.deepEqual(sent[1], { to: "given", text: "ann: You have the card." });
});

it("says so when the task can't be given, and leaves it open", async () => {
	const { sent, server } = await task();
	server.refuseGive = true;
	await giveToAnn();
	await page.screen.findByText(/the task couldn't be closed/);
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
	);
	await button("Done");
});

it("shows who gave a task, and sends the answer to the agent that first asked", async () => {
	const given = { by: "Paul", note: "You have the card.", origin: { session, conversation: "1" } };
	const { sent } = await task({ reachable: false, input: { ...INPUT, given }, address: INBOX_ITEM });
	await page.screen.findByText("From Paul: You have the card.");
	await page.user.click(await button("Done"));
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "answer"],
		),
	);
});

it("closes a task without words for someone who may not write to the agent, and drops no words", async () => {
	const { sent, server } = await task();
	server.mayWrite = false;
	await page.user.type(await page.screen.findByLabelText("Note (optional)"), "Paid.");
	await page.user.click(await button("Done"));
	await page.screen.findByText(/^You can't write to this agent/);
	assert.deepEqual(sent, []);
	await page.user.clear(await page.screen.findByLabelText("Note (optional)"));
	await page.user.click(await button("Done"));
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: '{"did":"done"}' }]));
});
