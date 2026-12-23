// A real server with the plugin and a session whose agent runs the scripts a test gives it.
import assert from "node:assert/strict";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	RequestInbox,
	type RequestView,
	type SessionId,
	type Static,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type PluginCopy, pluginCopy } from "./plugin-copy.ts";

export type World = {
	/** The server now: a restart makes a new one. */
	t: TestServer;
	readonly h: TestHarness;
	readonly copy: PluginCopy;
	close(): Promise<void>;
};

/** `before` changes the plugin's `own.ts` for this world, and `prepare` its whole copy, until `copy.refresh()`. */
export async function world(
	before?: (own: string) => string,
	prepare?: (copy: PluginCopy) => Promise<void>,
): Promise<World> {
	const copy = await pluginCopy(before);
	await prepare?.(copy);
	const t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(t, { plugins: [copy.dir] }, context);
	const made: World = {
		t,
		h,
		copy,
		close: async () => {
			try {
				await h.close(context);
			} finally {
				try {
					await made.t.close(context);
				} finally {
					await copy.remove();
				}
			}
		},
	};
	return made;
}

/** The agent runs `code` as a script; the script's result as the agent reads it. */
export async function script(
	{ h }: World,
	code: string,
): Promise<{ readonly text: string; readonly isError: boolean }> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return h.results().at(-1)!;
}

export const TASK = {
	title: "Renew the domain",
	context: "The domain runs out on Friday. The shop stops without it.",
	steps: "1. Open the registrar\n2. Press Renew",
	why: "Only you have the login.",
};
export const send = (more: object = {}) => `tools.wow__inbox__tasks__send(${JSON.stringify({ ...TASK, ...more })})`;

/** Runs `fn` over `principal`'s own link, as their page does. */
export async function as<T>(
	{ t }: World,
	principal: PiRoamPrincipal,
	fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return (await t.client(principal, context)).root(fn, context);
}

export type View = Static<typeof RequestView>;

/** What `person` may answer now, newest first. */
export const inbox = (w: World, person: PiRoamPrincipal): Promise<readonly View[]> =>
	as(w, person, async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 50 }, ctx)).rows);

export const asWorker = (session: SessionId): PiRoamPrincipal => ({ kind: "worker", session });

/** A real session worked by a real worker, whose model runs `code` as a script and then answers with `words`. */
export async function session(w: World, code: string, words: readonly string[]): Promise<SessionId> {
	const by = await owner(w.t, context);
	const workspace = await w.t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(
		w.t,
		{ workspace, by, script: [callAnswer("codemode", { code }), ...words] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return w.t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace, name: "Errands", input: { model }, by: { kind: "person", person: by.person } },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
}

/** `of`'s main conversation, as the caller of `ctx` holds it. */
export async function mainOf(of: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: of, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: of, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session: of, conversation: main });
}

/** Sends `text` to `of`'s agent as `who`. */
export const say = (w: World, who: PiRoamPrincipal, of: SessionId, text: string) =>
	as(w, who, async (ctx) => {
		await withTicks(await mainOf(of, ctx), "send")!.submit(
			{ parts: [text], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
	});

/** What `of`'s model has read and answered, once `met` holds for it. */
export const heard = (w: World, of: SessionId, met: (texts: readonly string[]) => boolean) =>
	owner(w.t, context).then((who) =>
		as(w, who, async (ctx) => {
			const read = withTicks(await mainOf(of, ctx), "read")!;
			const view = await until(read.view, (now) => met(textsOf(now)), within("the agent to hear", ctx));
			return textsOf(view);
		}),
	);

/** Each entry's text for the model, oldest first. */
function textsOf(view: unknown): readonly string[] {
	const entries = (view as ConversationView | null)?.entries ?? [];
	return entries.map(({ model }) =>
		(model ?? [])
			.flatMap((message) => {
				const { content } = message as { content?: unknown };
				if (typeof content === "string") return [content];
				return Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? "") : [];
			})
			.join("\n"),
	);
}
