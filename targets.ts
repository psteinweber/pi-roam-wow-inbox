// Who a task can be handed to, and in which order a search shows them. Pure.

import {
	NO_TIME,
	PI_WORKSPACE,
	participant,
	type RolePlaceRow,
	reaches,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { shortNames } from "./projects.ts";

/** What the page asks `RolePlaces` for: every live session the person has a role in, as cmd+K's search does. */
export const EVERY_SESSION = {
	under: PI_WORKSPACE,
	kind: SessionWorkspace.name,
	containers: false,
	makes: "",
	activity: true,
};

export type OtherSession = {
	readonly session: SessionId;
	readonly name: string;
	/** Its project's short name; `""` for one directly in Pi. */
	readonly project: string;
	/** Every folder above it, and its name. */
	readonly full: string;
	readonly touchedAt: number;
};

const SEPARATOR = " › ";
/** `rankLabel`'s score for a part of the text; less is only its letters in order. */
const PART = 50;
/** Found by its project: below every session found by its own name. */
const BY_PROJECT = 30;

/** The named sessions the person may write to, but for `asking`, most recently active first. */
export function sessionsOf(rows: readonly RolePlaceRow[], asking: SessionId): readonly OtherSession[] {
	const mine = rows.filter(
		(row) => row.workspace !== asking && row.name.trim() !== "" && reaches(row.role, participant),
	);
	// A path runs from Pi down to the session itself.
	const projectOf = (row: RolePlaceRow) =>
		row.path
			.slice(1, -1)
			.map(({ name }) => name)
			.join(SEPARATOR);
	const names = shortNames([...new Set(mine.map(projectOf))]);
	return mine
		.map((row) => {
			const project = projectOf(row);
			return {
				// Asked for the session kind only: a session's workspace is the session.
				session: row.workspace as string as SessionId,
				name: row.name.trim(),
				project: names.get(project) ?? project,
				full: `${project} ${row.name}`,
				touchedAt: row.activity?.touchedAt ?? NO_TIME,
			};
		})
		.sort((a, b) => b.touchedAt - a.touchedAt);
}

/** Those of `sessions` the search finds: by name first, then by project, each in their order. */
export function foundSessions(sessions: readonly OtherSession[], query: string): readonly OtherSession[] {
	if (query.trim() === "") return sessions;
	return sessions
		.map((each) => {
			const own = rankLabel(query, each.name);
			return { each, score: own >= PART ? own : rankLabel(query, each.full) >= PART ? BY_PROJECT : 0 };
		})
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score)
		.map(({ each }) => each);
}

/** Whether the search finds `name`. */
export const finds = (query: string, name: string): boolean => query.trim() === "" || rankLabel(query, name) >= PART;
