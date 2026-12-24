// The text box with a part of another plugin in it, a stand-in for a dictation: what it may send, and what it never does.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Question } from "@earendil-works/pi-roam/v1";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Task } from "../own.ts";
import { at, card, closePage, page, request, session } from "./card.tsx";

afterEach(closePage);

const button = (name: string) => page.screen.findByRole("button", { name });
const press = async (name: string) => page.user.click(await button(name));
const settle = () => new Promise((done) => setTimeout(done, 100));
const choices = ["Yes", "No"];
const INPUT = { number: 12, title: "Renew the domain", context: "It runs out.", steps: "1. Press Renew" };
const task = (more: Omit<Parameters<typeof card>[0], "type"> = {}) =>
	card({ type: Task.name, input: INPUT, microphone: true, ...more });
const field = (label: string) => page.screen.findByLabelText(label);
const Full = () => <RequestSheet state={useRequest(request)} />;

it("has no microphone without a plugin that brings one", async () => {
	await card({ choices });
	await field("Context (optional)");
	assert.ok(page.screen.queryByRole("button", { name: "Dictate" }) === null);
});

it("gives a part the asking conversation, and takes its words at the caret", async () => {
	const { sent } = await card({ choices, microphone: true });
	assert.deepEqual(JSON.parse((await button("Dictate")).dataset.where ?? ""), {
		workspace: session,
		session,
		conversation: at.conversation,
	});
	await page.user.type(await field("Context (optional)"), "Hello");
	await press("Dictate");
	await press("Stop");
	assert.equal((await field("Context (optional)")).textContent, "Hello spoken words");
	assert.deepEqual(sent, []);
});

for (const full of [false, true])
	it(`leaves a part's words in the field of a question without a choice: ${full ? "Inbox" : "card"}`, async () => {
		const { sent } = await card({ choices, microphone: true });
		if (full) page.render(<Full />);
		await press("Dictate");
		await press("Stop and send");
		await page.screen.findByText(/^Not sent yet\. Your text is in the field/);
		await settle();
		assert.deepEqual(sent, []);
		assert.equal((await field("Context (optional)")).textContent, "spoken words");
	});

it("sends the choice made with a part's words", async () => {
	const { sent } = await card({ choices, microphone: true });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await press("Dictate");
	await press("Stop and send");
	await waitFor(() => assert.equal(sent.length, 2));
	assert.match(sent[0]?.text ?? "", /The user chose: Yes\n\nContext from the user: spoken words$/);
	assert.deepEqual(sent[1], { to: "answer", text: "Yes" });
});

it("never answers a question without choices from a part", async () => {
	const { sent } = await card({ microphone: true });
	await press("Dictate");
	await press("Stop and send");
	await page.screen.findByText(/^Not sent yet\. Check your text/);
	await settle();
	assert.deepEqual(sent, []);
	await press("Submit");
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: "spoken words" }]));
});

it("settles nothing while a part still has words to add", async () => {
	const { sent } = await card({ choices, microphone: true });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await press("Dictate");
	for (const name of ["Submit", "Decline", "Untyped"]) {
		await press(name);
		await settle();
		assert.deepEqual(sent, [], name);
	}
	await page.user.type(await field("Context (optional)"), "{Meta>}{Enter}{/Meta}");
	await page.screen.findByText(/^Something is still being added/);
	assert.deepEqual(sent, []);
	await press("Stop");
	await press("Submit");
	await waitFor(() => assert.equal(sent.length, 2));
});

it("sends only the text of a task from a part, and holds back Done and Hand off meanwhile", async () => {
	const { sent } = await task();
	await press("Dictate");
	await press("Done");
	await press("Decline");
	await page.screen.findByText(/^Something is still being added/);
	assert.equal(sent.length, 0);
	await press("Stop and send");
	await page.screen.findByText(/^Sent\. The task is still open/);
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
	);
	assert.match(sent[0]?.text ?? "", /stays open[\s\S]*From the user: spoken words$/);
	assert.equal((await field("Note (optional)")).textContent, "");
});

it("sends a note from a part and leaves the request open", async () => {
	const { sent } = await card({ type: "pi.mcp.sign-in", microphone: true });
	page.render(
		<div data-coding-inbox-detail={request}>
			<Full />
		</div>,
	);
	await field("Note to the agent");
	await press("Dictate");
	await press("Stop and send");
	await page.screen.findByText("Note sent. The request is still open.");
	assert.match(sent[0]?.text ?? "", /Note from the user: spoken words$/);
	assert.equal(sent.length, 1);
});

it("adds a line with Enter in every form", async () => {
	for (const type of [Question.name, Task.name]) {
		const { sent } = type === Task.name ? await task() : await card({ microphone: true });
		const box = await field(type === Task.name ? "Note (optional)" : "Your answer");
		await page.user.type(box, "One{Enter}two");
		await settle();
		assert.deepEqual(sent, [], type);
		assert.match(box.textContent ?? "", /One\ntwo/);
		await closePage();
	}
	await card({});
});

it("works for someone who can't read the conversation", async () => {
	const { sent } = await card({
		reachable: false,
		microphone: true,
		address: `/-/~inbox/${request}?app=pi.coding.app`,
	});
	await press("Dictate");
	await press("Stop");
	await press("Submit");
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: "spoken words" }]));
});

it("takes neither the focus nor a part's key from the rest of the page", async () => {
	await card({ choices, microphone: true });
	const box = await field("Context (optional)");
	assert.ok(!box.contains(document.activeElement), "no focus as it appears");
	await page.user.keyboard("{Control>}{Shift>}d{/Shift}{/Control}");
	await settle();
	await button("Dictate");
	await page.user.click(box);
	await page.user.keyboard("{Control>}{Shift>}d{/Shift}{/Control}");
	await button("Stop");
});

it("takes dropped images, and a copy that is also text as text", async () => {
	await card({ choices });
	const box = await field("Context (optional)");
	await page.user.click(box);
	const give = (kind: "drop" | "paste", words: string, name: string) => {
		const files = [new File(["x"], name, { type: "image/png" })];
		const event = new Event(kind, { bubbles: true, cancelable: true });
		const value = { files, types: ["Files"], getData: (type: string) => (type === "text/plain" ? words : "") };
		Object.defineProperty(event, kind === "drop" ? "dataTransfer" : "clipboardData", { value });
		box.dispatchEvent(event);
	};
	give("drop", "", "dropped.png");
	await button("Remove dropped.png");
	give("paste", "1\t2", "cells.png");
	await waitFor(() => assert.equal(box.textContent, "1\t2"));
	assert.ok(page.screen.queryByRole("button", { name: "Remove cells.png" }) === null);
});
