// Handing a task to another session's agent, as the signed-in person.
//
// The order makes a failure harmless: first the other session gets the task, then the agent that asked hears who has it,
// then the person's copy closes. Both messages have fixed ids, and a session takes one id once, so running the whole
// thing again sends nothing twice. Between the steps the caller keeps `Handing`: from the first message on, the task may
// only go on to the same session.

import {
	type Ctx,
	isChordError,
	type Principal,
	Request,
	type RequestId,
	type SessionId,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_MAIN, type SendPart, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { feedOf, NoAccess } from "./feed.ts";
import type { Origin, TaskAnswer, TaskInput } from "./own.ts";
import { handedMessage, handoverMessage } from "./task-message.ts";

export type SessionTarget = { readonly session: SessionId; readonly name: string };

/** A handover under way: where it goes, the person's words, and whether the other session surely has it. */
export type Handing = SessionTarget & {
	readonly conversation: ConversationKey;
	readonly note: string;
	readonly arrived: boolean;
};

/** The other session refused the task, or the person may not write there. Nothing was sent. */
export class NotTaken extends Error {}

export type HandOver = {
	readonly request: RequestId;
	readonly input: TaskInput;
	readonly urgent: boolean;
	/** The conversation that asked, and its session's name as the person sees it. */
	readonly origin: Origin;
	readonly asker: string;
	readonly to: SessionTarget;
	readonly note: string;
	/** Added to the message for the agent that asked. */
	readonly images: readonly SendPart[];
	/** What an earlier try kept. */
	readonly last: Handing | null;
	readonly keep: (handing: Handing | null) => void;
};

export async function handToSession(hand: HandOver, ctx: Ctx<Principal>): Promise<void> {
	const { request, input, origin, keep } = hand;
	const asked = await ctx.get(Request, { request });
	if ((await asked.read?.({}, ctx))?.canAnswer !== true || asked.answer === undefined)
		throw new Error("wow-inbox: the task can't be handed on any more");
	const asking = await feedOf(origin, ctx).catch((error: unknown) => {
		// Someone the task was given to may not write there: the server part tells that agent how their copy ended.
		if (error instanceof NoAccess && input.given !== undefined) return undefined;
		throw error;
	});
	const handing = hand.last?.arrived ? hand.last : await passOn(hand, ctx);
	const { session, name, note } = handing;
	const told = [handedMessage(input, request, { session, name }, note), ...hand.images];
	await asking?.submit({ parts: told, whenBusy: "steer", requestId: `wow-inbox:handed:${request}` }, ctx);
	const answer: TaskAnswer = { did: "handed", session: { session, name } };
	await asked.answer({ answer }, ctx);
	keep(null);
}

/** The first step: the other session gets the task. */
async function passOn(hand: HandOver, ctx: Ctx<Principal>): Promise<Handing> {
	const { last, keep, request, input, origin, asker } = hand;
	const { session, name } = last ?? hand.to;
	const conversation = last?.conversation ?? (await mainOf(session, ctx));
	const handing = last ?? { session, name, conversation, note: hand.note.trim(), arrived: false };
	const { note } = handing;
	const text = handoverMessage(input, {
		note,
		urgent: hand.urgent,
		asker: { session: origin.session, name: asker },
	});
	try {
		const feed = await feedOf({ session, conversation }, ctx);
		keep(handing);
		await feed.submit({ parts: [text], whenBusy: "followUp", requestId: `wow-inbox:hand:${request}` }, ctx);
	} catch (error) {
		const refused = error instanceof NoAccess || isChordError(error, "forbidden") || isChordError(error, "invalid");
		// After an earlier try that may have arrived, a refusal now proves nothing.
		if (last !== null) throw new Error("wow-inbox: the other session can't be reached", { cause: error });
		if (!refused) throw error;
		keep(null);
		throw new NotTaken("wow-inbox: the session refused the task");
	}
	const arrived = { ...handing, arrived: true };
	keep(arrived);
	return arrived;
}

/** `session`'s main conversation, as its row says; one that never reported has only its first. */
async function mainOf(session: SessionId, ctx: Ctx<Principal>): Promise<ConversationKey> {
	try {
		const { activity } = await ctx.get(Workspace, { workspace: session });
		if (activity === undefined) throw new NotTaken("wow-inbox: the session is not available");
		// The things layer checks a session's summary against its kind's.
		const { summary } = await until(activity, () => true, ctx);
		return (summary as SessionSummary | null)?.main ?? ROOT_MAIN;
	} catch (error) {
		if (isChordError(error, "forbidden") || isChordError(error, "gone"))
			throw new NotTaken("wow-inbox: the session is not available");
		throw error;
	}
}
