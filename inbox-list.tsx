// The plugin's changes to the Inbox page: a "Snoozed" tab between Pi Roam's own two, and the filters above the list.
//
// Pi Roam has no slot for either, and its tabs take no third one: they would show two as chosen. So while the person has
// snoozed items, a whole row of tabs is drawn into Pi Roam's heading and `inbox-list.module.css` hides Pi Roam's own row
// beside it. Presses on "Waiting for me" and "History" are passed on to Pi Roam's tabs. No node of Pi Roam's is moved.
//
// Rows are hidden only while these tabs show. If an update moves the heading or the rows, the tabs are gone or hide
// nothing, and every snoozed item shows in the normal list.

import { useEffect, useState } from "react";
import { InboxFilter } from "./inbox-filter.tsx";
import { type Item, useItems } from "./inbox-items.ts";
import { type InboxPage, useInboxPage } from "./inbox-page.ts";
import { InboxRows } from "./inbox-rows.tsx";
import "./inbox-source.module.css";
import { InboxTabs } from "./inbox-tabs.tsx";
import { useAsleep, useSnoozeCleanup } from "./snoozes.ts";

/** The page hold: all of it, while the Inbox shows. */
export function InboxList() {
	const shown = useInboxPage();
	return shown === undefined ? null : <Inbox {...shown} />;
}

const NONE: ReadonlySet<string> = new Set();

function Inbox({ page, heading, list, declining }: InboxPage) {
	const items = useItems();
	const asleep = useAsleep();
	useSnoozeCleanup(items);
	// Pi Roam's own tab starts anew too whenever the Inbox is opened.
	const [chosen, choose] = useState<"waiting" | "snoozed">("waiting");
	const snoozed = items?.filter((item) => asleep.has(item.request)) ?? [];
	const some = snoozed.length > 0;
	useEffect(() => {
		if (!some) choose("waiting");
	}, [some]);
	const tabs = some ? heading : undefined;
	const historyShows = heading?.tabs?.historyShows === true;
	const view = tabs === undefined || historyShows ? "waiting" : chosen;
	const stay = (item: Item) => !declining.has(item.request);
	return (
		<>
			{tabs && items && (
				<InboxTabs
					choose={choose}
					heading={tabs}
					page={page}
					snoozed={snoozed.filter(stay).length}
					value={historyShows ? "history" : view}
					waiting={items.filter((item) => !asleep.has(item.request) && stay(item)).length}
				/>
			)}
			{list && items && !historyShows && <InboxRows items={items} list={list} />}
			{list && !historyShows && (
				<InboxFilter
					asleep={tabs === undefined ? NONE : asleep}
					declining={declining}
					items={items}
					list={list}
					view={view}
				/>
			)}
		</>
	);
}
