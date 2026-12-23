// Where things are on Pi Roam's own Inbox page, read from its markup. Everything here is a guess an update can break, so
// whatever isn't exactly as expected is "not found", and then nothing is hidden.

import { useEffect, useState } from "react";

export const ITEM = "data-coding-inbox-item";
const PAGE = "[data-coding-inbox]";
const LIST = "[data-coding-inbox-list]";
const COUNT = "[data-coding-inbox-count]";

/** Pi Roam's heading above the list: its two tabs, or the words "Waiting for me" alone while History is empty. */
export type InboxHeading = {
	readonly host: Element;
	readonly waiting: string;
	/** Pi Roam's own tabs, and whether History shows. */
	readonly tabs:
		| {
				readonly waiting: HTMLElement;
				readonly history: HTMLElement;
				readonly words: string;
				readonly historyShows: boolean;
		  }
		| undefined;
};

export type InboxPage = {
	readonly page: Element;
	readonly heading: InboxHeading | undefined;
	readonly list: Element | null;
	/** The items just declined, which can still be undone: their rows stay for a moment, but nobody waits for them. */
	readonly declining: ReadonlySet<string>;
};

/** The Inbox's page while it shows. */
export function useInboxPage(): InboxPage | undefined {
	const [shown, setShown] = useState<InboxPage>();
	useEffect(() => {
		// The plugin draws into this page itself: an equal reading must change nothing.
		const read = () => setShown((before) => (same(before, readPage()) ? before : readPage()));
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.body, {
			childList: true,
			subtree: true,
			characterData: true,
			attributes: true,
			attributeFilter: ["aria-selected"],
		});
		return () => observer.disconnect();
	}, []);
	return shown;
}

function readPage(): InboxPage | undefined {
	const page = document.querySelector(PAGE);
	if (page === null) return undefined;
	const list = page.querySelector(LIST);
	const declining = [...(list?.querySelectorAll(`[${ITEM}]:has([role="status"])`) ?? [])]
		.filter((row) => row.querySelector("[data-coding-inbox-row]") === null)
		.map((row) => row.getAttribute(ITEM) ?? "");
	return { page, heading: readHeading(page), list, declining: new Set(declining) };
}

/** Marks what this plugin draws in the heading, which is no part of Pi Roam's. */
export const OWN_TABS = "data-wow-inbox-tabs";

function readHeading(page: Element): InboxHeading | undefined {
	const lists = [...page.querySelectorAll('[role="tablist"]')].filter(
		(each) => each.closest(`[${OWN_TABS}]`) === null,
	);
	if (lists.length > 1) return undefined;
	const [tablist] = lists;
	if (tablist !== undefined) {
		const [waiting, history, ...more] = tablist.querySelectorAll<HTMLElement>('[role="tab"]');
		const host = tablist.parentElement;
		if (!waiting || !history || more.length > 0 || host === null || hasBareText(host)) return undefined;
		// The number is the first tab's. Anywhere else, these are other tabs.
		if (history.querySelector(COUNT) !== null) return undefined;
		const historyShows = history.getAttribute("aria-selected") === "true";
		if (historyShows === (waiting.getAttribute("aria-selected") === "true")) return undefined;
		return { host, waiting: wordsOf(waiting), tabs: { waiting, history, words: wordsOf(history), historyShows } };
	}
	const headings = [...page.querySelectorAll("h3")].filter(
		(each) => each.closest(`${LIST}, [data-coding-inbox-empty], [data-coding-inbox-detail]`) === null,
	);
	const [host] = headings;
	if (host === undefined || headings.length > 1 || hasBareText(host)) return undefined;
	const waiting = wordsOf(host);
	return waiting === "" ? undefined : { host, waiting, tabs: undefined };
}

/** Whether `host` holds words outside any element, which the styles couldn't hide: they would show twice. */
function hasBareText(host: Element): boolean {
	return [...host.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== "");
}

/** Pi Roam's own words in `element`, in the reader's language, without its number and without this plugin's tabs. */
function wordsOf(element: Element): string {
	const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, (node) =>
		node.parentElement?.closest(`${COUNT}, [${OWN_TABS}]`) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
	);
	let text = "";
	while (words.nextNode()) text += words.currentNode.textContent;
	return text.trim();
}

function same(a: InboxPage | undefined, b: InboxPage | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return (
		a.page === b.page &&
		a.list === b.list &&
		a.heading?.host === b.heading?.host &&
		a.heading?.waiting === b.heading?.waiting &&
		a.heading?.tabs?.waiting === b.heading?.tabs?.waiting &&
		a.heading?.tabs?.history === b.heading?.tabs?.history &&
		a.heading?.tabs?.words === b.heading?.tabs?.words &&
		a.heading?.tabs?.historyShows === b.heading?.tabs?.historyShows &&
		[...a.declining].join() === [...b.declining].join()
	);
}
