// The filters by type and by project above the Inbox's list, and which rows show in the tab chosen.
//
// The list is Pi Roam's: the buttons are drawn into it, and the rows to hide are marked. While something is chosen it
// presses the list's "more" button until all matching items are loaded. If an update renames the attributes, the buttons
// are gone and every row shows.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { createPortal, plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import styles from "./inbox-filter.module.css";
import type { Item } from "./inbox-items.ts";
import { ITEM, OWN_TABS } from "./inbox-page.ts";
import { ITEM_TYPES, type ItemType } from "./item-types.ts";
import { messages } from "./messages.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { pressItself } from "./press.ts";
import { projectsOf, shortNames } from "./projects.ts";

/** On a row the filters or the tab chosen leave out. */
const HIDDEN = "data-wow-inbox-hidden";

/** What is chosen, for the page's life. Not kept longer: a filter forgotten yesterday would hide today's items. */
const page = plugin(wowInboxPlugin.name);
const ChosenProject = page.pageSlot<string | null>("project", { initial: null });
const ChosenType = page.pageSlot<ItemType | null>("type", { initial: null });

const TYPE_WORDS = {
	question: "typeQuestions",
	task: "typeTasks",
	signIn: "typeSignIns",
	access: "typeAccess",
	create: "typeCreate",
	other: "typeOther",
} as const satisfies Record<ItemType, string>;

const NONE: readonly Item[] = [];

export function InboxFilter(props: {
	readonly list: Element;
	readonly items: readonly Item[] | undefined;
	readonly view: "waiting" | "snoozed";
	/** The snoozed items, while they have a tab of their own. */
	readonly asleep: ReadonlySet<string>;
	readonly declining: ReadonlySet<string>;
}) {
	const { list, items = NONE, view, asleep, declining } = props;
	const { t } = useMessages(messages);
	const [chosenProject, chooseProject] = usePageSlot(ChosenProject);
	const [chosenType, chooseType] = usePageSlot(ChosenType);
	const inView = useCallback((request: string) => asleep.has(request) === (view === "snoozed"), [asleep, view]);
	const here = useMemo(() => items.filter((item) => inView(item.request)), [items, inView]);
	const projects = useMemo(() => projectsOf(here), [here]);
	const names = useMemo(() => shortNames(projects), [projects]);
	const types = ITEM_TYPES.filter((type) => here.some((item) => item.type === type));
	// A choice that nothing in this tab has any more has no button left to turn it off.
	const project = chosenProject !== null && projects.includes(chosenProject) ? chosenProject : null;
	const type = chosenType !== null && types.includes(chosenType) ? chosenType : null;
	const matches = useCallback(
		(item: Item) =>
			inView(item.request) &&
			(project === null || item.project === project) &&
			(type === null || item.type === type),
		[inView, project, type],
	);
	const eager = project !== null || type !== null || view === "snoozed";
	const rows = useShownRows({ list, items, inView, matches, eager });
	if (!rows.known) return null;
	const counted = here.filter((item) => !declining.has(item.request));
	// Each row counts what a press on it would show, with the other row's choice as it is.
	const inProject = counted.filter((item) => project === null || item.project === project);
	const ofType = counted.filter((item) => type === null || item.type === type);
	const hiddenUrgent = counted.filter((item) => item.urgent && !matches(item)).length;
	const buttons = types.length > 1 || projects.length > 1;
	return createPortal(
		<>
			{rows.complete && <span className={styles.complete} hidden />}
			{(buttons || here.length === 0) && (
				<div className={styles.filter}>
					<Stack align="stretch" gap="small">
						{types.length > 1 && (
							<Choices
								all={{ label: t("filterAllTypes"), count: inProject.length }}
								choices={types.map((each) => ({
									value: each,
									label: t(TYPE_WORDS[each]),
									count: inProject.filter((item) => item.type === each).length,
								}))}
								choose={chooseType}
								chosen={type}
								label={t("filterTypes")}
							/>
						)}
						{projects.length > 1 && (
							<Choices
								all={{ label: t("filterAllProjects"), count: ofType.length }}
								choices={projects.map((each) => ({
									value: each,
									label: each === "" ? t("filterNone") : (names.get(each) ?? each),
									count: ofType.filter((item) => item.project === each).length,
								}))}
								choose={chooseProject}
								chosen={project}
								label={t("filterProjects")}
							/>
						)}
						{hiddenUrgent > 0 && <Text render={<output />}>{t("filterUrgent", hiddenUrgent)}</Text>}
						{here.length === 0 && <Text render={<output />}>{t("onlySnoozed")}</Text>}
					</Stack>
				</div>
			)}
		</>,
		list,
	);
}

/** One row of buttons, one of them pressed. */
function Choices<T extends string>(props: {
	readonly label: string;
	readonly all: { readonly label: string; readonly count: number };
	readonly choices: readonly { readonly value: T; readonly label: string; readonly count: number }[];
	readonly chosen: T | null;
	readonly choose: (value: T | null) => void;
}) {
	const { label, all, choices, chosen, choose } = props;
	return (
		<Stack aria-label={label} direction="row" gap="small" role="group" wrap="wrap">
			{[{ value: null, ...all }, ...choices].map((each) => (
				<Button
					aria-pressed={chosen === each.value}
					density="compact"
					hierarchy={chosen === each.value ? "primary" : "secondary"}
					key={each.value ?? " all"}
					onClick={() => choose(each.value)}
					type="button"
				>
					{`${each.label} ${each.count}`}
				</Button>
			))}
		</Stack>
	);
}

/**
 * Hides the rows of `list` that don't match. While `eager`, or while nothing shows, it loads more until all matching rows
 * are there. `known`: the list shows waiting items; History's rows are none of `items`, and stay as they are. `complete`:
 * every matching row is there, so "more" would show nothing.
 */
function useShownRows(props: {
	readonly list: Element;
	readonly items: readonly Item[];
	readonly inView: (request: string) => boolean;
	readonly matches: (item: Item) => boolean;
	readonly eager: boolean;
}): { readonly known: boolean; readonly complete: boolean } {
	const { list, items, inView, matches, eager } = props;
	const [known, setKnown] = useState(false);
	const [complete, setComplete] = useState(false);
	useLayoutEffect(() => {
		const byRequest = new Map(items.map((item) => [item.request, item]));
		const apply = () => {
			const loaded = new Set<string>();
			let found = false;
			let shown = 0;
			for (const row of list.querySelectorAll(`[${ITEM}]`)) {
				const request = row.getAttribute(ITEM) ?? "";
				loaded.add(request);
				const item = byRequest.get(request);
				found ||= item !== undefined;
				// An item that isn't known yet shows where items wait: better one too many than one missed.
				if (item === undefined ? inView(request) : matches(item)) {
					shown++;
					row.removeAttribute(HIDDEN);
				} else {
					const focused = row.contains(document.activeElement);
					row.setAttribute(HIDDEN, "");
					// Brought back from the Snoozed tab: the focus would go with the row.
					if (focused) document.querySelector<HTMLElement>(`[${OWN_TABS}] [aria-selected="true"]`)?.focus();
				}
			}
			setKnown(found);
			const missing = items.some((item) => matches(item) && !loaded.has(item.request));
			setComplete(found && !missing && items.some((item) => !matches(item)));
			// With everything chosen, loading more stays the person's.
			if (!found || !missing || (!eager && shown > 0)) return;
			// After a failed page the button says Retry: that one is the person's to press.
			if (list.querySelector("[data-error-line]") === null)
				pressItself(list.querySelector<HTMLButtonElement>(":scope > ul ~ ul button:not([disabled])"));
		};
		apply();
		// Rows only: the marks and the filter's own changes are no reason to look again.
		const observer = new MutationObserver(apply);
		for (const rows of [list, ...list.querySelectorAll(":scope > ul")]) observer.observe(rows, { childList: true });
		return () => observer.disconnect();
	}, [list, items, inView, matches, eager]);
	// Apart from the effect above, which runs again at every change: a row must not show in between, or lose the focus.
	useLayoutEffect(
		() => () => {
			for (const row of list.querySelectorAll(`[${HIDDEN}]`)) row.removeAttribute(HIDDEN);
		},
		[list],
	);
	return { known, complete };
}
