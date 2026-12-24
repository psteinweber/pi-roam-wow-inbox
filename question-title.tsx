// An item's words in its card, its full view and the Inbox list, and where the "Urgent" label goes in each.
//
// - Card and full view: above the words. The form knows the reason, so it draws the label into this title's slot
//   (`useLabelSlot`) while the question is open.
// - Inbox list: beside the row's time; `question-title.module.css` moves the row to the top. Pi Roam gives this
//   component the item's input only, so the reason is read from the row, which shows it.
//
// Both find their place in Pi Roam's page. If an update moves it, the list has no label and the form shows its own.
//
// The item's number goes at the end of the words. A task's is in its input. For a question, the title has to learn which
// request it belongs to: a list row says it, and elsewhere the form tells it. Until then it shows no number.

import type { Question, RequestId, Static } from "@earendil-works/pi-roam/v1";
import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { ITEM } from "./inbox-page.ts";
import type { FilesOrigin } from "./item-files.tsx";
import number from "./item-number.module.css";
import { useNumber, useReadNumbers } from "./item-numbers.ts";
import { messages } from "./messages.ts";
import styles from "./question-title.module.css";
import rich from "./rich-text.module.css";
import { plainText, TitleText } from "./rich-text.tsx";
import { useVersion } from "./task-links.tsx";
import { besideLabel, isUrgent } from "./urgent.ts";
import { UrgentLabel } from "./urgent-label.tsx";

export function QuestionTitle({ input }: { readonly input: Static<typeof Question.input> }) {
	return <ItemTitle text={input.question} />;
}

/** The event by which a form tells its title the request, as `detail`. */
const TOLD = "wow-inbox-request";
type Told = { readonly request: RequestId; readonly origin: FilesOrigin };

/** `text` as an item's title, wherever Pi Roam draws it, with `own` as its number if the item carries one itself. */
export function ItemTitle({ text, own }: { readonly text: string; readonly own?: number }) {
	const slot = useRef<HTMLSpanElement>(null);
	const [beside, setBeside] = useState<Element | null>(null);
	const [row, setRow] = useState<{ readonly button: Element; readonly shown: string } | null>(null);
	const [listed, setListed] = useState(true);
	const [request, setRequest] = useState<string>();
	const [origin, setOrigin] = useState<FilesOrigin>();
	useLayoutEffect(() => {
		const at = slot.current;
		const told = (event: Event) => {
			const { detail } = event as CustomEvent<Told>;
			setRequest(detail.request);
			// Not known while Pi Roam reads the item again: what was known stays.
			if (detail.origin !== undefined) setOrigin(detail.origin);
		};
		at?.addEventListener(TOLD, told);
		return () => at?.removeEventListener(TOLD, told);
	}, []);
	useLayoutEffect(() => {
		const row = slot.current?.closest("[data-coding-inbox-item]");
		const reason = row?.querySelector("[data-coding-inbox-reason]");
		const why = reason?.textContent ?? "";
		setListed(!!row);
		if (row) setRequest(row.getAttribute(ITEM) ?? undefined);
		const label = isUrgent(why) ? (row?.querySelector("time")?.parentElement ?? null) : null;
		setBeside(label);
		// Without a place for the label, the prefix is all that says it.
		const shown = plainText(label === null ? why : besideLabel(why));
		setRow(reason?.parentElement && shown !== why ? { button: reason.parentElement, shown } : null);
	}, []);
	// The list's are read together, by the page hold of `title-numbers.tsx`.
	useReadNumbers(listed || own !== undefined || request === undefined ? [] : [request]);
	const read = useNumber(request);
	const shown = own ?? read;
	const { t } = useMessages(messages);
	const replaced = useVersion(request)?.replaced === true;
	const end =
		shown === null ? null : (
			<span className={number.number}>{` #${shown}${replaced ? ` · ${t("replaced")}` : ""}`}</span>
		);
	return (
		<>
			<span className={styles.slot} data-wow-inbox-slot={own === undefined ? "" : "task"} ref={slot} />
			{/* Plain in a list row, and until its place is known. */}
			{listed ? plainText(text) : <TitleText end={end} of={{ request, origin }} text={text} />}
			{listed && end}
			{row &&
				createPortal(
					<span className={rich.plainReason}>
						{/* The label is outside the row's button, whose name a screen reader says. */}
						{beside && <span className={styles.unseen}>{t("urgent")}: </span>}
						{row.shown}
					</span>,
					row.button,
				)}
			{beside && createPortal(<UrgentLabel className={styles.inRow} />, beside)}
		</>
	);
}

/**
 * The label slot of the title nearest to `from`, once both are on the page; `null` without one. Tells that title that it
 * belongs to `request`, asked for by `origin`.
 */
export function useLabelSlot(from: RefObject<Element | null>, request: RequestId, origin: FilesOrigin): Element | null {
	const [slot, setSlot] = useState<Element | null>(null);
	// After every render: the title can be drawn anew without the form. The same slot renders nothing again.
	useLayoutEffect(() => {
		let at = from.current?.parentElement;
		let found: Element | null = null;
		while (at && found === null) {
			found = at.querySelector("[data-wow-inbox-slot]");
			at = at.parentElement;
		}
		setSlot(found);
		found?.dispatchEvent(new CustomEvent<Told>(TOLD, { detail: { request, origin } }));
	});
	return slot;
}
