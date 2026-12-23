// The project filter over a list marked up as the coding app marks it, against a stand-in Inbox.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	invalid,
	Question,
	type RequestId,
	RequestInbox,
	type RequestView,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type Snooze, Snoozes } from "../own.ts";
import { projectOf, shortNames } from "../projects.ts";
import wowInboxWeb from "../web.tsx";

let page: PageStandIns;
afterEach(() => page?.close(context));

function item(request: string, place: string, asker: string, why = ""): RequestView {
	const now = epochNow();
	return {
		// A test's own id: only the stand-in reads it.
		request: request as RequestId,
		type: Question.name,
		workspace: ids.workspace("s1"),
		place,
		asker,
		why,
		input: { question: request },
		description: request,
		rule: { kind: "first" },
		atLeast: "participant",
		raisedAt: now,
		expiresAt: epochPlus(now, 3_600_000),
		eligible: 1,
		answered: 0,
		canAnswer: true,
		canWithdraw: false,
		outcome: null,
		available: true,
		youAnswered: false,
	};
}

const ITEMS = [
	item("a", "Root › Growth › Ads", "Ads's agent"),
	item("b", "Root › Pi Roam › Plugins", "Plugins's agent", "Urgent: Stopped."),
	item("c", "Root › Growth › Library", "Library's agent"),
];

/** The Inbox's list, `first` rows of it loaded, as Pi Roam draws it. */
function List({
	rows,
	first = rows.length,
	heading = true,
	named = "data-coding-inbox-item",
}: {
	readonly rows: readonly string[];
	readonly first?: number;
	/** Whether Pi Roam's heading above the list is as the plugin knows it. */
	readonly heading?: boolean;
	/** The attribute that names a row's request. */
	readonly named?: string;
}) {
	const [loaded, setLoaded] = useState(first);
	return (
		<section data-coding-inbox="">
			{heading ? (
				<h3>
					<span>Waiting for me</span>
				</h3>
			) : (
				<b>Waiting for me</b>
			)}
			<div data-coding-inbox-list="">
				<ul>
					{rows.slice(0, loaded).map((row) => (
						<li data-row="" key={row} {...{ [named]: row }}>
							{row}
						</li>
					))}
				</ul>
				{loaded < rows.length && (
					<ul>
						<li>
							<button onClick={() => setLoaded(loaded + 1)} type="button">
								More
							</button>
						</li>
					</ul>
				)}
			</div>
		</section>
	);
}

async function open(items: readonly RequestView[], failing = false, snoozes: Snooze[] = []) {
	const now = { items };
	const revision = standInValue<string>("1:1");
	page = await pageStandIns(
		{
			serve: [
				{
					serve: (host) =>
						host.serve(
							RequestInbox,
							(_params, _principal, _admitted, self) => ({
								revision: revision.watch(self),
								count: async () => now.items.length,
								page: async () => ({ rows: [] }),
								// One item a page, so that every case reads all pages.
								actionablePage: async ({ after }) => {
									if (failing) throw invalid("args", "refused");
									const at = after === undefined ? 0 : now.items.findIndex((row) => row.request === after) + 1;
									const row = now.items[at];
									if (row === undefined) return { rows: [] };
									return { rows: [row], ...(at + 1 < now.items.length ? { next: row.request } : {}) };
								},
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			preferences: [[Snoozes, snoozes]],
			facets: [{ name: "dir-wow-inbox-test", facet: wowInboxWeb }],
			allowWarnings: "two plugins register a form for questions, which is how this plugin works",
		},
		context,
	);
	return {
		change: (next: readonly RequestView[]) => {
			now.items = next;
			revision.set("1:2");
		},
	};
}

const shown = () =>
	[...document.querySelectorAll("[data-coding-inbox-item]:not([data-wow-inbox-hidden])")].map(
		(row) => row.textContent,
	);
const press = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));

it("shows one project's items, and says when something urgent waits elsewhere", async () => {
	await open(ITEMS);
	page.render(<List rows={["a", "b", "c"]} />);
	await press("Growth 2");
	await waitFor(() => assert.deepEqual(shown(), ["a", "c"]));
	await page.screen.findByText("1 urgent item is hidden by the filter");
	await press("All projects 3");
	await waitFor(() => assert.deepEqual(shown(), ["a", "b", "c"]));
});

it("loads more until the project's items are there", async () => {
	await open(ITEMS);
	page.render(<List first={1} rows={["b", "a", "c"]} />);
	await press("Growth 2");
	await waitFor(() => assert.deepEqual(shown(), ["a", "c"]));
});

it("shows everything again once the chosen project has nothing left, and new items at once", async () => {
	const inbox = await open([...ITEMS, item("d", "Root › Sales › Mail", "Mail's agent")]);
	page.render(<List rows={["a", "b", "c", "d"]} />);
	await press("Sales 1");
	await waitFor(() => assert.deepEqual(shown(), ["d"]));
	inbox.change(ITEMS);
	await page.screen.findByRole("button", { name: "All projects 3" });
	await waitFor(() => assert.deepEqual(shown(), ["a", "b", "c", "d"]));
});

it("stays away with one project, in History, and when the Inbox can't be read", async () => {
	const none = async () => {
		await new Promise((done) => setTimeout(done, 200));
		assert.ok(page.screen.queryByRole("group", { name: "Filter by project" }) === null, "no filter");
	};
	await open([ITEMS[0]!, ITEMS[2]!]);
	page.render(<List rows={["a", "c"]} />);
	await none();
	await page.close(context);
	await open(ITEMS);
	page.render(<List rows={["closed-1", "closed-2"]} />);
	await none();
	assert.deepEqual(shown(), ["closed-1", "closed-2"]);
	await page.close(context);
	await open(ITEMS, true);
	page.render(<List rows={["a", "b", "c"]} />);
	await none();
	assert.deepEqual(shown(), ["a", "b", "c"]);
});

const asleep = (...requests: string[]): Snooze[] =>
	requests.map((request) => ({ request: request as RequestId, until: epochPlus(epochNow(), 3_600_000) }));
const tab = (name: RegExp) => page.screen.findByRole("tab", { name });

it("counts and filters what the tab shows", async () => {
	await open(ITEMS, false, asleep("b", "c"));
	page.render(<List rows={["a", "b", "c"]} />);
	await tab(/^Waiting for me 1$/);
	await waitFor(() => assert.deepEqual(shown(), ["a"]));
	assert.ok(page.screen.queryByRole("group", { name: "Filter by project" }) === null, "one project waits");
	assert.ok(page.screen.queryByText(/urgent item/) === null, "a snoozed urgent item doesn't call");
	await page.user.click(await tab(/^Snoozed 2$/));
	await waitFor(() => assert.deepEqual(shown(), ["b", "c"]));
	await page.screen.findByRole("button", { name: "All projects 2" });
	await press("Growth 1");
	await waitFor(() => assert.deepEqual(shown(), ["c"]));
	await page.screen.findByText("1 urgent item is hidden by the filter");
});

it("loads the snoozed items that aren't there yet, and says when nothing else waits", async () => {
	await open(ITEMS, false, asleep("c"));
	page.render(<List first={1} rows={["a", "b", "c"]} />);
	await page.user.click(await tab(/^Snoozed 1$/));
	await waitFor(() => assert.deepEqual(shown(), ["c"]));
	await page.close(context);
	await open(ITEMS, false, asleep("a", "b", "c"));
	page.render(<List rows={["a", "b", "c"]} />);
	await page.screen.findByText(/^Nothing is waiting for you/);
	assert.deepEqual(shown(), []);
});

it("shows every snoozed item in the normal list when Pi Roam's heading or rows change", async () => {
	const settle = () => new Promise((done) => setTimeout(done, 300));
	const visible = () =>
		[...document.querySelectorAll("[data-row]:not([data-wow-inbox-hidden])")].map((row) => row.textContent);
	await open(ITEMS, false, asleep("b"));
	page.render(<List heading={false} rows={["a", "b", "c"]} />);
	await settle();
	assert.ok(page.screen.queryByRole("tab") === null, "no tabs without the heading");
	assert.deepEqual(visible(), ["a", "b", "c"]);
	await page.close(context);
	await open(ITEMS, false, asleep("b"));
	page.render(<List named="data-renamed-item" rows={["a", "b", "c"]} />);
	await tab(/^Snoozed 1$/);
	await settle();
	assert.deepEqual(visible(), ["a", "b", "c"]);
});

it("filters by type and project together, each row counting what a press would show", async () => {
	const typed = (row: RequestView, type: string): RequestView => ({ ...row, type });
	const [a, b, c] = ITEMS as [RequestView, RequestView, RequestView];
	const inbox = await open([
		typed(a, "wow.inbox.task"),
		b,
		c,
		typed(item("d", "Root › Growth › X", "X's agent"), "acme.x"),
	]);
	page.render(<List first={1} rows={["b", "a", "c", "d"]} />);
	await press("Tasks 1");
	await waitFor(() => assert.deepEqual(shown(), ["a"]));
	await page.screen.findByRole("button", { name: "Growth 1" });
	await page.screen.findByRole("button", { name: "Pi Roam 0" });
	await page.screen.findByText("1 urgent item is hidden by the filter");
	await press("All types 4");
	await press("Growth 3");
	await press("Questions 1");
	await waitFor(() => assert.deepEqual(shown(), ["c"]));
	await page.screen.findByRole("button", { name: "Other 1" });
	// The last question is answered: its button goes, and the project's choice stays.
	inbox.change([
		typed(a, "wow.inbox.task"),
		typed(item("d", "Root › Growth › X", "X's agent"), "acme.x"),
		typed(b, "pi.mcp.sign-in"),
	]);
	await page.screen.findByRole("button", { name: "Sign-ins 0" });
	assert.ok(page.screen.queryByRole("button", { name: /^Questions/ }) === null, "no questions left");
	await waitFor(() => assert.deepEqual(shown(), ["a", "c", "d"]));
});

it("offers types alone when everything is in one project", async () => {
	await open([ITEMS[0]!, { ...ITEMS[2]!, type: "pi.things.elevation" }]);
	page.render(<List rows={["a", "c"]} />);
	await press("Admin access 1");
	await waitFor(() => assert.deepEqual(shown(), ["c"]));
	assert.ok(page.screen.queryByRole("group", { name: "Filter by project" }) === null, "one project");
});

it("reads the project from an item's place", () => {
	const project = (place: string, asker: string) => projectOf({ place, asker });
	assert.equal(project("Root › Growth › Ads", "Ads's agent"), "Growth");
	assert.equal(project("Root › Growth › Shop › Ads", "Ads's agent"), "Growth › Shop");
	assert.equal(project("Root › Growth", "Ads's agent"), "Growth");
	assert.equal(project("Root › Growth › Ads", "Agent"), "Growth › Ads");
	assert.equal(project("Root › Ads", "Ads's agent"), "");
	assert.equal(project("Root", "Ads's agent"), "");
	assert.equal(project("Workspace", "Agent"), "");
});

it("names a project by its last folder, with the one above only where two are alike", () => {
	const names = shortNames(["Acme › Growth", "Pi Roam", "Shop › Ads", "Creative › Ads", ""]);
	assert.deepEqual([...names.values()], ["Growth", "Pi Roam", "Shop › Ads", "Creative › Ads", ""]);
	assert.deepEqual([...shortNames(["Ads", "Creative › Ads"]).values()], ["Ads", "Creative › Ads"]);
});
