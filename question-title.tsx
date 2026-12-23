// An item's words in its card, its full view and the Inbox list, and where the "Urgent" label goes in each.
//
// - Card and full view: above the words. The form knows the reason, so it draws the label into this title's slot
//   (`useLabelSlot`) while the question is open.
// - Inbox list: beside the row's time; `question-title.module.css` moves the row to the top. Pi Roam gives this
//   component the item's input only, so the reason is read from the row, which shows it.
//
// Both find their place in Pi Roam's page. If an update moves it, the list has no label and the form shows its own.

import type { Question, Static } from "@earendil-works/pi-roam/v1";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import styles from "./question-title.module.css";
import rich from "./rich-text.module.css";
import { plainText, TitleText } from "./rich-text.tsx";
import { isUrgent } from "./urgent.ts";
import { UrgentLabel } from "./urgent-label.tsx";

export function QuestionTitle({ input }: { readonly input: Static<typeof Question.input> }) {
	return <ItemTitle text={input.question} />;
}

/** `text` as an item's title, wherever Pi Roam draws it. */
export function ItemTitle({ text }: { readonly text: string }) {
	const slot = useRef<HTMLSpanElement>(null);
	const [beside, setBeside] = useState<Element | null>(null);
	const [row, setRow] = useState<{ readonly button: Element; readonly why: string } | null>(null);
	const [listed, setListed] = useState(true);
	useLayoutEffect(() => {
		const row = slot.current?.closest("[data-coding-inbox-item]");
		const reason = row?.querySelector("[data-coding-inbox-reason]");
		const why = reason?.textContent ?? "";
		setListed(!!row);
		setRow(reason?.parentElement && plainText(why) !== why ? { button: reason.parentElement, why } : null);
		setBeside(isUrgent(why) ? (row?.querySelector("time")?.parentElement ?? null) : null);
	}, []);
	return (
		<>
			<span className={styles.slot} data-wow-inbox-slot="" ref={slot} />
			{/* Plain in a list row, and until its place is known. */}
			{listed ? plainText(text) : <TitleText text={text} />}
			{row && createPortal(<span className={rich.plainReason}>{plainText(row.why)}</span>, row.button)}
			{beside && createPortal(<UrgentLabel className={styles.inRow} />, beside)}
		</>
	);
}

/** The label slot of the title nearest to `from`, once both are on the page; `null` without one. */
export function useLabelSlot(from: RefObject<Element | null>): Element | null {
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
	});
	return slot;
}
