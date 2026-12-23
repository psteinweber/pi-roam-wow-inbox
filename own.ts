// What the plugin's parts share: the task request, the items' numbers, the agents' tool switch and each person's snoozes.
// Data only: every facet imports it.

import {
	agentTool,
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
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
	union,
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

const Title = str({ min: 1, max: 200 });
/** What it is about, for someone who hasn't followed the session. */
const About = str({ min: 1, max: 2_000 });
/** Markdown. */
const Steps = str({ min: 1, max: 8_000 });
/** A calendar day (`2026-12-31`), the same in every time zone. */
const Day = str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });

const Input = obj({
	number: int({ min: 1 }),
	title: Title,
	context: About,
	steps: Steps,
	due: opt(Day),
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
 * which nobody else may choose. A decline closes it as not done, also from the Inbox list's own menu.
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
	describe: ({ number, title }) => `${title} #${number}`,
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

/** An Inbox item of any type, and its number. */
export const NumberedItem = obj({ request: str<RequestId>(), number: int() });
export type NumberedItem = Static<typeof NumberedItem>;

/** The most items one call may ask about. */
export const NUMBERS_MAX = 50;

/**
 * The numbers of Inbox items, for signed-in people and sessions' workers. Items the caller may not read are left out, and
 * so are those that closed before they had a number.
 */
export const InboxNumbers = wowInboxPlugin.remote("inbox-numbers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		of: method(obj({ requests: arr(str<RequestId>({ min: 1, max: 200 }), { max: NUMBERS_MAX }) }), arr(NumberedItem)),
	},
});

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

/** What an update changes of a task: only the fields given. */
export const TaskChanges = obj({
	title: opt(Title),
	context: opt(About),
	steps: opt(Steps),
	why: opt(str({ min: 1, max: 1_000 })),
	/** `null`: no longer due by a day. */
	due: opt(union([Day, nul()])),
});

const TaskUpdate = obj({
	request: TaskId,
	changes: TaskChanges,
	/** The tool call that asks for it. */
	origin: obj({ conversation: ConversationKey, toolCall: str({ min: 1, max: 400 }) }),
	invocation: str({ pattern: "^[1-9][0-9]{0,15}$" }),
});
export type TaskUpdate = Static<typeof TaskUpdate>;

/** Sent and updated tasks, for the worker of the session that sent them. */
export const TaskUpdates = wowInboxPlugin.remote("task-updates", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/** Keeps what a task says, for a later update. */
		sent: method(obj({ request: TaskId, input: Input, why: str(), to: opt(arr(PersonId)) })),
		/** Replaces an open task by one with the same number; its new request. The same call twice updates once. */
		update: method(TaskUpdate, NumberedItem),
	},
});

/** Apart from `TaskUpdates`, whose version stays: a session's worker can still run this plugin's code from before. */
export const TaskCurrent = wowInboxPlugin.remote("task-current", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/** The version that is still open after the session withdrew `request`, if any. */
		after: method(obj({ request: TaskId }), union([NumberedItem, nul()])),
	},
});

/** How a task stands among its versions. A version the person may not read is left out. */
export const TaskVersion = obj({
	request: str<RequestId>(),
	updated: bool(),
	replaced: bool(),
	/** The version directly before it. */
	previous: opt(str<RequestId>()),
	/** The newest version, for one that was replaced. */
	current: opt(str<RequestId>()),
});
export type TaskVersion = Static<typeof TaskVersion>;

/** The versions of tasks, for signed-in people. Asking about an open task also keeps what it says, for an update. */
export const TaskVersions = wowInboxPlugin.remote("task-versions", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: {},
	methods: { of: method(obj({ requests: arr(TaskId, { max: NUMBERS_MAX }) }), arr(TaskVersion)) },
});

/** The one switch covers both tools: another one would change what every place has stored for this kind. */
export const TASK_SWITCHES = ["send"] as const;

/** The agents' task tools: one thing in Pi, which a place can switch off or override. */
export const TaskToolsKind = wowInboxPlugin.thing("tasks", toolSwitches(TASK_SWITCHES, "Tasks for people"));
export const SEND_TASK = agentTool(TaskToolsKind.name, "send");
export const UPDATE_TASK = agentTool(TaskToolsKind.name, "update");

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
