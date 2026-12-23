// The number at the end of each title: in the list, the opened item and the chat card.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Question } from "@earendil-works/pi-roam/v1";
import { RequestCard } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Task } from "../own.ts";
import { at, card, closePage, type More, page, request, session } from "./card.tsx";

afterEach(closePage);

const INBOX = "/-/~inbox?app=pi.coding.app";
const TASK = { number: 12, title: "Renew the domain", context: "It runs out.", steps: "Press Renew" };
const MORE: readonly More[] = [
	{ request: "task", type: Task.name, input: TASK },
	{ request: "sign-in", type: "pi.mcp.sign-in", input: {} },
	{ request: "other", type: "acme.polls.vote", input: {} },
];
const NUMBERS = { [request]: 17, "sign-in": 18, other: 19 };

/** A title's words with its number, whether it is an element or a mark that CSS shows. */
const words = (title: Element | null | undefined) => {
	if (!title) return "";
	const mark = title.getAttribute("data-wow-inbox-number");
	return `${title.textContent}${mark === null ? "" : ` ${mark}`}`;
};
const row = (of: string) => document.querySelector(`[data-coding-inbox-row="${of}"]`)?.firstElementChild;
const says = (title: () => Element | null | undefined, text: string) =>
	waitFor(() => assert.equal(words(title()), text));

it("ends every title in the list with its number, and keeps the Urgent label apart", async () => {
	await card({ address: INBOX, more: MORE, numbers: NUMBERS, why: "Urgent: It stops." });
	await says(() => row(request), "Deploy now? #17");
	await says(() => row("task"), "Renew the domain #12");
	await says(() => row("sign-in"), "Deploy now? #18");
	await says(() => row("other"), "Deploy now? #19");
	const label = await page.screen.findByText("Urgent");
	assert.ok(!row(request)?.contains(label), "the label is beside the time");
});

for (const [type, input, text] of [
	[Question.name, { question: "Deploy **now**?\n\nTo staging." }, /^Deploy now\?\s*To staging\. #17$/],
	[Task.name, TASK, /^Renew the domain #12$/],
	["pi.mcp.sign-in", {}, /^Deploy now\? #17$/],
] as const)
	it(`ends the opened item's title and the chat card's with it: ${type}`, async () => {
		await card({ type, input, numbers: NUMBERS, address: `/-/~inbox/${request}?app=pi.coding.app` });
		await waitFor(() => assert.match(words(document.querySelector("[data-coding-inbox-detail] h2")), text));
		await closePage();
		await card({ type, input, numbers: NUMBERS, body: <InChat /> });
		await waitFor(() => assert.match(words(document.querySelector("h3")), text));
	});

it("shows a card without a number where the markup around it says nothing", async () => {
	await card({ type: "pi.mcp.sign-in", input: {}, numbers: NUMBERS });
	await page.screen.findByRole("heading", { name: "Deploy now?" });
	await new Promise((done) => setTimeout(done, 200));
	assert.equal(words(document.querySelector("h3")), "Deploy now?");
});

it("leaves a question answerable, and its title whole, when numbers fail", async () => {
	const { sent } = await card({ choices: ["Yes", "No"], numbers: "fails" });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "Go.");
	await page.user.click(page.screen.getByRole("button", { name: "Submit" }));
	await waitFor(() => assert.equal(sent.length, 2));
	assert.match(sent[0]?.text ?? "", /\n\nQuestion: Deploy now\?\n/);
	assert.equal(words(document.querySelector("h3")), "Deploy now?");
});

it("names the number in the message with a question's context", async () => {
	const { sent } = await card({ choices: ["Yes", "No"], numbers: NUMBERS });
	await says(() => document.querySelector("h3"), "Deploy now? #17");
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "Go.");
	await page.user.click(page.screen.getByRole("button", { name: "Submit" }));
	await waitFor(() => assert.match(sent[0]?.text ?? "", /\n\nQuestion: #17 Deploy now\?\n/));
});

/** The card as a session's transcript marks it. */
function InChat() {
	return (
		<div data-coding-session={session}>
			<div data-scroll-anchor={`entry:${at.entry}`}>
				<div data-transcript-entry="pi.things.request">
					<RequestCard at={at} request={request} />
				</div>
			</div>
		</div>
	);
}
