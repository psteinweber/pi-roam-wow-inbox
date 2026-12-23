// The form on page stand-ins, beside the real things plugin, so these cases also prove that this form is the one used.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Question } from "@earendil-works/pi-roam/v1";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { QuestionTitle } from "../question-title.tsx";
import { card, closePage, page, request } from "./card.tsx";

afterEach(closePage);

/** Presses Submit once it can be pressed: it waits while a pasted image finds out where to upload. */
const submit = async () => {
	const button = await page.screen.findByRole("button", { name: "Submit" });
	await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false));
	await page.user.click(button);
};

it("sends the context first, then the exact choice", async () => {
	const { sent } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "Only to staging.");
	await submit();
	await waitFor(() => assert.equal(sent.length, 2));
	assert.equal(sent[0]?.to, "agent");
	assert.match(
		sent[0]?.text ?? "",
		/Question: Deploy now\?\n\nThe user chose: Yes\n\nContext from the user: Only to staging\./,
	);
	assert.deepEqual(sent[1], { to: "answer", text: "Yes" });
});

it("sends only the choice without context", async () => {
	const { sent } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "No" }));
	await submit();
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: "No" }]));
});

it("sends no answer when the context fails, and retries it under the same id", async () => {
	const { sent, server } = await card({ choices: ["Yes", "No"] });
	server.refuseContext = true;
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "Later.");
	await submit();
	await page.screen.findByText(/your answer wasn't sent either/);
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
	);
	server.refuseContext = false;
	await submit();
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "agent", "answer"],
		),
	);
	assert.equal(sent[0]?.id, sent[1]?.id);
});

it("sends nothing when the question was settled meanwhile", async () => {
	const { sent, server } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "Too late.");
	server.answerable = false;
	await submit();
	await page.screen.findByText(/your answer wasn't sent either/);
	assert.deepEqual(sent, []);
});

it("keeps a question without choices as one text field", async () => {
	const { sent } = await card({});
	await page.user.type(await page.screen.findByLabelText("Your answer"), "In an hour.");
	assert.ok(page.screen.queryByLabelText("Context (optional)") === null, "no context field");
	await submit();
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: "In an hour." }]));
});

it("leaves the same open question answerable with the plugin off", async () => {
	const { sent } = await card({ choices: ["Yes", "No"], plugin: false });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	assert.ok(page.screen.queryByLabelText("Context (optional)") === null, "no context field");
	await submit();
	await waitFor(() => assert.deepEqual(sent, [{ to: "answer", text: "Yes" }]));
});

it("labels an urgent question above its title, in the card and in the full view", async () => {
	await card({ choices: ["Yes", "No"], why: "Urgent: Payments stopped." });
	await waitFor(() => assert.equal(page.screen.getByRole("heading").textContent, "UrgentDeploy now?"));
	page.render(<FullView />);
	await waitFor(() => assert.equal(page.screen.getByRole("heading").textContent, "UrgentDeploy now?"));
	assert.equal(page.screen.getAllByText("Urgent").length, 1);
	assert.equal(document.querySelector("[data-wow-inbox-reason]")?.textContent, "Payments stopped.");
});

it("shows no label on a normal question", async () => {
	await card({ choices: ["Yes", "No"], why: "This is not Urgent: it can wait." });
	await page.screen.findByRole("radio", { name: "Yes" });
	assert.ok(page.screen.queryByText("Urgent") === null, "no label");
});

it("sends context as the answer when no choice fits, then closes the question", async () => {
	const { sent } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "None of these, see context" }));
	await page.user.type(await page.screen.findByLabelText("Context (required)"), "Ask me on Monday.");
	await submit();
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "decline"],
		),
	);
	assert.match(sent[0]?.text ?? "", /None of the offered choices fit[\s\S]*Answer from the user: Ask me on Monday\./);
});

it("says what is missing in the full view, and sends nothing", async () => {
	const { sent } = await card({ choices: ["Yes", "No"] });
	page.render(<FullView />);
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "Only context.");
	await submit();
	await page.screen.findByText(/^Pick an answer\. If none fits/);
	await page.user.clear(await page.screen.findByLabelText("Context (optional)"));
	await page.user.click(await page.screen.findByRole("radio", { name: "None of these, see context" }));
	await submit();
	await page.screen.findByText("Write your answer in the context field or add an image.");
	assert.deepEqual(sent, []);
});

it("labels an urgent question beside the time of its Inbox row", async () => {
	await card({ choices: ["Yes", "No"] });
	const row = (why: string, place = true) => (
		<ul>
			<li data-coding-inbox-item="r1">
				<div data-testid="actions">{place && <time>4m</time>}</div>
				<button type="button">
					<QuestionTitle input={{ question: "Deploy now?" }} />
					<span data-coding-inbox-reason="">{why}</span>
				</button>
			</li>
		</ul>
	);
	page.render(row("Urgent: Payments stopped."));
	const label = await page.screen.findByText("Urgent");
	assert.ok(page.screen.getByTestId("actions").contains(label), "beside the time");
	await page.screen.findByText("Payments stopped.");
	assert.equal(document.querySelector("[data-coding-inbox-reason]")?.textContent, "Urgent: Payments stopped.");
	page.render(<section>{row("Urgent: Payments stopped.", false)}</section>);
	await waitFor(() => assert.ok(page.screen.queryByText("Urgent") === null, "no place for a label"));
	assert.ok(page.screen.queryByText("Payments stopped.") === null, "the prefix stays without the label");
	page.render(<div>{row("It can wait.")}</div>);
	await waitFor(() => assert.ok(page.screen.queryByText("Urgent") === null, "no label"));
});

it("sends a note on another request, leaving it open", async () => {
	const { sent } = await card({ type: "pi.mcp.sign-in", why: "Read-only access." });
	page.render(<Detail />);
	await page.user.type(await page.screen.findByLabelText("Note to the agent"), "This needs more than read-only.");
	await page.user.click(page.screen.getByRole("button", { name: "Send note" }));
	await page.screen.findByText("Note sent. The request is still open.");
	assert.deepEqual(
		sent.map(({ to }) => to),
		["agent"],
	);
	assert.match(
		sent[0]?.text ?? "",
		/still open[\s\S]*Request: Deploy now\?\nRequest id: r1\nReason given: Read-only access\./,
	);
	assert.match(sent[0]?.text ?? "", /Note from the user: This needs more than read-only\.$/);
});

it("keeps a failed note for a retry under the same id", async () => {
	const { sent, server } = await card({ type: "pi.mcp.sign-in" });
	page.render(<Detail />);
	server.refuseContext = true;
	await page.user.type(await page.screen.findByLabelText("Note to the agent"), "Later.");
	await page.user.click(page.screen.getByRole("button", { name: "Send note" }));
	await page.screen.findByText("Couldn't send your note. Try again.");
	server.refuseContext = false;
	await page.user.click(page.screen.getByRole("button", { name: "Send note" }));
	await page.screen.findByText("Note sent. The request is still open.");
	assert.equal(sent.length, 2);
	assert.equal(sent[0]?.id, sent[1]?.id);
});

it("shows no note on a question, which has its own field", async () => {
	await card({ choices: ["Yes", "No"] });
	page.render(<Detail />);
	await page.screen.findByRole("radio", { name: "Yes" });
	assert.ok(page.screen.queryByLabelText("Note to the agent") === null, "no note");
});

for (const type of [Question.name, "pi.mcp.sign-in"])
	it(`draws an agent's Markdown in the reason, with links and a copy button: ${type}`, async () => {
		const why = "**Needed:** see [the docs](https://example.com/docs)\n\n```\nread:orders\nwrite:orders\n```";
		await card({ choices: ["Yes", "No"], type, why });
		page.render(<Detail />);
		const link = await page.screen.findByRole("link", { name: "the docs" });
		assert.equal(link.getAttribute("href"), "https://example.com/docs");
		assert.equal(page.screen.getByText("Needed:").tagName, "STRONG");
		await page.screen.findByRole("button", { name: "Copy" });
	});

it("draws Markdown in a question's title, and plain text in the list", async () => {
	await card({ choices: ["Yes", "No"] });
	const question = "Use **this** [link](https://example.com)?";
	page.render(
		<h2>
			<QuestionTitle input={{ question }} />
		</h2>,
	);
	await page.screen.findByRole("link", { name: "link" });
	page.render(
		<ul>
			<li data-coding-inbox-item="r1">
				<QuestionTitle input={{ question }} />
			</li>
		</ul>,
	);
	await page.screen.findByText("Use this link?");
	assert.ok(page.screen.queryByRole("link") === null, "no link in a row");
});

it("sends with Cmd+Enter or Ctrl+Enter in a text field, and not with Enter alone", async () => {
	const { sent } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.type(await page.screen.findByLabelText("Context (optional)"), "One{Enter}two");
	assert.equal(sent.length, 0);
	await page.user.keyboard("{Meta>}{Enter}{/Meta}");
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "answer"],
		),
	);
	assert.match(sent[0]?.text ?? "", /Context from the user: One\ntwo$/);
});

it("sends a written answer and a note with Ctrl+Enter", async () => {
	const written = await card({});
	await page.user.type(await page.screen.findByLabelText("Your answer"), "Later.{Control>}{Enter}{/Control}");
	await waitFor(() => assert.deepEqual(written.sent, [{ to: "answer", text: "Later." }]));
	await closePage();
	const noted = await card({ type: "pi.mcp.sign-in" });
	page.render(<Detail />);
	await page.user.type(await page.screen.findByLabelText("Note to the agent"), "Hi.{Control>}{Enter}{/Control}");
	await waitFor(() => assert.equal(noted.sent.length, 1));
});

/** The Inbox's detail as the coding app marks it; the page draws the plugin's page hold itself. */
function Detail() {
	return (
		<div data-coding-inbox-detail={request}>
			<FullView />
		</div>
	);
}

/** Pastes `files` into the context field. */
async function paste(...files: File[]) {
	await page.user.click(await page.screen.findByLabelText(/^Context/));
	const data = { files, types: ["Files"], getData: () => "" };
	const event = new Event("paste", { bubbles: true, cancelable: true });
	Object.defineProperty(event, "clipboardData", { value: data });
	document.activeElement?.dispatchEvent(event);
}

const image = (name: string, type = "image/png") => new File(["x"], name, { type });

it("uploads a pasted image on submit and sends it with the choice", async () => {
	const { sent, server } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await paste(image("shot.png"), image("gone.png"));
	await page.user.click(await page.screen.findByRole("button", { name: "Remove gone.png" }));
	assert.deepEqual(server.uploaded, [], "nothing uploaded before submit");
	await submit();
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "answer"],
		),
	);
	assert.deepEqual(server.uploaded, ["shot.png"]);
	assert.match(sent[0]?.text ?? "", /The user chose: Yes\n\nImages from the user: @shot\.png$/);
});

it("takes an image alone as the answer when no choice fits", async () => {
	const { sent } = await card({ choices: ["Yes", "No"] });
	await page.user.click(await page.screen.findByRole("radio", { name: "None of these, see context" }));
	await paste(image("shot.png"));
	await submit();
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "decline"],
		),
	);
});

it("sends nothing when an image doesn't upload, and works on a retry", async () => {
	const { sent, server } = await card({ choices: ["Yes", "No"] });
	server.refuseUpload = true;
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await paste(image("shot.png"));
	await submit();
	await page.screen.findByText(/your answer wasn't sent either/);
	assert.deepEqual(sent, []);
	server.refuseUpload = false;
	await submit();
	await waitFor(() =>
		assert.deepEqual(
			sent.map(({ to }) => to),
			["agent", "answer"],
		),
	);
});

it("takes four images of the known types at most", async () => {
	await card({ choices: ["Yes", "No"] });
	await paste(image("a.svg", "image/svg+xml"));
	await page.screen.findByText(/^You can add up to 4 images/);
	await paste(...["1", "2", "3", "4", "5"].map((name) => image(`${name}.png`)));
	await waitFor(() => assert.equal(page.screen.getAllByRole("button", { name: /^Remove/ }).length, 4));
	await page.screen.findByText(/^You can add up to 4 images/);
});

/** The full form, as the Inbox shows it. */
function FullView() {
	return <RequestSheet state={useRequest(request)} />;
}
