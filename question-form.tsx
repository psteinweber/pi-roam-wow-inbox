// The question form: the built-in one's choices or text field, and a context field below choices.
//
// The built-in answer has room for the exact choice only, so context goes first, as a message from the person to the
// asking conversation; the answer follows once that message was taken. A failed context sends no answer.
// "None of these, see context" can't be a built-in answer, so its context goes first and a decline closes the question.
//
// The text box has no send arrow here: Submit is the one button that answers. A part of the box with a Send of its own
// (a dictation) answers only with a choice made; else it leaves its words in the box.

import {
	Button,
	Fieldset,
	Form,
	Notice,
	Radio,
	SelectionControlAndLabel,
	Separator,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import { checkValue, Question, type Static } from "@earendil-works/pi-roam/v1";
import {
	createPortal,
	plugin,
	type RequestFormProps,
	useAction,
	useMessages,
	usePageSlot,
	useRequest,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useId, useRef, useState } from "react";
import { contextMessage, noneMessage } from "./context-message.ts";
import { useAttachReport, useImages } from "./images.tsx";
import { useFilesOrigin } from "./item-files.tsx";
import { useNumber } from "./item-numbers.ts";
import { messages } from "./messages.ts";
import { wowInboxPlugin } from "./plugin.ts";
import styles from "./question-form.module.css";
import { useLabelSlot } from "./question-title.tsx";
import { Reason } from "./rich-text.tsx";
import { type SentMessage, useSendMessage } from "./send-message.ts";
import { SnoozeMenu } from "./snooze-menu.tsx";
import { besideLabel, isUrgent } from "./urgent.ts";
import { UrgentLabel } from "./urgent-label.tsx";
import { partAtWork, type SentBy, WordsField } from "./words-field.tsx";

type Props = RequestFormProps<Static<typeof Question.input>, Static<typeof Question.answer>>;

/** What a person has entered for one question, and the last context message with its id: a retry is taken once. */
type Draft = {
	readonly text: string;
	readonly context: string;
	readonly sent: SentMessage | null;
};

/** The value of "None of these, see context" among the choices: no text an agent would offer. */
const NONE = "\u0000none";

/** Drafts by request, for the page's life: they survive browsing the Inbox and a refresh of the form. */
const Drafts = plugin(wowInboxPlugin.name).pageSlot<Draft>("drafts", {
	initial: { text: "", context: "", sent: null },
});

export function QuestionContextForm(props: Props) {
	const { request, session, input, compact, status, mine, canAnswer, answer, decline, refreshing, pending, failed } =
		props;
	const { t } = useMessages(messages);
	const [draft, setDraft] = usePageSlot(Drafts, request);
	const [invalid, setInvalid] = useState(false);
	const [contextFailed, setContextFailed] = useState(false);
	const [imagesRefused, setImagesRefused] = useState(false);
	const [atWork, setAtWork] = useState(false);
	/** A part's Send only left its words in the box. */
	const [unsent, setUnsent] = useState(false);
	const sendPlace = useRef<HTMLSpanElement>(null);
	const added = useImages(request);
	const { images, clear } = added;
	const [uploads, reportUploads] = useAttachReport();
	// The answer to send once the context was taken. The Inbox may refresh meanwhile, and only a fresh form can answer.
	const [next, setNext] = useState<string>();
	const sending = useAction();
	const sendContext = useSendMessage(request);
	const { shown } = useRequest(request);
	const expiresAt = shown?.expiresAt;
	const origin = useFilesOrigin(shown);
	const errorId = useId();
	const place = useRef<HTMLSpanElement>(null);
	const labelSlot = useLabelSlot(place, request, origin);
	const number = useNumber(request);

	useEffect(() => {
		if (next === undefined || !canAnswer || pending) return;
		setNext(undefined);
		clear();
		if (next === NONE) void decline();
		else void answer({ text: next });
	}, [next, canAnswer, pending, answer, decline, clear]);

	if (!compact && !refreshing && status === "resolved" && mine) {
		return (
			<Stack align="stretch" gap="small">
				<span hidden ref={place} />
				<Separator />
				<Text className={styles.label}>{t("answer")}</Text>
				<Text className={styles.words}>{mine.text}</Text>
			</Stack>
		);
	}
	// The fields stay mounted during a refresh, so typing keeps its focus. Only the actions wait.
	if (!canAnswer && !refreshing) return <span hidden ref={place} />;

	const choices = input.choices === undefined ? undefined : [...new Set(input.choices)];
	const labels = choices && choiceLabels(choices);
	const { text, context } = draft;
	const tooLong = choices === undefined && text.length > 0 && checkValue(Question.answer, { text }) !== undefined;
	// Without a session the person can't read the asking conversation, so there is nowhere to send context.
	const takesContext = choices !== undefined && session !== undefined;
	const none = takesContext && text === NONE;
	const preparing = images.length > 0 && uploads.kind === "loading";
	const hasContext = (words: string) => words.trim() !== "" || images.length > 0;
	/** Whether the form can be sent with `words` in its text box. */
	const validWith = (words: string) =>
		choices === undefined
			? words.trim() !== "" && checkValue(Question.answer, { text: words }) === undefined
			: none
				? hasContext(words)
				: choices.includes(text);
	const written = choices === undefined ? text : context;
	const valid = validWith(written);
	const invalidText = none ? "contextMissing" : takesContext ? "choose" : "invalid";
	const busy = pending || sending.pending || next !== undefined;
	const error =
		invalid || tooLong
			? invalidText
			: contextFailed
				? "contextFailed"
				: imagesRefused
					? "imagesRefused"
					: atWork
						? "partAtWork"
						: failed
							? "answerFailed"
							: undefined;
	const shownError = canAnswer ? error : undefined;

	const change = (changed: Partial<Draft>) => {
		setInvalid(false);
		setContextFailed(false);
		setImagesRefused(false);
		setAtWork(false);
		setUnsent(false);
		setDraft((before) => ({ ...before, ...changed }));
	};
	/** Whether a part of the text box still has words to add, which the person is then told. */
	const waits = () => {
		const waiting = partAtWork(sendPlace);
		setAtWork(waiting);
		return waiting;
	};
	const send = (words: string, by: SentBy) => {
		if (by === "key") {
			if (!waits()) void submit(words);
		} else if (choices !== undefined && canAnswer && !busy && !preparing && validWith(words)) void submit(words);
		else setUnsent(true);
	};
	const submit = async (words: string) => {
		if (!canAnswer || busy || preparing) return;
		setUnsent(false);
		if (!validWith(words)) {
			setInvalid(true);
			return;
		}
		if (choices === undefined || !hasContext(words)) {
			void answer({ text: choices === undefined ? words : text });
			return;
		}
		const message = none
			? noneMessage(number, input.question, words)
			: contextMessage(number, input.question, text, words);
		const result = await sending.run((ctx) =>
			sendContext(
				{ message, images, uploads, last: draft.sent, keep: (sent) => setDraft((before) => ({ ...before, sent })) },
				ctx,
			),
		);
		if (result.kind === "done") setNext(text);
		else if (result.kind === "failed") setContextFailed(true);
	};

	return (
		<Form
			onFormSubmit={(_values, { event }) => {
				// A part's button without a type is a submit button in a form. It never answers.
				const { submitter } = event as SubmitEvent;
				if (submitter?.closest("[data-composer-field]") || waits()) return;
				void submit(written);
			}}
		>
			<span hidden ref={place} />
			<Reason
				heading={labelSlot?.closest("h1, h2, h3, h4") ?? null}
				of={{ request, origin }}
				plain={props.why}
				text={besideLabel(props.why)}
			/>
			<Stack align="stretch" gap={compact ? "small" : "medium"}>
				{isUrgent(props.why) &&
					(labelSlot ? (
						createPortal(<UrgentLabel />, labelSlot)
					) : (
						<Stack align="start">
							<UrgentLabel />
						</Stack>
					))}
				{choices === undefined ? (
					<WordsField
						describedBy={shownError ? errorId : undefined}
						disabled={busy}
						invalid={invalid || tooLong}
						label={t("answer")}
						labelHidden
						onSend={send}
						onText={(value) => change({ text: value })}
						placeholder={t("answer")}
						request={request}
						sendPlace={sendPlace}
						shown={shown}
						text={text}
					/>
				) : (
					<Fieldset.Root
						disabled={busy}
						render={
							<Radio.Group
								aria-describedby={shownError ? errorId : undefined}
								aria-invalid={invalid}
								aria-label={t("answer")}
								onValueChange={(value: string) => change({ text: value })}
								value={text}
							/>
						}
					>
						<Stack align="stretch" gap={compact ? "xxSmall" : "small"}>
							{choices.map((choice, index) => (
								<SelectionControlAndLabel
									control={
										<Radio.Root data-coding-answer={choice} value={choice}>
											<Radio.Indicator />
										</Radio.Root>
									}
									key={choice}
								>
									{labels?.[index]}
								</SelectionControlAndLabel>
							))}
							{takesContext && (
								<SelectionControlAndLabel
									control={
										<Radio.Root value={NONE}>
											<Radio.Indicator />
										</Radio.Root>
									}
								>
									{t("none")}
								</SelectionControlAndLabel>
							)}
						</Stack>
					</Fieldset.Root>
				)}
				{takesContext && (
					<WordsField
						disabled={busy}
						images={{
							added,
							report: reportUploads,
							onAdded: (taken) => {
								change({});
								if (!taken) setImagesRefused(true);
							},
						}}
						label={t(none ? "contextRequired" : "context")}
						onSend={send}
						onText={(value) => change({ context: value })}
						placeholder={t("contextHint")}
						request={request}
						sendPlace={sendPlace}
						shown={shown}
						text={context}
					/>
				)}
				{unsent && canAnswer && (
					<Text render={<output />}>{t(choices === undefined || valid ? "unsent" : "unsentChoose")}</Text>
				)}
				{shownError && (
					<Notice.Root live={false} semantic="negative">
						<Notice.Icon />
						<Notice.Title role="alert">
							<span id={errorId}>{t(shownError)}</span>
						</Notice.Title>
					</Notice.Root>
				)}
				<Stack align="center" direction="row" gap="auto" wrap="wrap">
					{expiresAt === undefined ? (
						<span />
					) : (
						<SnoozeMenu disabled={busy || !canAnswer} latest={expiresAt} request={request} />
					)}
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						<Button
							disabled={busy || !canAnswer}
							hierarchy="tertiary"
							onClick={() => {
								if (!waits()) void decline();
							}}
							type="button"
						>
							{t("decline")}
						</Button>
						<Button
							disabled={!canAnswer || preparing || tooLong || (compact && !valid)}
							pending={busy}
							type="submit"
						>
							{t(busy ? "submitting" : "submit")}
						</Button>
					</Stack>
				</Stack>
			</Stack>
		</Form>
	);
}

/** Each choice's label; choices that look the same once whitespace collapses are quoted, as the built-in form does. */
function choiceLabels(choices: readonly string[]): string[] {
	const words = choices.map((choice) => choice.trim().replace(/\s+/g, " "));
	return choices.map((choice, index) => {
		const word = words[index];
		const unclear = word === "" || words.filter((other) => other === word).length > 1;
		return unclear ? JSON.stringify(choice).replaceAll(" ", "␠") : choice;
	});
}
