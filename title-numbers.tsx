// The numbers at the end of the titles Pi Roam draws itself: every type but questions and tasks, whose titles are this
// plugin's own. In the Inbox list, the opened item and the card in the chat.
//
// A page hold finds the titles by Pi Roam's markup and marks each with an attribute, which `item-number.module.css` shows
// after the words. No element is added, as React would lose one inside a text it rewrites. A title that isn't found has
// no number, and nothing else changes.
//
// List rows and the opened item name their request. A card names only its session and its entry there; which request that
// is comes from the person's own Inbox items. The conversation itself is not read.

import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ITEM } from "./inbox-page.ts";
import "./item-number.module.css";
import { useNumber, useReadNumbers } from "./item-numbers.ts";
import { useReadVersions } from "./task-links.tsx";

const NUMBER = "data-wow-inbox-number";
const DETAIL = "data-coding-inbox-detail";
const ROW = "[data-coding-inbox-row]";
const REASON = "[data-coding-inbox-reason]";
const CARD = '[data-transcript-entry="pi.things.request"]';
const ANCHOR = "data-scroll-anchor";
const SESSIONS = ["data-coding-session", "data-transcript-session"] as const;
/** In this plugin's own titles. */
const OWN = "[data-wow-inbox-slot]";

/** The most open and the most closed items looked through for the cards. */
const LOOKED_THROUGH = 100;

type Found = {
	/** Every item in the list, also with a title of this plugin's, which waits for its number. */
	readonly listed: readonly string[];
	/** The tasks among them. */
	readonly tasks: readonly string[];
	readonly titles: readonly { readonly title: Element; readonly request: string }[];
	readonly cards: readonly { readonly title: Element; readonly place: string }[];
};
const NOTHING: Found = { listed: [], tasks: [], titles: [], cards: [] };

/** The page hold. */
export function TitleNumbers() {
	const { listed, tasks, titles, cards } = useFound();
	const requests = useCardRequests(cards.map(({ place }) => place));
	const known = cards.flatMap(({ title, place }) => {
		const request = requests.get(place);
		return request === undefined ? [] : [{ title, request }];
	});
	const marked = [...titles, ...known];
	useReadNumbers([...listed, ...marked.map(({ request }) => request)]);
	useReadVersions(tasks);
	return marked.map(({ title, request }, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: one request can have several titles, and a mark keeps nothing.
		<Mark key={at} request={request} title={title} />
	));
}

function Mark({ title, request }: { readonly title: Element; readonly request: string }) {
	const number = useNumber(request);
	useLayoutEffect(() => {
		if (number === null) return;
		title.setAttribute(NUMBER, `#${number}`);
		return () => title.removeAttribute(NUMBER);
	}, [title, number]);
	return null;
}

function useFound(): Found {
	const [found, setFound] = useState(NOTHING);
	useEffect(() => {
		const read = () =>
			setFound((before) => {
				const now = find();
				return same(before, now) ? before : now;
			});
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, []);
	return found;
}

function find(): Found {
	const listed: string[] = [];
	const tasks: string[] = [];
	const titles: { title: Element; request: string }[] = [];
	const add = (title: Element | null | undefined, request: string) => {
		if (title && title.querySelector(OWN) === null) titles.push({ title, request });
	};
	for (const item of document.querySelectorAll(`[${ITEM}]`)) {
		const request = item.getAttribute(ITEM);
		const title = item.querySelector(ROW)?.firstElementChild;
		// Just declined: the row shows only "Undo".
		if (!request || !title || title.matches(REASON)) continue;
		listed.push(request);
		if (title.querySelector('[data-wow-inbox-slot="task"]') !== null) tasks.push(request);
		add(title, request);
	}
	for (const detail of document.querySelectorAll(`[${DETAIL}]`)) {
		const request = detail.getAttribute(DETAIL);
		if (request) add(detail.querySelector("h2"), request);
	}
	const cards = [...document.querySelectorAll(CARD)].flatMap((card) => {
		const title = card.querySelector("h3");
		const place = placeOf(card);
		return title === null || title.querySelector(OWN) !== null || place === undefined ? [] : [{ title, place }];
	});
	return { listed, tasks, titles, cards };
}

/** A card's session and entry, as `placeKey` writes them. An entry's id is the only one in its whole session. */
function placeOf(card: Element): string | undefined {
	const anchor = card.closest(`[${ANCHOR}]`)?.getAttribute(ANCHOR);
	const session = SESSIONS.map((name) => card.closest(`[${name}]`)?.getAttribute(name)).find((each) => each);
	return session && anchor?.startsWith("entry:") ? placeKey(session, anchor.slice("entry:".length)) : undefined;
}

const placeKey = (session: string, entry: string) => `${session} ${entry}`;

function same(a: Found, b: Found): boolean {
	return (
		a.listed.join(" ") === b.listed.join(" ") &&
		a.tasks.join(" ") === b.tasks.join(" ") &&
		a.titles.length === b.titles.length &&
		a.titles.every(({ title, request }, at) => b.titles[at]?.title === title && b.titles[at]?.request === request) &&
		a.cards.length === b.cards.length &&
		a.cards.every(({ title, place }, at) => b.cards[at]?.title === title && b.cards[at]?.place === place)
	);
}

/** The requests of the cards at `places`, from the person's newest Inbox items. Each place is looked up once. */
function useCardRequests(places: readonly string[]): ReadonlyMap<string, string> {
	const [requests, setRequests] = useState<ReadonlyMap<string, string>>(new Map());
	const looked = useRef(new Set<string>());
	const hold = useHeld(RequestInbox, places.length === 0 ? undefined : {}, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const key = places.join("\n");
	useEffect(() => {
		if (held === undefined || key === "") return;
		const missing = key.split("\n").filter((place) => !looked.current.has(place));
		if (missing.length === 0) return;
		for (const place of missing) looked.current.add(place);
		void overlap(async (ctx) => {
			const found = new Map<string, string>();
			for (const closed of [false, true]) {
				if (missing.every((place) => found.has(place))) break;
				const { rows } = await held.plain.page({ closed, limit: LOOKED_THROUGH }, ctx);
				for (const row of rows) {
					const place = placeOfRow(row);
					if (place !== undefined) found.set(place, row.request);
				}
			}
			return found;
		}).then((read) => {
			if (read.kind === "done") setRequests((before) => new Map([...before, ...read.value]));
			// Tried again when the next card comes.
			else for (const place of missing) looked.current.delete(place);
		});
	}, [key, held, overlap]);
	return requests;
}

function placeOfRow({ conversation }: RequestView): string | undefined {
	return conversation?.entry === undefined ? undefined : placeKey(conversation.session, conversation.entry);
}
