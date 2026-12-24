// A task's card and full view: what it is about, the steps, a text field, and the buttons.
//
// Every button first sends a message to the asking conversation (what was pressed, and the person's words), then settles
// the request, as the question form does. A failed message settles nothing. Someone who can't read that conversation has
// nowhere to send one: they can still press Done or decline, and the agent gets Pi Roam's own status update.

import { Button, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { bool, checkValue, nul, obj, type RequestId, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	createPortal,
	plugin,
	type RequestFormProps,
	slotOf,
	useAction,
	useHost,
	useMessages,
	usePageSlot,
	useRequest,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { NoAccess } from "./feed.ts";
import { type Handing, handToSession, NotTaken, type SessionTarget } from "./hand-off.ts";
import { HandOffButton, type HandTarget, type Receiver } from "./hand-picker.tsx";
import { hasImages, moveImages, useAttachReport, useImages } from "./images.tsx";
import { useFilesOrigin } from "./item-files.tsx";
import { messages } from "./messages.ts";
import { NOTE_MAX, Task, type TaskAnswer, TaskGiving, type TaskInput } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { useLabelSlot } from "./question-title.tsx";
import { ReasonPlace, RichText } from "./rich-text.tsx";
import { imageParts, type SentMessage, useSendMessage } from "./send-message.ts";
import { SnoozeMenu } from "./snooze-menu.tsx";
import { latestReturn } from "./snooze-times.ts";
import { useSnooze } from "./snoozes.ts";
import styles from "./task-form.module.css";
import { TaskLinks, useReadVersions, useVersion, versionBefore } from "./task-links.tsx";
import { askMessage, givenMessage, type TaskPress, taskMessage } from "./task-message.ts";
import { besideLabel, isUrgent } from "./urgent.ts";
import { UrgentLabel } from "./urgent-label.tsx";
import { partAtWork, WordsField, withoutSent } from "./words-field.tsx";

type Props = RequestFormProps<TaskInput, TaskAnswer>;

/** What a person has written for each task, for the page's life. */
const Drafts = plugin(wowInboxPlugin.name).pageSlot<{
	readonly text: string;
	/** The last message a button sent, and the last "Send text" that failed. */
	readonly sent: SentMessage | null;
	readonly asked: SentMessage | null;
}>("task-drafts", { initial: { text: "", sent: null, asked: null } });

/** A handover to a session that isn't finished, by task: kept in the browser, so that a reload can't start another. */
const Handovers = plugin(wowInboxPlugin.name).pageSlot<Handing | null>("handovers", {
	initial: null,
	stored: {
		version: 1,
		schema: union([
			nul(),
			obj({ session: SessionId, name: str(), conversation: ConversationKey, note: str(), arrived: bool() }),
		]),
	},
});

export function TaskForm(props: Props) {
	const { request, session, input, why, canAnswer, refreshing, pending, failed, answer, decline } = props;
	const { t } = useMessages(messages);
	const [draft, setDraft] = usePageSlot(Drafts, request);
	const images = useImages(request);
	const [uploads, reportUploads] = useAttachReport();
	const [problem, setProblem] = useState<
		| "taskFailed"
		| "noAccess"
		| "taskNotClosed"
		| "noteTooLong"
		| "imagesRefused"
		| "aloneFailed"
		| "handRefused"
		| "partAtWork"
	>();
	const [asked, setAsked] = useState(false);
	/** The session that refused, for the words about it. */
	const [refusedBy, setRefusedBy] = useState("");
	// What to settle with once the message was taken: the Inbox may refresh meanwhile, and only a fresh form can answer.
	const [next, setNext] = useState<TaskPress | { readonly to: Receiver }>();
	const sending = useAction();
	const origin = input.given?.origin;
	const send = useSendMessage(request, origin);
	const [handing] = usePageSlot(Handovers, request);
	const { set: setSnooze } = useSnooze(request);
	const forgetting = useAction();
	const seen = useRequest(request).shown;
	const expiresAt = seen?.expiresAt;
	const of = { request, origin: useFilesOrigin(seen, origin) };
	const place = useRef<HTMLSpanElement>(null);
	const sendPlace = useRef<HTMLSpanElement>(null);
	const labelSlot = useLabelSlot(place, request, of.origin);
	const { clear } = images;
	const forget = forgetting.overlap;
	const host = useHost();
	const { overlap: give, pending: passing } = useAction();
	const { overlap } = useAction();
	const text = useRef("");
	useEffect(() => {
		text.current = draft.text;
	}, [draft.text]);

	useEffect(() => {
		if (next === undefined || !canAnswer || pending) return;
		setNext(undefined);
		if (typeof next === "object") {
			const { to } = next;
			const note = text.current.trim();
			void give((ctx) =>
				host.root(async (own) => (await own.get(TaskGiving, {})).give({ request, to: to.person, note }, own), ctx),
			).then((result) => {
				if (result.kind === "failed") setProblem("taskNotClosed");
			});
			return;
		}
		void (next === "declined" ? decline() : answer({ did: next })).then(() => {
			clear();
			if (setSnooze !== undefined) void forget((ctx) => setSnooze(request, undefined, ctx));
		});
	}, [next, canAnswer, pending, answer, decline, clear, setSnooze, forget, request, give, host]);

	// Settled, by whichever button or person: nothing is left to finish.
	const over = seen !== undefined && seen.outcome !== null;
	const unfinished = handing !== null;
	// Every reading of the task: another version may have come or gone.
	useReadVersions([request], seen);
	const previous = useVersion(request)?.previous;
	useEffect(() => {
		// What the person was writing when the agent updated the task goes on here, also after several updates.
		if (previous === undefined || !canAnswer) return;
		const written = (of: RequestId) => slotOf(host, Drafts, of).read().text !== "" || hasImages(host, of);
		void overlap((context) => host.root((ctx) => versionBefore(request, written, ctx), context)).then((found) => {
			if (found.kind !== "done" || found.value === undefined) return;
			const before = slotOf(host, Drafts, found.value);
			const { text } = before.read();
			if (text !== "" && slotOf(host, Drafts, request).read().text === "") {
				setDraft((draft) => ({ ...draft, text }));
				before.remove();
			}
			moveImages(host, found.value, request);
		});
	}, [previous, canAnswer, host, request, setDraft, overlap]);
	useEffect(() => {
		if (over && unfinished) slotOf(host, Handovers, request).remove();
	}, [over, unfinished, host, request]);

	const open = canAnswer || refreshing;
	const about = (
		<>
			{input.given && <Text className={styles.quiet}>{t("givenBy", input.given.by, input.given.note)}</Text>}
			<RichText of={of} text={input.context} />
			{why !== "" && <Text className={styles.quiet}>{open ? besideLabel(why) : why}</Text>}
		</>
	);
	const settled = seen?.outcome?.kind === "resolved" ? seen.outcome.result : undefined;
	// Checked just now: `checkValue` doesn't narrow. Others who may see how it ended learn who has it.
	const result =
		settled !== undefined && checkValue(Task.answer, settled) === undefined ? (settled as TaskAnswer) : undefined;
	const heading = labelSlot?.closest("h1, h2, h3, h4") ?? null;
	const busy = pending || sending.pending || passing || next !== undefined;
	const preparing = images.images.length > 0 && uploads.kind === "loading";
	const blocked = !canAnswer || busy || preparing;
	const reachable = session !== undefined || origin !== undefined;
	const hasWords = (words: string) => words.trim() !== "" || images.images.length > 0;
	const written = hasWords(draft.text);

	const press = async (pressed: TaskPress | { readonly to: Receiver }) => {
		if (blocked) return;
		if (partAtWork(sendPlace)) return setProblem("partAtWork");
		setProblem(undefined);
		if (!reachable) {
			setNext(pressed);
			return;
		}
		if (typeof pressed === "object" && draft.text.trim().length > NOTE_MAX) {
			setProblem("noteTooLong");
			return;
		}
		const message =
			typeof pressed === "object"
				? givenMessage(input, request, pressed.to.name, draft.text)
				: taskMessage(pressed, input, request, draft.text);
		const keep = (sent: SentMessage) => setDraft((before) => ({ ...before, sent }));
		const result = await sending.run(async (ctx) => {
			try {
				await send({ message, images: images.images, uploads, last: draft.sent, keep }, ctx);
				return "sent";
			} catch (error) {
				if (error instanceof NoAccess) return "noAccess";
				throw error;
			}
		});
		// Without words, Pi Roam's own notice is enough. Words that would reach nobody are not dropped in silence.
		const silent = !written;
		if (result.kind === "done" && result.value === "noAccess" && !silent) setProblem("noAccess");
		else if (result.kind === "done") setNext(pressed);
		else if (result.kind === "failed") setProblem("taskFailed");
	};
	/** Only the words, to the agent; the task stays as it is. */
	const ask = async (words: string) => {
		if (blocked || !hasWords(words)) return;
		setProblem(undefined);
		setAsked(false);
		const message = askMessage(input, request, words);
		const keep = (asked: SentMessage) => setDraft((before) => ({ ...before, asked }));
		const result = await sending.run(async (ctx) => {
			try {
				await send({ message, images: images.images, uploads, last: draft.asked, keep }, ctx);
				return "sent";
			} catch (error) {
				if (error instanceof NoAccess) return "noAccess";
				throw error;
			}
		});
		if (result.kind === "busy") return;
		if (result.kind === "failed") return setProblem("aloneFailed");
		if (result.value === "noAccess") return setProblem("noAccess");
		images.clear();
		setDraft((before) => ({ ...before, text: withoutSent(before.text, words), asked: null }));
		setAsked(true);
	};
	const asking = origin ?? seen?.conversation;
	const asker = seen?.asker.endsWith(AGENT) ? seen.asker.slice(0, -AGENT.length) : "";
	/** Hands the task to another session, or finishes a handover that was cut off. */
	const hand = async (to: SessionTarget) => {
		if (blocked || asking === undefined) return;
		if (partAtWork(sendPlace)) return setProblem("partAtWork");
		setProblem(undefined);
		if (draft.text.trim().length > NOTE_MAX) return setProblem("noteTooLong");
		// `conversation.key` is a conversation's key as Pi Roam wrote it.
		const from = "key" in asking ? { session: asking.session, conversation: asking.key as ConversationKey } : asking;
		const slot = slotOf(host, Handovers, request);
		const result = await sending.run(async (context) => {
			const parts = await imageParts(images.images, uploads);
			try {
				await host.root(
					(ctx) =>
						handToSession(
							{
								request,
								input,
								urgent: isUrgent(why),
								origin: from,
								asker,
								to,
								note: draft.text,
								images: parts,
								last: slot.read(),
								keep: (kept) => (kept === null ? slot.remove() : slot.set(kept)),
							},
							ctx,
						),
					context,
				);
				return "handed";
			} catch (error) {
				if (error instanceof NotTaken) return "handRefused";
				throw error;
			}
		});
		if (result.kind === "busy") return;
		if (result.kind === "done" && result.value === "handed") {
			clear();
			if (setSnooze !== undefined) void forget((ctx) => setSnooze(request, undefined, ctx));
			return;
		}
		setRefusedBy(to.name);
		if (result.kind === "done" && result.value !== "handed") setProblem(result.value);
		// From the first message on, the notice about the handover says what is left to do.
		else if (slot.read() === null) setProblem("taskFailed");
	};
	const pick = (target: HandTarget) =>
		void (typeof target === "object" && "into" in target ? hand(target.into) : press(target));
	const shown = problem ?? (failed ? "taskNotClosed" : undefined);

	return (
		<Stack align="stretch" gap="medium">
			<span hidden ref={place} />
			<TaskLinks request={request} />
			<ReasonPlace fallback heading={heading} plain={why}>
				{about}
			</ReasonPlace>
			{open && isUrgent(why) && (labelSlot ? createPortal(<UrgentLabel />, labelSlot) : <UrgentLabel />)}
			<RichText of={of} text={input.steps} />
			{input.due !== undefined && <Text className={styles.quiet}>{t("due", input.due)}</Text>}
			{result && (
				<Text render={<output />}>{t(SETTLED[result.did], result.to?.name ?? result.session?.name ?? "")}</Text>
			)}
			{open && handing !== null && (
				<Notice.Root live={false} semantic="warning">
					<Notice.Icon />
					<Notice.Title role="alert">
						{t(handing.arrived ? "handUnfinished" : "handUnclear", handing.name)}
					</Notice.Title>
					<Notice.Action disabled={blocked} onClick={() => void hand(handing)}>
						{t("tryAgain")}
					</Notice.Action>
				</Notice.Root>
			)}
			{open && (
				<>
					{reachable && (
						<WordsField
							arrow={{ label: t("sendAlone"), disabled: blocked || !written }}
							disabled={busy}
							images={{
								added: images,
								report: reportUploads,
								onAdded: (taken) => setProblem(taken ? undefined : "imagesRefused"),
							}}
							label={t("taskWords")}
							// Never Done: a habit from the other fields must not close a task that only got a question.
							onSend={(words, by) => {
								if (by === "key" && partAtWork(sendPlace)) setProblem("partAtWork");
								else void ask(words);
							}}
							onText={(text) => {
								setProblem(undefined);
								setAsked(false);
								setDraft((before) => ({ ...before, text }));
							}}
							origin={origin}
							placeholder={t("contextHint")}
							request={request}
							sendPlace={sendPlace}
							shown={seen}
							text={draft.text}
						/>
					)}
					{asked && <Text render={<output />}>{t("sentAlone")}</Text>}
					{shown && (
						<Notice.Root live={false} semantic="negative">
							<Notice.Icon />
							<Notice.Title role="alert">{t(shown, refusedBy)}</Notice.Title>
						</Notice.Root>
					)}
					<Stack align="center" direction="row" gap="auto" wrap="wrap">
						<Stack align="center" direction="row" gap="xSmall">
							{expiresAt !== undefined && (
								<SnoozeMenu disabled={blocked} latest={latestReturn(expiresAt, input.due)} request={request} />
							)}
							{asking !== undefined && handing === null && (
								<HandOffButton
									asker={asker}
									disabled={blocked}
									hasImages={images.images.length > 0}
									onPick={pick}
									origin={
										"key" in asking
											? { session: asking.session, conversation: asking.key as ConversationKey }
											: asking
									}
									request={request}
								/>
							)}
						</Stack>
						<Stack align="center" direction="row" gap="small" wrap="wrap">
							<Button
								disabled={blocked}
								hierarchy="tertiary"
								onClick={() => void press("declined")}
								type="button"
							>
								{t("decline")}
							</Button>
							<Button disabled={blocked} onClick={() => void press("done")} pending={busy} type="button">
								{t("done")}
							</Button>
						</Stack>
					</Stack>
				</>
			)}
		</Stack>
	);
}

/** How Pi Roam names a session's agent, after the session's name. */
const AGENT = "'s agent";

const SETTLED = { done: "settledDone", back: "settledBack", given: "settledGiven", handed: "settledHanded" } as const;
