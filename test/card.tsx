// A page with one open request, as the Inbox and the chat card show it, against a stand-in server.

import { Composer } from "@earendil-works/elanor-react";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochNow,
	epochPlus,
	invalid,
	type JsonValue,
	type KindName,
	type PersonId,
	Pi,
	Question,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, command, PageView, RequestCard, useCommand, usePageView } from "@earendil-works/pi-roam/v1/web";
import {
	type Attach,
	type AttacherProps,
	type ComposerButtonProps,
	composerPart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useState } from "react";
import { InboxNumbers, type Snooze, Snoozes, TaskGiving, type TaskVersion, TaskVersions } from "../own.ts";
import wowInboxWeb from "../web.tsx";
import type { FilesStandIn } from "./files-stand-in.ts";

export const session = sessionOf(ids.workspace("s1"));
// A test's own id: the stand-in server is the only one that reads it.
export const request = "r1" as RequestId;
export const other = sessionOf(ids.workspace("s2"));
export const at = { session, conversation: "1", entry: "2" };

// jsdom has no object URLs; the previews only need an address.
URL.createObjectURL = () => "blob:test";
URL.revokeObjectURL = () => {};

/** The page of the running case. */
export let page: PageStandIns;

export const closePage = () => page.close(context);

const ANN = "ann" as PersonId;

/** What reached the server, in order. */
export type Sent = {
	readonly to: "agent" | "other" | "answer" | "decline" | "given";
	readonly text: string;
	readonly id?: string;
};

/** One item of the Inbox. */
export type More = {
	readonly request: string;
	readonly type: string;
	readonly input: JsonValue;
	readonly why?: string;
};

/** The chat card of one open question, on or off this plugin. */
export async function card({
	choices,
	plugin = true,
	why = "",
	type = Question.name,
	input = { question: "Deploy now?", ...(choices === undefined ? {} : { choices }) },
	reachable = true,
	snoozes = [],
	address,
	expiresIn = 3_600_000,
	settled = false,
	phone = false,
	more = [],
	history = false,
	language,
	numbers = {},
	versions = [],
	body,
	microphone = false,
	files,
}: {
	readonly choices?: string[];
	readonly plugin?: boolean;
	readonly why?: string;
	readonly type?: string;
	readonly input?: JsonValue;
	/** Whether the person may read the asking conversation. */
	readonly reachable?: boolean;
	readonly snoozes?: Snooze[];
	/** Opens Pi Roam's own app there, instead of the card alone. */
	readonly address?: string;
	readonly expiresIn?: number;
	readonly settled?: boolean;
	readonly phone?: boolean;
	/** Further items of the Inbox, after the first. */
	readonly more?: readonly More[];
	/** Whether a closed item is in History. */
	readonly history?: boolean;
	readonly language?: string;
	/** The items' numbers, by request; `fails`, reading them fails. */
	readonly numbers?: Readonly<Record<string, number>> | "fails";
	/** The tasks that were updated or replaced. */
	readonly versions?: readonly TaskVersion[];
	/** Shown instead of the card. */
	readonly body?: ReactNode;
	/** Whether another plugin adds a dictation to the chat's box. */
	readonly microphone?: boolean;
	/** The files where the asking session works. */
	readonly files?: FilesStandIn;
}) {
	const sent: Sent[] = [];
	const server = {
		refuseContext: false,
		answerable: true,
		refuseUpload: false,
		uploaded: [] as string[],
		settled,
		refuseGive: false,
		mayWrite: true,
		/** How the other session takes a message: `lost`, it arrives and the reply doesn't. */
		other: "takes" as "takes" | "refuses" | "lost",
		refuseAnswer: false,
		versions,
		/** Holds back what the server says of versions, while set. */
		versionsHeld: undefined as Promise<void> | undefined,
		versionsFail: false,
		/** The same for the list, and the items it leaves out. */
		listHeld: undefined as Promise<void> | undefined,
		unlisted: new Set<string>(),
		/** The items closed meanwhile, by request; `changed` tells the page. */
		closed: new Set<string>(),
		changed: () => revision.set(`1:${++revisions}`),
	};
	let revisions = 1;
	const revision = standInValue<string>("1:1");
	const now = epochNow();
	const first: More = { request, type, input, why };
	const waiting = () => [first, ...more].filter((each) => !server.closed.has(each.request)).map(row);
	const row = ({ request, type, input, why = "" }: More) => ({
		request: request as RequestId,
		type,
		workspace: ids.workspace("s1"),
		place: "Session",
		asker: "Ads's agent",
		why,
		input,
		description: "Deploy now?",
		rule: { kind: "first" as const },
		atLeast: "participant" as const,
		raisedAt: now,
		expiresAt: epochPlus(now, expiresIn),
		eligible: 1,
		answered: 0,
		canAnswer: server.answerable,
		canWithdraw: false,
		outcome:
			server.settled || server.closed.has(request)
				? { request: request as RequestId, at: now, kind: "resolved" as const }
				: null,
		available: true,
		youAnswered: false,
		...(reachable ? { conversation: { session, key: at.conversation, entry: at.entry } } : {}),
	});
	const closedRow = {
		...row({ request: "old", type: Question.name, input: { question: "An old one?" } }),
		canAnswer: false,
	};
	page = await pageStandIns(
		{
			serve: [
				{
					serve: (host) => {
						host.serve(
							RequestInbox,
							(_params, _principal, _admitted, self) => ({
								revision: revision.watch(self),
								count: async () => waiting().length,
								page: async ({ closed }) => ({ rows: closed ? (history ? [closedRow] : []) : waiting() }),
								actionablePage: async ({ after, limit }) => {
									await server.listHeld;
									const all = waiting().filter((each) => !server.unlisted.has(each.request));
									const from = after === undefined ? 0 : all.findIndex((each) => each.request === after) + 1;
									const rows = all.slice(from, from + limit);
									const last = rows.at(-1);
									return { rows, ...(last && from + limit < all.length ? { next: last.request } : {}) };
								},
							}),
							{ admit: () => constant(allow({})) },
						);
						host.serve(
							Request,
							({ request: of }) => ({
								read: async () => row([first, ...more].find((each) => each.request === of) ?? first),
								answer: async ({ answer }) => {
									if (server.refuseAnswer) throw invalid("args", "refused");
									sent.push({
										to: "answer",
										text: (answer as { text?: string }).text ?? JSON.stringify(answer),
									});
									return null;
								},
								decline: async () => {
									sent.push({ to: "decline", text: "" });
									return null;
								},
								withdraw: async () => {
									throw invalid("args", "unused");
								},
							}),
							{ admit: () => constant(allow({ granted: ["view", "respond"] as const })) },
						);
					},
				},
				{
					serve: (host) =>
						host.serve(
							TaskGiving,
							() => ({
								people: async () => [{ person: ANN, name: "Ann" }],
								give: async ({ to, note }) => {
									if (server.refuseGive) throw invalid("args", "refused");
									sent.push({ to: "given", text: `${to}: ${note}` });
									return null;
								},
							}),
							{ admit: () => constant(allow({ person: ANN })) },
						),
				},
				{
					serve: (host) =>
						host.serve(
							InboxNumbers,
							() => ({
								of: async ({ requests }) => {
									if (numbers === "fails") throw new Error("no numbers");
									return requests.flatMap((each) => {
										const number = numbers[each];
										return number === undefined ? [] : [{ request: each, number }];
									});
								},
							}),
							{ admit: () => constant(allow({})) },
						),
				},
				{
					serve: (host) =>
						host.serve(
							TaskVersions,
							() => ({
								of: async ({ requests }) => {
									await server.versionsHeld;
									if (server.versionsFail) throw new Error("no versions");
									return server.versions.filter(({ request }) => requests.includes(request));
								},
							}),
							{ admit: () => constant(allow({ person: ANN })) },
						),
				},
				...(files?.serve ?? []),
				feed(
					session,
					(text, id) => {
						sent.push({ to: "agent", text, id });
						if (server.refuseContext) throw invalid("args", "refused");
					},
					() => server.mayWrite,
				),
				feed(
					other,
					(text, id) => {
						if (server.other === "refuses") throw invalid("args", "refused");
						sent.push({ to: "other", text, id });
						if (server.other === "lost") throw new Error("the link broke");
					},
					() => true,
				),
			],
			tree: files === undefined ? TREE : withThings(files.things),
			...(language === undefined ? {} : { language }),
			...(phone ? { viewport: PHONE } : {}),
			workspaceKinds: [Project, SessionWorkspace],
			builtIns: [
				"commands",
				"things",
				"transcript",
				"mentions",
				"preferences",
				...(address === undefined ? [] : ["chrome", "coding", "layout", "sessions"]),
			],
			preferences: [[Snoozes, snoozes]],
			...(address === undefined ? {} : { address }),
			// Named as a folder install names it: the name decides which form is used.
			facets: [
				...(plugin ? [{ name: "dir-wow-inbox-test", facet: wowInboxWeb }] : []),
				{ name: "test-uploads", facet: uploadsFacet(server) },
				...(microphone ? [{ name: "test-microphone", facet: microphoneFacet }] : []),
			],
			allowWarnings: "two plugins register a form for questions, which is how this plugin works",
		},
		context,
	);
	page.render(body ?? (address === undefined ? <RequestCard at={at} request={request} /> : <App />));
	return { sent, server };
}

const place = (workspace: string, kind: KindName, name: string, more: object = {}) => ({
	workspace: ids.workspace(workspace),
	kind,
	name,
	...more,
});
const inSession = (workspace: string, name: string, more?: object) =>
	place(workspace, SessionWorkspace.name, name, more);

/** The asking session, others in two projects, and two the person may not write to. */
const TREE = place("pi", Pi.name, "Root", {
	role: "editor",
	children: [
		place("growth", Project.name, "Growth", {
			children: [inSession("s1", "Ads"), inSession("s2", "Library"), inSession("s3", "Secret", { ticks: "none" })],
		}),
		place("sales", Project.name, "Sales", {
			children: [inSession("s4", "Mail"), inSession("s5", "Read only", { role: "viewer" })],
		}),
	],
});

/** A place as `place` makes it, with what it holds. */
type Holding = { readonly children?: readonly Holding[] };

/** The tree with `things` in the asking session. */
function withThings(things: FilesStandIn["things"]): typeof TREE {
	const [growth, ...others] = (TREE as Holding).children ?? [];
	const [asking, ...sessions] = growth?.children ?? [];
	return {
		...TREE,
		children: [{ ...growth, children: [{ ...asking, things }, ...sessions] }, ...others],
	} as typeof TREE;
}

/** A session's conversation, handing each message to `take`. */
function feed(of: SessionId, take: (text: string, id: string) => void, mayWrite: () => boolean): StandIn {
	return {
		session: of,
		serve: (host, calls) => {
			const unused = (method: string) => (args: unknown, ctx: typeof context) =>
				calls.answer({ contract: AgentConversation.name, params: {}, method, args }, ctx);
			host.serve(
				AgentConversation,
				() => ({
					view: () => constant(null),
					returned: () => constant([]),
					submit: async ({ parts, requestId }) => {
						take(parts.map((part) => (typeof part === "string" ? part : `@${part.label}`)).join(""), requestId);
						return null;
					},
					entries: unused("entries"),
					image: unused("image"),
					withdraw: unused("withdraw"),
					take: unused("take"),
					abort: async () => null,
					compact: unused("compact"),
					cancelCompaction: unused("cancelCompaction"),
				}),
				{
					admit: () =>
						constant(allow({ granted: mayWrite() ? (["read", "send"] as const) : (["read"] as const) })),
				},
			);
		},
	};
}

/** What the address shows, drawn by the page host. */
function App() {
	return <PageView current page={usePageView()} />;
}

/** Stands in for the files plugin's uploads. */
function uploadsFacet(server: { refuseUpload: boolean; uploaded: string[] }) {
	const attach: Attach = {
		upload: async (file) => {
			if (server.refuseUpload) return { kind: "failed", why: "refused" };
			server.uploaded.push(file.name);
			const subject = { machine: "m1", path: `/uploads/${file.name}` };
			return {
				kind: "landed",
				mention: { kind: "mention", type: "pi.files.file" as MentionTypeName, subject, label: file.name },
			};
		},
	};
	function Attacher({ report }: AttacherProps) {
		useEffect(() => report({ kind: "attach", attach }), [report]);
		return null;
	}
	return defineFacet((_host, self) =>
		composerPart(self, { slot: "attach", part: "test.uploads", component: Attacher }),
	);
}

const Speak: Command = {
	id: "test.microphone.speak" as Command["id"],
	title: "Speak" as unknown as Command["title"],
	keys: ["mod+shift+d"],
};

/** Stands in for a dictation: it hides the box's arrow while it records, and can stop, or stop and send. */
const microphoneFacet = defineFacet((_host, self) => {
	composerPart(self, { slot: "controls", part: "test.microphone", component: Microphone });
	command(self, Speak);
});

function Microphone({ insert, focus, where }: ComposerButtonProps) {
	const actions = Composer.useActions();
	const [recording, setRecording] = useState(false);
	useCommand(Speak, () => setRecording(true));
	if (!recording)
		return (
			<button data-where={JSON.stringify(where)} onClick={() => setRecording(true)} type="button">
				Dictate
			</button>
		);
	const stop = () => {
		setRecording(false);
		insert("spoken words");
	};
	return (
		<>
			<style>{"[data-composer-send] { display: none; }"}</style>
			<button
				onClick={() => {
					stop();
					focus();
				}}
				type="button"
			>
				Stop
			</button>
			<button
				onClick={() => {
					stop();
					actions.submit();
				}}
				type="button"
			>
				Stop and send
			</button>
			{/* A button without a type is this in a form. */}
			<button type="submit">Untyped</button>
		</>
	);
}
