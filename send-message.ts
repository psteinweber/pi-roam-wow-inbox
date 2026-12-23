// Sends a person's words and images to the conversation that asked a request, as the signed-in person.

import { type Context, checkValue, Request, type RequestId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { useHost } from "@earendil-works/pi-roam/v1/web";
import type { AttachReport } from "@earendil-works/pi-roam/v1/web/transcript";
import { IMAGES_LABEL } from "./context-message.ts";
import { feedOf } from "./feed.ts";
import { type AddedImage, uploadImages } from "./images.tsx";
import type { Origin } from "./own.ts";

/** The last message sent and its id: a retry of the same message is taken once. */
export type SentMessage = { readonly message: string; readonly id: string };

type Sending = {
	readonly message: string;
	readonly images: readonly AddedImage[];
	readonly uploads: AttachReport;
	readonly last: SentMessage | null;
	/** Keeps the message's id before it goes out. */
	readonly keep: (sent: SentMessage) => void;
};

/** Sends to the conversation that asked `request`, or to `origin` for one that names it; throws, with nothing sent, once the person can't answer it. */
export function useSendMessage(request: RequestId, origin?: Origin) {
	const host = useHost();
	return async ({ message, images, uploads, last, keep }: Sending, context: Context): Promise<void> => {
		const parts: SendPart[] = [message, ...(await imageParts(images, uploads))];
		const key = JSON.stringify(parts);
		const sent = last?.message === key ? last : { message: key, id: uuidv7() };
		keep(sent);
		// Both objects are held for this call only: holding the conversation for every open request would start its worker.
		await host.root(async (ctx) => {
			const asked = await ctx.get(Request, { request });
			const view = await asked.read?.({}, ctx);
			// Answered by someone else or expired meanwhile: the message would come too late.
			if (view?.canAnswer !== true) throw new Error("wow-inbox: the request can't be answered any more");
			const conversation = origin ? { session: origin.session, key: origin.conversation } : view.conversation;
			if (conversation === undefined || checkValue(ConversationKey, conversation.key) !== undefined)
				throw new Error("wow-inbox: the asking conversation is not available");
			const feed = await feedOf(
				// Checked just now: `checkValue` doesn't narrow.
				{ session: conversation.session, conversation: conversation.key as ConversationKey },
				ctx,
			);
			await feed.submit({ parts, whenBusy: "steer", requestId: sent.id }, ctx);
		}, context);
	};
}

/** Uploads what hasn't landed yet, and answers the parts that name the images in a message. */
export async function imageParts(images: readonly AddedImage[], uploads: AttachReport): Promise<readonly SendPart[]> {
	if (images.length === 0) return [];
	if (uploads.kind !== "attach") throw new Error("wow-inbox: images can't upload");
	const landed = await uploadImages(images, uploads.attach);
	return landed.flatMap((image, at) => [at === 0 ? IMAGES_LABEL : " ", image]);
}
