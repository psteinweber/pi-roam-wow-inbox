// "Note to the agent" and Snooze on a request that is no question (a sign-in, an admin approval, a thing to create), in the Inbox's
// detail view. The note goes to the asking conversation; the request stays open, and its own form is left as it is.
//
// Pi Roam has no slot there, so a page hold finds the open detail by its attribute and draws the note into its end. If an
// update renames the attribute, the note is gone and nothing else changes.

import { Button, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { Question, type RequestId } from "@earendil-works/pi-roam/v1";
import { createPortal, plugin, useAction, useMessages, usePageSlot, useRequest } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { noteMessage } from "./context-message.ts";
import { useAttachReport, useImages } from "./images.tsx";
import { useNumber } from "./item-numbers.ts";
import { messages } from "./messages.ts";
import styles from "./note.module.css";
import { Task } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { Reason } from "./rich-text.tsx";
import { type SentMessage, useSendMessage } from "./send-message.ts";
import { SnoozeMenu } from "./snooze-menu.tsx";
import { WordsField } from "./words-field.tsx";

const DETAIL = "data-coding-inbox-detail";

/** The note of each request, for the page's life: it survives browsing the Inbox. */
const Notes = plugin(wowInboxPlugin.name).pageSlot<{ readonly text: string; readonly sent: SentMessage | null }>(
	"notes",
	{ initial: { text: "", sent: null } },
);

/** The page hold: the note in the open detail, if any. */
export function InboxNote() {
	const [detail, setDetail] = useState<Element | null>(null);
	const [request, setRequest] = useState<string | null>(null);
	const [heading, setHeading] = useState<Element | null>(null);
	useEffect(() => {
		const find = () => {
			const found = document.querySelector(`[${DETAIL}]`);
			setDetail(found);
			setRequest(found?.getAttribute(DETAIL) ?? null);
			// Drawn after the detail itself, once the request was read.
			setHeading(found?.querySelector("h2") ?? null);
		};
		find();
		const observer = new MutationObserver(find);
		observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [DETAIL] });
		return () => observer.disconnect();
	}, []);
	if (detail === null || !request) return null;
	// The attribute holds the request's id as Pi Roam wrote it.
	return createPortal(<Note heading={heading} key={request} request={request as RequestId} />, detail);
}

function Note({ request, heading }: { readonly request: RequestId; readonly heading: Element | null }) {
	const { t } = useMessages(messages);
	const { shown } = useRequest(request);
	const [{ text, sent }, setNote] = usePageSlot(Notes, request);
	const added = useImages(request);
	const { images, clear } = added;
	const [uploads, reportUploads] = useAttachReport();
	const [state, setState] = useState<"noteSent" | "noteFailed" | "imagesRefused">();
	const sending = useAction();
	const send = useSendMessage(request);
	const number = useNumber(request);
	// A question and a task have both in their own form.
	if (!shown?.canAnswer || shown.type === Question.name || shown.type === Task.name) return null;
	// Without the conversation there is nowhere to send a note.
	const reachable = shown.conversation !== undefined;

	const empty = text.trim() === "" && images.length === 0;
	const preparing = images.length > 0 && uploads.kind === "loading";
	const submit = async () => {
		if (empty || preparing) return;
		setState(undefined);
		const message = noteMessage(number, shown.description, shown.why, request, text);
		const keep = (sent: SentMessage) => setNote((before) => ({ ...before, sent }));
		const result = await sending.run((ctx) => send({ message, images, uploads, last: sent, keep }, ctx));
		if (result.kind === "busy") return;
		if (result.kind === "failed") return setState("noteFailed");
		clear();
		setNote({ text: "", sent: null });
		setState("noteSent");
	};
	return (
		<div className={styles.note}>
			<Reason heading={heading} plain={shown.why} text={shown.why} />
			<Stack align="stretch" gap="small">
				{reachable && (
					<>
						<WordsField
							disabled={sending.pending}
							images={added}
							label={t("note")}
							onImages={(taken) => setState(taken ? undefined : "imagesRefused")}
							onSend={() => void submit()}
							onText={(value) => {
								setState(undefined);
								setNote((before) => ({ ...before, text: value }));
							}}
							report={reportUploads}
							request={request}
							text={text}
						/>
						<Text className={styles.hint}>{t("noteHint")}</Text>
					</>
				)}
				{state === "noteSent" && <Text render={<output />}>{t("noteSent")}</Text>}
				{(state === "noteFailed" || state === "imagesRefused") && (
					<Notice.Root live={false} semantic="negative">
						<Notice.Icon />
						<Notice.Title role="alert">{t(state)}</Notice.Title>
					</Notice.Root>
				)}
				<Stack align="center" direction="row" gap="auto" wrap="wrap">
					<SnoozeMenu disabled={sending.pending} latest={shown.expiresAt} request={request} />
					{reachable && (
						<Button
							disabled={empty || preparing}
							hierarchy="secondary"
							onClick={() => void submit()}
							pending={sending.pending}
							type="button"
						>
							{t("noteSend")}
						</Button>
					)}
				</Stack>
			</Stack>
		</div>
	);
}
