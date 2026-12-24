// Pictures and files named in an item's text, against a stand-in for Pi Roam's `Files`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Task } from "../own.ts";
import { BYTES_MAX } from "../picture-load.ts";
import { plainText } from "../rich-text.tsx";
import { card, closePage, page, request } from "./card.tsx";
import { type Disk, filesStandIn } from "./files-stand-in.ts";

const Full = () => <RequestSheet state={useRequest(request)} />;

let undo = () => {};
afterEach(async () => {
	await closePage();
	undo();
	undo = () => {};
});

const PNG = Uint8Array.from("\x89PNG\r\n\x1a\n and the rest", (char) => char.charCodeAt(0));
const DISK: Disk = {
	"/tmp/x/a.png": PNG,
	"/tmp/x/b.png": PNG,
	"/work/out/c.png": PNG,
	"/tmp/x/secret.png": "refused",
	"/tmp/x/fake.png": Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
	"/tmp/x/huge.png": new Uint8Array(BYTES_MAX + 1),
	"/tmp/x/drawing.svg": Buffer.from("<svg/>"),
	"/tmp/x/notes.pdf": Buffer.from("%PDF"),
};

type Asked = Omit<Parameters<typeof card>[0], "files">;
async function open(asked: Asked, access = true) {
	const files = filesStandIn(DISK, access);
	const opened = await card({ choices: ["Yes", "No"], ...asked, files });
	undo = files.install();
	return { files, ...opened };
}
const question = (text: string, access = true) => open({ input: { question: text, choices: ["Yes", "No"] } }, access);
const preview = (name: string) => page.screen.findByRole("button", { name: `Show ${name} large` });
const previews = () => page.screen.queryAllByRole("button", { name: /^Show .* large$/ });
const answers = async (sent: readonly { readonly to: string }[]) => {
	await page.user.click(await page.screen.findByRole("radio", { name: "Yes" }));
	await page.user.click(await page.screen.findByRole("button", { name: "Submit" }));
	await waitFor(() => assert.equal(sent.at(-1)?.to, "answer"));
};

it("shows a picture named either way, in a question and in its reason", async () => {
	const { files, sent } = await open({
		input: { question: "Which one? ![The plan](/tmp/x/a.png)", choices: ["Yes", "No"] },
		why: "See `/tmp/x/b.png` and `out/c.png`.",
	});
	for (const name of ["The plan", "b.png", "c.png"]) await preview(name);
	assert.ok(files.asked.includes("/work/out/c.png"), "in the folder the session works in");
	assert.ok(files.fetched.every((url) => url.startsWith("/download/")));
	await answers(sent);
});

it("shows a task's pictures, and opens them large with the others", async () => {
	const input = { number: 12, title: "Pick", context: "About `/tmp/x/a.png`.", steps: "1. See ![B](/tmp/x/b.png)" };
	await open({ type: Task.name, input, why: "Only you." });
	await preview("a.png");
	await page.user.click(await preview("B"));
	const viewer = await page.screen.findByRole("dialog", { name: "B" });
	assert.match(viewer.textContent ?? "", /2 of 2/);
	await page.user.click(await page.screen.findByRole("button", { name: "Next picture" }));
	await page.screen.findByRole("dialog", { name: "a.png" });
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(page.screen.queryByRole("dialog") === null));
	await preview("B");
});

it("loads nothing from the web, and keeps its pictures as links", async () => {
	const { files } = await question(
		"See ![A chart](https://example.com/chart.png) ![x](//example.com/x.png) <img src='https://example.com/y.png'> `/tmp/x/a.png`",
	);
	const link = await page.screen.findByRole("link", { name: "A chart" });
	assert.equal(link.getAttribute("href"), "https://example.com/chart.png");
	await preview("a.png");
	assert.deepEqual(files.fetched, ["/download/tmp/x/a.png"]);
	for (const image of document.querySelectorAll("img")) assert.match(image.src, /^blob:/);
});

it("leaves the path of a missing or refused file, and answering works", async () => {
	const { files, sent } = await question("See ![Gone](/tmp/x/gone.png) and `/tmp/x/secret.png`");
	await waitFor(() => assert.equal(page.screen.getAllByText("(not available)").length, 2));
	assert.equal(previews().length, 0);
	assert.deepEqual(files.fetched, []);
	assert.match(document.body.textContent ?? "", /Gone \/tmp\/x\/gone\.png/);
	await answers(sent);
});

it("asks for nothing without access to the machine", async () => {
	const refused = await question("See `/tmp/x/a.png`", false);
	await page.screen.findByText("(not available)");
	assert.deepEqual([...refused.files.asked, ...refused.files.fetched], []);
	await answers(refused.sent);
});

it("asks for nothing when the conversation can't be read", async () => {
	const unread = await open({
		input: { question: "See `/tmp/x/a.png`", choices: ["Yes", "No"] },
		reachable: false,
		address: `/-/~inbox/${request}?app=pi.coding.app`,
	});
	await page.screen.findByText("(not available)");
	assert.deepEqual([...unread.files.asked, ...unread.files.fetched], []);
	await answers(unread.sent);
});

it("links to files that are no pictures, whatever their names say", async () => {
	const { files } = await question(
		"See `/tmp/x/notes.pdf`, [the drawing](/tmp/x/drawing.svg), `/tmp/x/fake.png` and `/tmp/x/huge.png`",
	);
	for (const name of ["/tmp/x/notes.pdf", "the drawing", "/tmp/x/fake.png", "/tmp/x/huge.png"]) {
		const link = await page.screen.findByRole("link", { name });
		assert.match(link.getAttribute("href") ?? "", /~side\/pi\.files\.file\//);
	}
	await page.screen.findByText("(too large for a preview)");
	assert.deepEqual(files.fetched, ["/download/tmp/x/fake.png"], "a large file isn't even loaded");
	assert.equal(previews().length, 0);
});

it("asks the server about files only for a text that names one", async () => {
	const { files } = await question("Deploy `npm test` to [the shop](https://example.com)?");
	await page.screen.findByRole("link", { name: "the shop" });
	assert.deepEqual(files.asked, []);
	assert.ok(!page.log.calls.some(({ contract }) => contract.includes("files")));
});

it("shows only the first files of a very long list", async () => {
	const { files } = await question(Array.from({ length: 30 }, (_, at) => `\`/tmp/x/none${at}.png\``).join(" "));
	await waitFor(() => assert.equal(files.asked.length, 20));
	await new Promise((done) => setTimeout(done, 100));
	assert.equal(files.asked.length, 20);
});

it("keeps the previews while the item is read again", async () => {
	const { files, server } = await question("See `/tmp/x/a.png`");
	page.render(<Full />);
	await preview("a.png");
	const [loads, asks] = [files.fetched.length, files.asked.length];
	await page.user.click(await preview("a.png"));
	await page.screen.findByRole("dialog", { name: "a.png" });
	server.changed();
	await waitFor(() => assert.ok(files.asked.length > asks, "the server is asked again"));
	await page.screen.findByRole("dialog", { name: "a.png" });
	assert.equal(files.fetched.length, loads);
});

it("shows plain words in the Inbox list", () => {
	assert.equal(plainText("Which? ![The plan](/tmp/x/a.png)"), "Which? The plan");
	assert.equal(plainText("![](/tmp/x/a.png) or ![](</tmp/my shots/b.png>)"), "a.png or b.png");
	assert.equal(plainText('![A](/a.png "Title") `/tmp/x/b.png`'), "A b.png");
	assert.equal(plainText("Read `/tmp/x/notes.pdf`"), "Read /tmp/x/notes.pdf");
});
