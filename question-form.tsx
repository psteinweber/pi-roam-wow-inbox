// The question form: the built-in one's choices or text field, and a context field below choices.
//
// The built-in answer has room for the exact choice only, so context goes first, as a message from the person to the
// asking conversation; the answer follows once that message was taken. A failed context sends no answer.
// "None of these, see context" can't be a built-in answer, so its context goes first and a decline closes the question.

import {
	Button,
	Field,
	Fieldset,
	Form,
	Notice,
	Radio,
	SelectionControlAndLabel,
	Separator,
	Stack,
	Text,
	TextArea,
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
import { useNumber } from "./item-numbers.ts";
import { messages } from "./messages.ts";
import { wowInboxPlugin } from "./plugin.ts";
import styles from "./question-form.module.css";
import { useLabelSlot } from "./question-title.tsx";
import { Reason } from "./rich-text.tsx";
import { sendOnKey } from "./send-key.ts";
import { type SentMessage, useSendMessage } from "./send-message.ts";
import { SnoozeMenu } from "./snooze-menu.tsx";
import { besideLabel, isUrgent } from "./urgent.ts";
import { UrgentLabel } from "./urgent-label.tsx";
import { WordsField } from "./words-field.tsx";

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
	const added = useImages(request);
	const { images, clear } = added;
	const [uploads, reportUploads] = useAttachReport();
	// The answer to send once the context was taken. The Inbox may refresh meanwhile, and only a fresh form can answer.
	const [next, setNext] = useState<string>();
	const sending = useAction();
	const sendContext = useSendMessage(request);
	const expiresAt = useRequest(request).shown?.expiresAt;
	const errorId = useId();
	const place = useRef<HTMLSpanElement>(null);
	const labelSlot = useLabelSlot(place, request);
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
	const hasContext = context.trim() !== "" || images.length > 0;
	const preparing = images.length > 0 && uploads.kind === "loading";
	const valid = choices === undefined ? text.trim() !== "" && !tooLong : none ? hasContext : choices.includes(text);
	const invalidText = none ? "contextMissing" : takesContext ? "choose" : "invalid";
	const busy = pending || sending.pending || next !== undefined;
	const error =
		invalid || tooLong
			? invalidText
			: contextFailed
				? "contextFailed"
				: imagesRefused
					? "imagesRefused"
					: failed
						? "answerFailed"
						: undefined;
	const shownError = canAnswer ? error : undefined;

	const change = (changed: Partial<Draft>) => {
		setInvalid(false);
		setContextFailed(false);
		setImagesRefused(false);
		setDraft((before) => ({ ...before, ...changed }));
	};
	const submit = async () => {
		if (!canAnswer || busy || preparing) return;
		if (!valid) {
			setInvalid(true);
			return;
		}
		if (choices === undefined || !hasContext) {
			void answer({ text });
			return;
		}
		const message = none
			? noneMessage(number, input.question, context)
			: contextMessage(number, input.question, text, context);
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
		<Form onFormSubmit={() => void submit()}>
			<span hidden ref={place} />
			<Reason
				heading={labelSlot?.closest("h1, h2, h3, h4") ?? null}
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
					<Field.Root invalid={invalid || tooLong}>
						<TextArea
							aria-describedby={shownError ? errorId : undefined}
							aria-label={t("answer")}
							disabled={busy}
							onKeyDown={sendOnKey(() => void submit())}
							onValueChange={(value) => change({ text: value })}
							placeholder={t("answer")}
							rows={compact ? 2 : 4}
							value={text}
						/>
					</Field.Root>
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
						images={added}
						label={t(none ? "contextRequired" : "context")}
						onImages={(taken) => {
							change({});
							if (!taken) setImagesRefused(true);
						}}
						onSend={() => void submit()}
						onText={(value) => change({ context: value })}
						report={reportUploads}
						request={request}
						text={context}
					/>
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
							onClick={() => void decline()}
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
