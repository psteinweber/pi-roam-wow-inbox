// What the plugin's parts share: the task request, its numbers, the agents' tool switch and each person's snoozes.
// Data only: every facet imports it.

import {
	arr,
	EpochMs,
	int,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	type RequestId,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { wowInboxPlugin } from "./plugin.ts";

/** The longest note one person gives another. */
export const NOTE_MAX = 4_000;

export const DAY_MS = 86_400_000;

/** How long a task can wait for a person: Pi Roam's longest. */
export const TASK_DAYS = 90;

/** The conversation that asked for a task. */
export const Origin = obj({ session: SessionId, conversation: ConversationKey });
export type Origin = Static<typeof Origin>;

const Input = obj({
	number: int({ min: 1 }),
	title: str({ min: 1, max: 200 }),
	/** What it is about, for someone who hasn't followed the session. */
	context: str({ min: 1, max: 2_000 }),
	/** Markdown. */
	steps: str({ min: 1, max: 8_000 }),
	/** A calendar day (`2026-12-31`), the same in every time zone. */
	due: opt(str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" })),
	/** Only on a copy one person gave to another: who gave it, their words, and the conversation that asked. */
	given: opt(obj({ by: str(), note: str({ max: NOTE_MAX }), origin: Origin })),
});

/**
 * `back`: the agent should do it. `given`: it went to another person (`to`), with `note`. `handed`: it went to another
 * session's agent (`session`).
 */
const Answer = obj({
	did: oneOf("done", "back", "given", "handed"),
	to: opt(obj({ person: PersonId, name: str() })),
	note: opt(str({ max: NOTE_MAX })),
	session: opt(obj({ session: SessionId, name: str() })),
});

/**
 * Something only a person can do. Only agents (and the server for them) raise one: `given` says where the result goes,
 * which nobody else may choose. A decline is "I won't do this", also from the Inbox list's own menu.
 */
export const Task = wowInboxPlugin.request("task", {
	// 2: `handed`.
	version: 2,
	input: Input,
	answer: Answer,
	// Version 1 only lacked `handed`: what it stored reads as it is.
	migrate: { input: (old) => old as TaskInput, answer: (old) => old as TaskAnswer },
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	lasts: TASK_DAYS * DAY_MS,
	title: messages.message("task"),
	describe: ({ number, title }) => `#${number} ${title}`,
});
export type TaskInput = Static<typeof Input>;
export type TaskAnswer = Static<typeof Answer>;

/** The next task number, for sessions' workers only. */
export const TaskNumbers = wowInboxPlugin.remote("task-numbers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { next: method(obj({}), int()) },
});

/** A task's request id. */
export const TaskId = str<RequestId>({ min: 1, max: 200 });

const Receiver = obj({ person: PersonId, name: str() });

/** Giving a task to another person, for signed-in people: both act as the caller, on a task they may answer now. */
export const TaskGiving = wowInboxPlugin.remote("task-giving", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: {},
	methods: {
		/** The others who may answer it, by name. */
		people: method(obj({ request: TaskId }), arr(Receiver)),
		/** Closes the caller's copy and gives `to` one with the same number. */
		give: method(obj({ request: TaskId, to: PersonId, note: str({ max: NOTE_MAX }) })),
	},
});

export const TASK_SWITCHES = ["send"] as const;

/** The agents' task tool: one in Pi, which a place can switch off or override. */
export const TaskToolsKind = wowInboxPlugin.thing("tasks", toolSwitches(TASK_SWITCHES, "Tasks for people"));

/**
 * A person's own snoozed Inbox items, of any type. One whose time has come stays listed, so that the list shows it near the top, until the
 * item is closed.
 */
export const Snoozes = wowInboxPlugin.preference("snoozes", {
	version: 1,
	schema: arr(obj({ request: str<RequestId>(), until: EpochMs })),
	default: [],
});
export type Snooze = Static<typeof Snoozes.schema>[number];
