// "Waiting for me", "Snoozed" and "History" as one row of tabs in Pi Roam's heading, with Pi Roam's own words. The number
// beside the first leaves the snoozed items out.

import { Tabs } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef } from "react";
import styles from "./inbox-list.module.css";
import { type InboxHeading, OWN_TABS } from "./inbox-page.ts";
import { messages } from "./messages.ts";

export function InboxTabs(props: {
	readonly heading: InboxHeading;
	readonly page: Element;
	readonly value: "waiting" | "snoozed" | "history";
	readonly waiting: number;
	readonly snoozed: number;
	readonly choose: (view: "waiting" | "snoozed") => void;
}) {
	const { heading, page, value, waiting, snoozed, choose } = props;
	const { tabs } = heading;
	const { t, locale } = useMessages(messages);
	const row = useRef<HTMLDivElement>(null);
	const under = tabs?.waiting ?? page;
	useLayoutEffect(
		() => () => {
			// The last snoozed item came back while the focus was here: Pi Roam's own row takes it, once it shows again.
			if (row.current?.contains(document.activeElement))
				queueMicrotask(() => under instanceof HTMLElement && under.focus({ preventScroll: true }));
		},
		[under],
	);
	const press = (next: unknown) => {
		if (next === "history") {
			tabs?.history.click();
			choose("waiting");
		} else if (next === "waiting" || next === "snoozed") {
			if (value === "history") tabs?.waiting.click();
			choose(next);
		}
	};
	// Both show the one panel of Pi Roam's list.
	const panel = tabs?.waiting.getAttribute("aria-controls") ?? undefined;
	return createPortal(
		<Tabs.Root
			className={styles.row}
			onValueChange={press}
			ref={row}
			render={<span />}
			value={value}
			{...{ [OWN_TABS]: "" }}
		>
			<Tabs.List aria-label={t("inboxTabs")} className={styles.tabs} render={<span />}>
				<Tabs.Tab aria-controls={panel} value="waiting">
					<span className={styles.label}>
						{heading.waiting}{" "}
						{waiting > 0 && <span className={styles.count}>{waiting.toLocaleString(locale)}</span>}
					</span>
				</Tabs.Tab>
				<Tabs.Tab aria-controls={panel} value="snoozed">
					<span className={styles.label}>
						{t("snoozed")}{" "}
						{snoozed > 0 && (
							<span className={`${styles.count} ${styles.quiet}`}>{snoozed.toLocaleString(locale)}</span>
						)}
					</span>
				</Tabs.Tab>
				{tabs && (
					<Tabs.Tab aria-controls={tabs.history.getAttribute("aria-controls") ?? undefined} value="history">
						{tabs.words}
					</Tabs.Tab>
				)}
				<Tabs.Indicator />
			</Tabs.List>
		</Tabs.Root>,
		heading.host,
	);
}
