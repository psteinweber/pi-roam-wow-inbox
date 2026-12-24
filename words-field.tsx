// The text field of every form here: the chat's own box, drawn with the same parts of Elanor, and beside it what plugins
// add to the chat's box (a microphone). It also takes images, where a form does.
//
// Pi Roam's own `Composer` isn't used: it takes the focus as it appears, sends on Enter, empties itself at once and can't
// be disabled. Here Enter is always a new line, and only the form decides what a send does.
//
// Those parts draw into a command scope of their own: a key of theirs pressed in the chat's box stays the chat's.

import { Composer, type ComposerActions, Field, Stack, Tooltip } from "@earendil-works/elanor-react";
import type { RequestId, RequestView, Static } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { CommandScope, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, ComposerParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { type MouseEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { IMAGE_TYPES, ImageRow, ImageUploads, type useAttachReport, type useImages } from "./images.tsx";
import { messages } from "./messages.ts";
import type { Origin } from "./own.ts";
import { sendOnKey } from "./send-key.ts";
import styles from "./words-field.module.css";

/** What asked for a send: Cmd+Enter, or the box itself (its arrow, or a part such as a dictation's own Send). */
export type SentBy = "key" | "box";

type Props = {
	readonly request: RequestId;
	/** The request as last read: where its conversation is. */
	readonly shown: Static<typeof RequestView> | undefined;
	/** The conversation, for a request that names it. */
	readonly origin?: Origin | undefined;
	readonly label: string;
	/** Names the field for screen readers only. */
	readonly labelHidden?: boolean;
	readonly placeholder: string;
	readonly text: string;
	readonly onText: (text: string) => void;
	/** Given the words as they are now: a part may add some and send in one go, before the form draws them. */
	readonly onSend: (text: string, by: SentBy) => void;
	/** The box's send arrow; none where the form's own button is the one that sends. */
	readonly arrow?: { readonly label: string; readonly disabled: boolean };
	/** For `partAtWork`. */
	readonly sendPlace: RefObject<HTMLSpanElement | null>;
	readonly images?: {
		readonly added: ReturnType<typeof useImages>;
		readonly report: ReturnType<typeof useAttachReport>[1];
		/** After files were added: whether all of them were taken. */
		readonly onAdded: (taken: boolean) => void;
	};
	readonly disabled: boolean;
	readonly invalid?: boolean;
	readonly describedBy?: string | undefined;
};

/**
 * Whether a part is still busy with words for the field (a recording). Such a part hides the box's arrow and shows its
 * own; `place` is hidden with it. A part that doesn't is not noticed.
 */
export const partAtWork = (place: RefObject<HTMLSpanElement | null>): boolean =>
	place.current !== null && getComputedStyle(place.current).display === "none";

/** What is left of `now` once `sent` went out: a part may have added words meanwhile. */
export const withoutSent = (now: string, sent: string): string =>
	now.startsWith(sent) ? now.slice(sent.length).trimStart() : now;

const EDITABLE = 'input, textarea, [contenteditable="true"]';

export function WordsField(props: Props) {
	const { request, origin, label, labelHidden = false, placeholder, text, arrow, sendPlace, images } = props;
	const { disabled, invalid = false, describedBy } = props;
	const { t } = useMessages(messages);
	const actions = useRef<ComposerActions>(null);
	const panel = useRef<HTMLDivElement>(null);
	const latest = useRef(props);
	useLayoutEffect(() => {
		latest.current = props;
	});
	const value = useMemo(() => (text === "" ? [] : [text]), [text]);
	const where = useWhere(props.shown, origin);
	const added = images?.added.images ?? [];
	return (
		<Stack align="stretch" gap="xxSmall">
			<Field.Root invalid={invalid}>
				{!labelHidden && (
					<Field.Label className={styles.label} data-wow-inbox-label="" nativeLabel={false} render={<div />}>
						{label}
					</Field.Label>
				)}
				<CommandScope>
					<Composer.Root
						actionsRef={actions}
						disabled={disabled}
						historyKey={request}
						onAttach={
							images &&
							((files, details) => {
								// A copy that is also text (a spreadsheet's cells) goes in as text.
								const words =
									details.reason === "paste" ? details.event.clipboardData?.getData("text/plain") : "";
								if (words && details.reason === "paste") {
									const { at, event } = details;
									actions.current?.insert(words, { at, event, reason: "input-paste" });
								} else images.onAdded(images.added.add(files));
							})
						}
						onSubmit={(now) => props.onSend(toText(now), "box")}
						onValueChange={(now) => props.onText(toText(now))}
						submitShortcut="mod-enter"
						toText={toText}
						value={value}
					>
						<Composer.Panel data-composer="" ref={panel}>
							<Composer.InputGroup className={styles.field} data-composer-field="">
								<Composer.Prompt
									aria-describedby={describedBy}
									aria-label={labelHidden ? label : undefined}
									onKeyDown={sendOnKey(() => {
										if (!disabled) props.onSend(toText(actions.current?.getValue() ?? value), "key");
									})}
									placeholder={placeholder}
								/>
								<Composer.Controls className={styles.controls}>
									{images && (
										<Composer.Attach
											accept={IMAGE_TYPES.join(",")}
											aria-label={t("addImages")}
											className={styles.attach}
										/>
									)}
									{where && <Parts actions={actions} latest={latest} panel={panel} where={where} />}
									<span className={styles.sendPlace} data-composer-send="" ref={sendPlace} />
									{arrow && (
										<Tooltip.Root>
											<Tooltip.Trigger
												render={
													<Composer.Submit
														aria-label={arrow.label}
														data-composer-send=""
														disabled={arrow.disabled}
													/>
												}
											/>
											<Tooltip.Portal>
												<Tooltip.Positioner side="top">
													<Tooltip.Popup>{arrow.label}</Tooltip.Popup>
												</Tooltip.Positioner>
											</Tooltip.Portal>
										</Tooltip.Root>
									)}
								</Composer.Controls>
							</Composer.InputGroup>
						</Composer.Panel>
					</Composer.Root>
				</CommandScope>
			</Field.Root>
			{images && added.length > 0 && (
				<>
					<ImageRow disabled={disabled} images={added} remove={images.added.remove} />
					<ImageUploads origin={origin} report={images.report} request={request} />
				</>
			)}
		</Stack>
	);
}

/** What plugins add beside the chat's Send, given what Pi Roam gives them there. */
function Parts(props: {
	readonly where: MentionWhere;
	readonly actions: RefObject<ComposerActions | null>;
	readonly panel: RefObject<HTMLDivElement | null>;
	readonly latest: RefObject<Props>;
}) {
	const { where, actions, panel, latest } = props;
	const parts = useRegistry(ComposerParts);
	const button = useMemo<ComposerButtonProps>(
		() => ({
			where,
			insert: (given) => {
				const words =
					typeof given === "string"
						? given
						: given.map((each) => (typeof each === "string" ? each : `@${each.label}`)).join("");
				const { disabled, text, onText } = latest.current;
				// While the form sends, the box takes nothing: the words wait in the draft.
				if (disabled) onText(text === "" ? words : `${text} ${words}`);
				else actions.current?.insert(words, { space: true });
			},
			focus: () => {
				// Not away from another field the person went on to, such as the chat's.
				const now = document.activeElement;
				if (now?.matches(EDITABLE) && !panel.current?.contains(now)) return;
				actions.current?.focus({ at: "caret" });
			},
		}),
		[where, actions, panel, latest],
	);
	/** As an edit does: what the form said about the words before no longer holds. */
	const touched = () => latest.current.onText(latest.current.text);
	/** A part's keys work from the box, so a press on one goes there; on a touch screen that would raise the keyboard. */
	const enter = ({ currentTarget, target }: MouseEvent<HTMLElement>) => {
		if (!currentTarget.contains(target as Node) || panel.current?.contains(document.activeElement)) return;
		if (!window.matchMedia("(pointer: coarse)").matches) actions.current?.focus({ at: "caret" });
	};
	return [...(parts?.values() ?? [])].map(({ value }) =>
		value.slot === "controls" ? (
			// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: no control of its own; the part's button is the one.
			<span className={styles.part} key={value.part} onClick={enter} onClickCapture={touched}>
				<value.component {...button} />
			</span>
		) : null,
	);
}

/** Where the words go: the asking conversation, or only the request's place for someone who can't read that. */
function useWhere(shown: Props["shown"], origin: Origin | undefined): MentionWhere | undefined {
	const session = origin?.session ?? shown?.conversation?.session;
	// The key as Pi Roam wrote it.
	const conversation = (origin?.conversation ?? shown?.conversation?.key) as ConversationKey | undefined;
	const workspace = session ?? shown?.workspace;
	const now = useMemo(
		() => (workspace === undefined ? undefined : { workspace, session, conversation }),
		[workspace, session, conversation],
	);
	// Kept while the Inbox reads the request again: a part that goes loses what it was recording.
	const [kept, setKept] = useState(now);
	if (now !== undefined && now !== kept) setKept(now);
	return now ?? kept;
}

/** The box holds words only: nothing here makes a chip. */
const toText = (value: readonly (string | { readonly label: string })[]): string =>
	value.map((each) => (typeof each === "string" ? each : each.label)).join("");
