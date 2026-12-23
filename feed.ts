// A conversation, held for one call as the signed-in person, to write to it.

import { type Ctx, isChordError, type Principal } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { Origin } from "./own.ts";

/** The person may not write to the conversation. Nothing was sent. */
export class NoAccess extends Error {}

export async function feedOf({ session, conversation }: Origin, ctx: Ctx<Principal>) {
	const feed = await ctx.get(AgentConversation, { session, conversation }).catch((error: unknown) => {
		throw isChordError(error, "forbidden") ? new NoAccess("wow-inbox: the conversation is not open") : error;
	});
	const { submit } = feed;
	if (submit === undefined) throw new NoAccess("wow-inbox: no permission to send to the conversation");
	return { submit };
}
