// What a snoozed item's row says in the Inbox list, whatever its type: when it is back, and "Bring back now".
//
// The rows are Pi Roam's. This finds each by the request it names and draws into its end; `inbox-list.module.css` moves
// up the ones that are back. A row that isn't found just lacks the line: it can still be brought back once opened.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { epochNow, type RequestId } from "@earendil-works/pi-roam/v1";
import { createPortal, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Item } from "./inbox-items.ts";
import styles from "./inbox-list.module.css";
import { ITEM } from "./inbox-page.ts";
import { messages } from "./messages.ts";
import { useSnooze, useSnoozes } from "./snoozes.ts";

export function InboxRows({ list, items }: { readonly list: Element; readonly items: readonly Item[] }) {
	const { snoozes } = useSnoozes();
	const rows = useRows(list);
	// Only what waits for the person: a closed item in History is no longer snoozed.
	const open = new Set(items.map((item) => item.request));
	return snoozes.map(({ request }) => {
		const content = rows.get(request);
		return content && open.has(request)
			? createPortal(<RowSnooze content={content} request={request} />, content, request)
			: null;
	});
}

/** The content of each row by its request, without the rows just declined, which show only "Undo". */
function useRows(list: Element): ReadonlyMap<string, Element> {
	const [rows, setRows] = useState<ReadonlyMap<string, Element>>(new Map());
	useEffect(() => {
		const find = () => {
			const found = new Map<string, Element>();
			for (const row of list.querySelectorAll(`[${ITEM}]`)) {
				const request = row.getAttribute(ITEM);
				const content = row.firstElementChild;
				if (request && content && row.querySelector("[data-coding-inbox-row]")) found.set(request, content);
			}
			// Drawing into a row is a change too: the same rows must render nothing again.
			setRows((before) =>
				before.size === found.size && [...found].every(([key, each]) => before.get(key) === each) ? before : found,
			);
		};
		find();
		const observer = new MutationObserver(find);
		observer.observe(list, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [list]);
	return rows;
}

function RowSnooze({ request, content }: { readonly request: RequestId; readonly content: Element }) {
	const { t } = useMessages(messages);
	const { until, asleep, back, set } = useSnooze(request);
	const action = useAction();
	if (back) return <span data-wow-inbox-back="" hidden />;
	if (!asleep || until === undefined) return null;
	const bringBack = () => {
		// This button is about to go: the row keeps the focus, or hands it on when it leaves the tab.
		content.querySelector<HTMLElement>("[data-coding-inbox-row]")?.focus();
		void action.run(async (ctx) => set?.(request, epochNow(), ctx));
	};
	return (
		<Stack align="center" className={styles.snoozed} direction="row" gap="small" wrap="wrap">
			<Text className={styles.until}>{t("backAt", until)}</Text>
			<Button
				disabled={set === undefined}
				hierarchy="tertiary"
				onClick={bringBack}
				pending={action.pending}
				type="button"
			>
				{t("bringBack")}
			</Button>
		</Stack>
	);
}
