// Which sessions a task can go to, their order, and what the search finds.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs, RolePlaceRow, Rung } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { finds, foundSessions, sessionsOf } from "../targets.ts";

const row = (id: string, name: string, folders: string[], touchedAt: number, role: Rung = "editor"): RolePlaceRow => ({
	workspace: ids.workspace(id),
	kind: ids.kind("pi.sessions.session"),
	name,
	role,
	path: ["Root", ...folders, name].map((each) => ({ workspace: ids.workspace(each), name: each })),
	activity: { madeAt: 0 as EpochMs, touchedAt: touchedAt as EpochMs, attention: "none" },
});
const ROWS = [
	row("a", "Ads", ["Shop"], 1),
	row("b", "Library", ["Well", "Growth"], 5),
	row("c", "Mail", ["Sales"], 9, "participant"),
	row("d", "Read only", ["Sales"], 20, "viewer"),
	row("e", " ", ["Sales"], 20),
	row("f", "Growth plan", [], 3),
	row("asking", "Asking", ["Shop"], 30),
];
const sessions = sessionsOf(ROWS, ids.session(ids.workspace("asking")));
const names = (query: string) => foundSessions(sessions, query).map(({ name }) => name);

it("lists those the person may write to, last active first, with the project's short name", () => {
	assert.deepEqual(
		sessions.map(({ name, project }) => [name, project]),
		[
			["Mail", "Sales"],
			["Library", "Growth"],
			["Growth plan", ""],
			["Ads", "Shop"],
		],
	);
});

it("finds by name before project", () => {
	assert.deepEqual(names("growth"), ["Growth plan", "Library"]);
	assert.deepEqual(names("SALES"), ["Mail"]);
	assert.deepEqual(names("nobody"), []);
	assert.equal(finds("an", "Ann"), true);
	assert.equal(finds("bob", "Ann"), false);
});
