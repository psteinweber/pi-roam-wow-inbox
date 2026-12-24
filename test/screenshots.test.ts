// The README's pictures: the plugin in a real browser on a throwaway server, with invented projects and items.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN. They land in PI_ROAM_SHOTS, else /tmp/pi-roam-shots/.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	ids,
	openPage,
	owner,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";
import { say, send, type World } from "./world.ts";

const ask = (question: string, why: string, choices?: readonly string[]) =>
	`tools.pi__things__workspace__ask(${JSON.stringify({ question, why, ...(choices && { choices }) })})`;

/** Oldest first: the Inbox shows the last one at the top. */
const DEMO: readonly (readonly [project: string, session: string, code: string])[] = [
	[
		"Garden Club",
		"Newsletter",
		ask(
			"Which photo should open the spring newsletter?",
			"Both are cropped and ready. The **tulips** match the title better.",
			["The tulips", "The greenhouse"],
		),
	],
	[
		"Bakery Website",
		"Opening hours",
		ask("Should the shop page show holiday opening hours?", "Three customers asked last week.", [
			"Yes, on every page",
			"Only on the contact page",
			"No",
		]),
	],
	[
		"Bakery Website",
		"Launch",
		send({
			title: "Order the new oven sign",
			context:
				"The shop page now shows the new logo, but the sign above the oven still has the old one. The print file is ready.",
			steps: "1. Open the print shop's page: https://example.com/signs\n2. Choose **Enamel, 60 × 20 cm**\n3. Paste this as the text:\n\n```\nFresh from the oven since 1987\n```\n\n4. Order one and press **Done** here.",
			why: "The payment needs your card.",
		}),
	],
	[
		"Garden Club",
		"Spring fair",
		send({
			title: "Call the town hall about the fair permit",
			context: "The form is sent. They only confirm the date by phone.",
			steps: "1. Call the events office\n2. Ask for the permit for **May 8**\n3. Write the reference number below.",
			why: "They only talk to the club's chair.",
		}),
	],
	[
		"Bakery Website",
		"Checkout",
		ask(
			"Orders fail since this morning. Go back to the last version?",
			"Urgent: Customers can't pay. Going back takes a minute and loses no orders.",
			["Yes, go back", "No, wait for the fix"],
		),
	],
];

const LIST = "[data-coding-inbox] :is(h1, h2, h3, svg, button, [role=tab]), [data-coding-inbox-item]";
/** Without the radios' own inputs, which are invisible and lie elsewhere. */
const DETAIL = "[data-coding-inbox-detail] :not(input, textarea)";
const MENU = "[data-coding-inbox-detail] :is([data-wow-inbox-label], [data-composer-field]), [role=menu]";
/** Around what a picture shows; the line beside an opened item is just outside it. */
const MARGIN = 12;

it("takes the README's pictures", { skip: BROWSER_SKIP, timeout: 120_000 }, async () => {
	const copy = await pluginCopy();
	// Pi Roam takes the first question form by folder name: an installed plugin's starts with `dir-`, before `things`.
	const plugin = join(dirname(copy.dir), "dir-wow-inbox");
	await rename(copy.dir, plugin);
	const folder = ids.folder(await mkdtemp(join(tmpdir(), "wow-inbox-shots-")));
	await mkdir(SHOTS, { recursive: true });
	const size = { width: 1180, height: 1000, phone: false };
	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: size }, context);
	try {
		const { browser, server } = page;
		// Mid-morning in the browser, whenever this runs: "Later today" is offered only while the day is long enough.
		const behind = Math.min(new Date().getUTCHours() - 10, 12);
		await browser.call("Emulation.setTimezoneOverride", {
			timezoneId: `Etc/GMT${behind < 0 ? "" : "+"}${behind}`,
		});
		const by = { kind: "person", person: page.as.person } as const;
		/** `browser.wait` only ends with the whole case: this one gives up after 20 seconds, with a picture. */
		const wait = async (expression: string) => {
			const end = Date.now() + 20_000;
			while (!(await browser.evaluate<boolean>(`Boolean(${expression})`))) {
				if (Date.now() > end) {
					const failure = join(SHOTS, "failure.png");
					await browser.screenshot(failure);
					throw new Error(`Not on the page after 20 seconds (see ${failure}): ${expression}`);
				}
				await new Promise((done) => setTimeout(done, 100));
			}
		};
		const rows = (count: number) => wait(`document.querySelectorAll("[data-coding-inbox-item]").length >= ${count}`);
		/** A picture of what `parts` match, with a margin: no half rows, and not the test account's name in the corner. */
		const shot = async (name: string, parts: string) => {
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: size.height - 200 });
			await browser.evaluate("void (document.querySelector('[role=menu]') ?? document.activeElement?.blur())");
			await browser.evaluate("document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 700)))");
			const clip = await browser.evaluate<object>(`(() => {
				const boxes = [...document.querySelectorAll(${JSON.stringify(parts)})]
					.filter((part) => part.checkVisibility())
					.map((part) => part.getBoundingClientRect())
					.filter((box) => box.width > 1 && box.height > 1);
				const [x, y] = [Math.min(...boxes.map((b) => b.left)) - ${MARGIN}, Math.min(...boxes.map((b) => b.top)) - ${MARGIN}];
				const [right, bottom] = [Math.max(...boxes.map((b) => b.right)) + ${MARGIN}, Math.max(...boxes.map((b) => b.bottom)) + ${MARGIN}];
				return { x, y, width: Math.min(right, innerWidth) - x, height: Math.min(bottom, innerHeight) - y, scale: 2 };
			})()`);
			const { data } = (await browser.call("Page.captureScreenshot", { format: "png", clip })) as { data: string };
			await writeFile(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
		};
		/** The icons beside two lines in `where` stand at their middle. */
		const centred = async (where: string) => {
			const off = await browser.evaluate<number[]>(`[...document.querySelectorAll(${JSON.stringify(where)})]
				.filter((each) => each.checkVisibility())
				.map((each) => ["icon", "title"].map((part) => each.querySelector("[data-coding-inbox-" + part + "]"))
					.concat(each.querySelector("[data-coding-inbox-subtitle], [data-coding-inbox-workspace]"))
					.map((part) => part.getBoundingClientRect()))
				.map(([icon, first, second]) => Math.abs(icon.top + icon.bottom - first.top - second.bottom) / 2)`);
			assert.ok(off.length > 0 && off.every((each) => each <= 1.5), `icons off by ${off} px`);
		};
		// A tab's text goes on with its count and a menu line's with its time. "Snooze" is not the tab "Snoozed".
		const button = (words: string) =>
			`[...document.querySelectorAll("button, [role=tab], [role=menuitem]")].find((b) => b.checkVisibility() && (b.textContent.trim() + " ").startsWith(${JSON.stringify(`${words} `)}))`;
		const press = async (words: string) => {
			await wait(`${button(words)} !== undefined`);
			const at = await browser.evaluate<{ x: number; y: number }>(
				`(() => { const b = ${button(words)}; b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
			);
			for (const type of ["mousePressed", "mouseReleased"])
				await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
		};
		const open = async (words: string) => {
			const row = `[...document.querySelectorAll("[data-coding-inbox-row]")].find((r) => r.textContent.includes(${JSON.stringify(words)}))`;
			await wait(`${row} !== undefined`);
			await browser.evaluate(`${row}.click()`);
			await wait(`document.querySelector("[data-coding-inbox-detail] [role=textbox]") !== null`);
		};

		await page.open("/-/~inbox?app=pi.coding.app");
		const projects = new Map<string, WorkspaceId>();
		for (const [index, [project, name, code]] of DEMO.entries()) {
			let place = projects.get(project);
			if (place === undefined) {
				place = await server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					const workspace = await things.pi({}, ctx);
					return (await makeWorkspace(things, Project, { workspace, name: project, input: { folder }, by }, ctx))
						.workspace;
				}, context);
				projects.set(project, place);
			}
			const workspace = place;
			const script = [callAnswer("codemode", { code: `return await ${code}` }), "I put it in your Inbox."];
			const provider = await testModelProvider(server, { workspace, by: page.as, script }, context);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const made = await server.host.root(
				async (ctx) =>
					makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ workspace, name, input: { model }, by },
						ctx,
					),
				context,
			);
			await say({ t: server } as World, page.as, sessionOf(made.workspace), "Go ahead.");
			await rows(index + 1);
		}
		await centred("[data-coding-inbox-item]");
		await shot("inbox", LIST);

		await open("Order the new oven sign");
		await centred("[data-coding-inbox-detail]");
		await shot("task", DETAIL);
		await press("Snooze");
		await wait(`document.querySelector("[role=menuitem]") !== null`);
		await shot("snooze", MENU);
		await press("Tomorrow");
		await wait(`${button("Bring back now")} !== undefined`);

		await page.open("/-/~inbox?app=pi.coding.app");
		await rows(DEMO.length);
		await open("Which photo should open");
		await press("Snooze");
		await wait(`document.querySelector("[role=menuitem]") !== null`);
		await press("Next week");
		await wait(`${button("Bring back now")} !== undefined`);

		await page.open("/-/~inbox?app=pi.coding.app");
		await press("Snoozed");
		await wait(`${button("Bring back now")} !== undefined`);
		await shot("snoozed", LIST);

		await press("Waiting for me");
		await open("Should the shop page");
		await browser.evaluate(
			`[...document.querySelectorAll("[data-coding-inbox-detail] label")].find((l) => l.textContent.includes("Yes, on every page")).click()`,
		);
		await browser.type(
			"[data-coding-inbox-detail] [role=textbox]",
			"Yes, but leave out the bank holidays in May. We are open then.",
		);
		await shot("question", DETAIL);
	} finally {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
		await copy.remove();
	}
});
