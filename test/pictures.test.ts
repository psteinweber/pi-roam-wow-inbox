// Pictures in items in a real browser, on a throwaway server with Pi Roam's own Files: who sees them, the viewer, a phone.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN. Its pictures land in PI_ROAM_SHOTS.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	SIGN_IN_STORAGE,
	sessionOf,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	Browser,
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	type PagePerson,
	PHONE,
	person,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";
import { inbox, say, send, type World } from "./world.ts";

const docs = (name: string) => fileURLToPath(new URL(`../docs/${name}.png`, import.meta.url));

const INBOX = "/-/~inbox?app=pi.coding.app";
const PREVIEWS = "[data-coding-inbox-detail] [data-wow-inbox-picture]";
const VIEWER = "[data-wow-inbox-viewer]";
const CURRENT = `${VIEWER} [data-current] img[width]`;

it(
	"shows an item's pictures to who may open them, and to nobody else",
	{ skip: BROWSER_SKIP, timeout: 240_000 },
	async () => {
		const copy = await pluginCopy();
		const plugin = join(dirname(copy.dir), "dir-wow-inbox");
		await rename(copy.dir, plugin);
		const work = ids.folder(await mkdtemp(join(tmpdir(), "wow-pictures-work-")));
		const outside = await mkdtemp(join(tmpdir(), "wow-pictures-outside-"));
		await mkdir(SHOTS, { recursive: true });
		await cp(docs("inbox"), join(outside, "wide.png"));
		await cp(docs("task"), join(outside, "tall.png"));
		await cp(docs("snooze"), join(outside, "small.png"));
		await cp(docs("question"), join(work, "inside.png"));
		await writeFile(join(outside, "notes.txt"), "Notes");
		await writeFile(join(outside, "bad.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
		// A web address must never be asked by itself.
		let webAsked = 0;
		const web = createServer((_request, response) => {
			webAsked++;
			response.end();
		});
		await new Promise<void>((done) => web.listen(0, "127.0.0.1", done));
		const webPicture = `http://127.0.0.1:${(web.address() as AddressInfo).port}/chart.png`;

		const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
		const browsers: Browser[] = [];
		try {
			const { server } = page;
			const w = { t: server } as World;
			const by = { kind: "person", person: page.as.person } as const;
			const machine = await server.host.root(async (ctx) => {
				const pi = await (await ctx.get(Things, {})).pi({}, ctx);
				const listed = await ctx.get(ThingsList, { workspace: pi, kind: ThisDevice.name, from: "" });
				const { rows } = await until(listed.list, (list) => list.rows.length > 0, within("this device", ctx));
				// A machine's id is its thing's.
				return rows[0]?.thing as unknown as MachineId;
			}, context);
			const project = await server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const { workspace } = await makeWorkspace(
					things,
					Project,
					{ workspace: await things.pi({}, ctx), name: "Garden Club", input: { folder: work }, by },
					ctx,
				);
				return workspace;
			}, context);
			// In the project, but without Use on the machine.
			const ann = await person(server, { name: "Ann", in: [project], role: "participant" }, context);
			const make = async (name: string, code: string) => {
				const script = [callAnswer("codemode", { code: `return await ${code}` }), "It is in your Inbox."];
				const provider = await testModelProvider(server, { workspace: project, by: page.as, script }, context);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const session = await server.host.root(
					async (ctx) =>
						makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{
								workspace: project,
								name,
								input: { model, location: { kind: "folder", location: { machine, folder: work } } },
								by,
							},
							ctx,
						),
					context,
				);
				await say(w, page.as, sessionOf(session.workspace), "Go ahead.");
				return session.workspace;
			};
			const question = {
				question: "Which picture should open the help page?",
				why: `**Pictures:**\n\n- \`${outside}/wide.png\`: the Inbox.\n- \`${outside}/tall.png\` and \`${work}/inside.png\`: an open task and a question.\n\nAlso ![A chart](${webPicture}), \`${outside}/gone.png\` and \`${outside}/notes.txt\`.`,
				choices: ["The Inbox", "The open task"],
				to: [page.as.person, ann.person],
			};
			const place = await make("Help page", `tools.pi__things__workspace__ask(${JSON.stringify(question)})`);
			const taskPlace = await make(
				"Print",
				send({
					title: "Approve the print",
					context: "The printer waits for a yes.",
					steps: `1. Compare the two:\n\n![The Inbox](${outside}/wide.png) ![A task](${outside}/tall.png) ![The menu](${outside}/small.png)\n\n2. Press **Done**.`,
					why: "Only you can approve it.",
				}),
			);

			const wait = async (browser: Browser, expression: string) => {
				const end = Date.now() + 25_000;
				while (!(await browser.evaluate<boolean>(`Boolean(${expression})`))) {
					if (Date.now() > end) {
						await browser.screenshot(join(SHOTS, "failure.png"));
						throw new Error(`not on the page: ${expression}\n${browser.console.join("\n")}`);
					}
					await new Promise((done) => setTimeout(done, 100));
				}
			};
			const row = (words: string) =>
				`[...document.querySelectorAll("[data-coding-inbox-row]")].find((r) => r.textContent.includes(${JSON.stringify(words)}))`;
			const openItem = async (browser: Browser, words: string) => {
				await wait(browser, row(words));
				await browser.evaluate(`${row(words)}.click()`);
				await wait(
					browser,
					`document.querySelector("[data-coding-inbox-detail] h2")?.textContent.includes(${JSON.stringify(words)})`,
				);
			};
			const count = (browser: Browser, selector: string) =>
				browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
			const shot = async (browser: Browser, name: string) => {
				await new Promise((done) => setTimeout(done, 600));
				await browser.screenshot(join(SHOTS, `${name}.png`));
			};
			const key = async (browser: Browser, name: string, code: number) => {
				for (const type of ["keyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: name,
						code: name,
						windowsVirtualKeyCode: code,
					});
			};
			const signedIn = async (who: PagePerson, viewport: typeof PHONE) => {
				const { token } = await server.host.root(
					async (ctx) =>
						(await ctx.get(SignIns, {})).issue(
							{
								person: who.person,
								name: who.name,
								provider: "test",
								subject: who.person,
								label: "test",
								kind: "browser",
							},
							ctx,
						),
					context,
				);
				const browser = await Browser.start();
				browsers.push(browser);
				await browser.size(viewport);
				await browser.open(`${page.origin}/_pi-roam/signed-in`);
				await browser.evaluate(
					`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`,
				);
				return browser;
			};

			// The owner: a question in the opened item.
			const { browser } = page;
			await page.open(INBOX);
			await openItem(browser, "Which picture");
			await wait(browser, `document.querySelectorAll(${JSON.stringify(PREVIEWS)}).length === 3`);
			const heights = await browser.evaluate<number[]>(
				`[...document.querySelectorAll(${JSON.stringify(`${PREVIEWS} img`)})].map((i) => i.getBoundingClientRect().height)`,
			);
			assert.ok(
				heights.every((height) => height > 40 && height <= 161),
				`heights ${heights}`,
			);
			await wait(
				browser,
				`document.querySelector("[data-coding-inbox-detail]").textContent.includes("gone.png (not available)")`,
			);
			assert.equal(await count(browser, `[data-coding-inbox-detail] a[href="${webPicture}"]`), 1);
			assert.equal(await count(browser, '[data-coding-inbox-detail] a[href*="notes.txt"]'), 1);
			await shot(browser, "question");
			assert.ok(
				!(
					await browser.evaluate<string>("document.querySelector('[data-coding-inbox-list]')?.innerText ?? ''")
				).includes("!["),
			);

			// Large: fits, real size, next, previous, Escape.
			await browser.click(PREVIEWS);
			await wait(browser, `document.querySelector(${JSON.stringify(CURRENT)})?.getBoundingClientRect().width > 450`);
			await shot(browser, "viewer");
			const width = () =>
				browser.evaluate<number>(
					`document.querySelector(${JSON.stringify(CURRENT)}).getBoundingClientRect().width`,
				);
			assert.ok((await width()) <= DESKTOP.width);
			const real = await browser.evaluate<number>(
				`Number(document.querySelector(${JSON.stringify(CURRENT)}).getAttribute("width"))`,
			);
			const level = () =>
				browser.evaluate<string>(
					`document.querySelector(${JSON.stringify(`${VIEWER} [role=status]`)}).textContent`,
				);
			for (let presses = 0; presses < 8 && (await level()) !== "100%"; presses++) {
				await key(browser, "+", 187);
				await new Promise((done) => setTimeout(done, 500));
			}
			assert.equal(await level(), "100%");
			assert.ok(Math.abs((await width()) - real) < 2, `real size: ${await width()}`);
			await key(browser, "0", 48);
			await new Promise((done) => setTimeout(done, 500));
			await browser.click(`${VIEWER} [data-direction=next]`);
			await wait(browser, `document.querySelector(${JSON.stringify(VIEWER)}).textContent.includes("2 of 3")`);
			await key(browser, "ArrowLeft", 37);
			await wait(browser, `document.querySelector(${JSON.stringify(VIEWER)}).textContent.includes("1 of 3")`);
			await key(browser, "Escape", 27);
			await wait(browser, `document.querySelector(${JSON.stringify(VIEWER)}) === null`);
			assert.equal(await count(browser, "[data-coding-inbox-detail]"), 1, "only the viewer closed");

			// A file that is no picture opens in the session's File pane, as the chat's paths do.
			// Its words wrap, so the middle of its box may be beside them.
			await browser.evaluate(
				`document.querySelector(${JSON.stringify('[data-coding-inbox-detail] a[href*="notes.txt"]')}).click()`,
			);
			await wait(
				browser,
				`document.querySelector('[data-files-pane-file$="notes.txt"]')?.textContent.includes("Notes")`,
			);
			await shot(browser, "file");

			// The card in the chat.
			await page.open(`/at/w/${place}?app=pi.coding.app`);
			await wait(
				browser,
				`document.querySelectorAll("[data-transcript-entry] [data-wow-inbox-picture]").length === 3`,
			);
			await shot(browser, "card");
			// Its words wrap, so the middle of its box may be beside them.
			await browser.evaluate(
				`document.querySelector(${JSON.stringify('[data-transcript-entry] a[href*="notes.txt"]')}).click()`,
			);
			await wait(
				browser,
				`document.querySelector('[data-files-pane-file$="notes.txt"]')?.textContent.includes("Notes")`,
			);

			// A second person in the session, without Use on the machine: the session's folder only, which is Pi Roam's rule.
			const hers = await signedIn(ann, DESKTOP);
			await hers.open(`${page.origin}/at/w/${place}?app=pi.coding.app`);
			await wait(
				hers,
				`document.querySelector("[data-transcript-entry]")?.closest("body").textContent.includes("wide.png (not available)")`,
			);
			await wait(hers, `document.querySelector("[data-transcript-entry] [data-wow-inbox-picture]") !== null`);
			const shownToAnn = await hers.evaluate<string[]>(
				`[...document.querySelectorAll("[data-transcript-entry] [data-wow-inbox-picture]")].map((each) => each.title)`,
			);
			assert.deepEqual(shownToAnn, ["inside.png"]);
			await shot(hers, "second-person");
			assert.deepEqual(
				(await inbox(w, ann)).map(({ canAnswer }) => canAnswer),
				[true, true],
				"she can answer it all the same",
			);

			// The owner's phone: a task, the viewer, and a swipe in it.
			const phone = await signedIn(page.as, PHONE);
			await phone.open(`${page.origin}${INBOX}`);
			await openItem(phone, "Approve the print");
			await wait(phone, `document.querySelectorAll(${JSON.stringify(PREVIEWS)}).length === 3`);
			assert.ok(await phone.evaluate<boolean>("document.documentElement.scrollWidth <= innerWidth"));
			await phone.evaluate(
				`document.querySelector(${JSON.stringify(PREVIEWS)}).scrollIntoView({ block: "center" })`,
			);
			const boxes = await phone.evaluate<{ top: number; bottom: number }[]>(
				`[...document.querySelectorAll(${JSON.stringify(PREVIEWS)})].map((each) => each.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom }))`,
			);
			const [first, , third] = boxes;
			assert.ok(first && third && third.top - first.bottom >= 4, `no gap between lines: ${JSON.stringify(boxes)}`);
			await shot(phone, "phone");
			await phone.click(PREVIEWS);
			await wait(phone, `document.querySelector(${JSON.stringify(VIEWER)})?.textContent.includes("1 of 3")`);
			await shot(phone, "phone-viewer");
			await phone.swipe(320, 420, 60, 420);
			await wait(phone, `document.querySelector(${JSON.stringify(VIEWER)})?.textContent.includes("2 of 3")`);
			await phone.click(`${VIEWER} [aria-label="Close"]`);
			await wait(phone, `document.querySelector(${JSON.stringify(VIEWER)}) === null`);
			assert.equal(await count(phone, PREVIEWS), 3, "only the viewer closed");

			// The file is gone: the path stays, and answering works.
			await rm(join(outside, "tall.png"));
			await phone.open(`${page.origin}${INBOX}`);
			await openItem(phone, "Approve the print");
			await wait(
				phone,
				`document.querySelector("[data-coding-inbox-detail]").textContent.includes("tall.png (not available)")`,
			);
			await wait(phone, `document.querySelectorAll(${JSON.stringify(PREVIEWS)}).length === 2`);
			await phone.evaluate(
				`[...document.querySelectorAll("[data-coding-inbox-detail] button")].find((b) => b.textContent === "Done").click()`,
			);
			const end = Date.now() + 20_000;
			while ((await inbox(w, page.as)).some(({ workspace }) => workspace === taskPlace)) {
				assert.ok(Date.now() < end, "the task is still open");
				await new Promise((done) => setTimeout(done, 200));
			}
			assert.equal(webAsked, 0, "nothing was loaded from the web");
		} finally {
			for (const each of browsers) await each.close();
			await page.close(context);
			web.close();
			for (const folder of [work, outside]) await rm(folder, { recursive: true, force: true });
			await copy.remove();
		}
	},
);
