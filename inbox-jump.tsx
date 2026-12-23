// Keeps the person on their task when an agent updates it while it is open beside the Inbox list.
//
// The update closes the version they see, and Pi Roam then opens the next item in its place: the next press would hit
// that one. So the opened item takes no presses until it is known why the task went. If it was updated, the new version's
// own row in the list is pressed, and that too takes none for a moment, as its words may have changed.
//
// All of it is one wait. Only these end it, and none of them is something missing on the page:
//
// - the server says that the task has no new version;
// - the new version is open, with its words, for `SETTLE_MS`;
// - the person does something themselves;
// - its time is up (`WAIT_MS`), or the page goes.
//
// From then on the person stays where they are, and at most a hint tells them. Only an attribute is set on Pi Roam's
// element.
//
// Pi Roam moves on by itself only once the open item has left the list; a person moves on while its row is still there.

import { Notice } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { createPortal, useAction, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { ITEM } from "./inbox-page.ts";
import { messages } from "./messages.ts";
import { TaskVersions } from "./own.ts";
import { isOwnPress, pressItself } from "./press.ts";
import { ItemLink } from "./task-links.tsx";

const DETAIL = "data-coding-inbox-detail";
const PAGE = "[data-coding-inbox]";
const LIST = "[data-coding-inbox-list]";
const TASK_TITLE = '[data-wow-inbox-slot="task"]';

/** How long the new version takes no presses once it is open. */
const SETTLE_MS = 1_000;
/** The longest the next item takes none while the server doesn't say. */
const WAIT_MS = 3_000;

/** Keys that move within what has the focus. */
const MOVES: ReadonlySet<string> = new Set([
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
	"Home",
	"End",
	"PageUp",
	"PageDown",
]);

/**
 * Whether a key does something here by itself: it closes, or moves the focus. One that presses or types something shows as
 * a click or an input, and a modifier alone or a shortcut is no choice in the Inbox.
 */
function acts({ key, target, altKey, ctrlKey, metaKey }: KeyboardEvent): boolean {
	if (altKey || ctrlKey || metaKey) return false;
	if (key === "Escape" || key === "Tab") return true;
	return MOVES.has(key) && target instanceof Element && target.closest("[data-coding-inbox]") !== null;
}

/** Whatever can be pressed, in Pi Roam's page and in this plugin's parts of it. */
const CONTROL = [
	"a[href], button, input, select, textarea, label, summary, [contenteditable]",
	...["button", "link", "tab", "option", "radio", "checkbox", "switch", "combobox", "textbox", "treeitem"].map(
		(role) => `[role="${role}"]`,
	),
	'[role^="menuitem"]',
].join(", ");

/**
 * Whether a press hits something that answers it. On the blocked item it never does: the browser gives it to what is
 * around. Beside the item it may be meant for the item too, which is only a line high while it loads.
 */
function hitsControl({ target }: Event): boolean {
	const control = target instanceof Element ? target.closest(CONTROL) : null;
	return control !== null && control.closest("[inert]") === null;
}

/** The person was left at another item than their task. */
type Jumped = { readonly detail: Element; readonly shown: string; readonly current: RequestId };

/** From Pi Roam's jump until the person's own task takes presses again, or they are left where they are. */
type Wait = {
	/** The task's new version, once the server has said that there is one. */
	current?: RequestId;
	/** The row pressed to open it. */
	pressed?: Element;
	/** Whether it is open, with its words. */
	opened?: boolean;
	/** The item open when the wait ended. */
	left?: string | undefined;
	timer?: ReturnType<typeof setTimeout>;
	until?: number;
};

/** The item last open, and what it is once its title was there. */
type Open = { readonly request: string; readonly kind: "task" | "other" | undefined };

/** The page hold. */
export function InboxJump() {
	const { t } = useMessages(messages);
	const host = useHost();
	const { overlap } = useAction();
	const [jumped, setJumped] = useState<Jumped>();
	useEffect(() => {
		let last: Open | undefined;
		let wait: Wait | undefined;
		let blocked: Element | undefined;
		/** During the person's own press: the item it opens is their choice. */
		let choosing = false;
		const opened = () => {
			const detail = document.querySelector(`[${DETAIL}]`);
			return { detail, shown: detail?.getAttribute(DETAIL) || undefined };
		};
		const block = (detail: Element | null) => {
			if (blocked === detail) return;
			blocked?.removeAttribute("inert");
			blocked = detail ?? undefined;
			blocked?.setAttribute("inert", "");
		};
		/** Tells the person that their task has a new version, if they are still where the wait left them. */
		const hint = ({ current, left }: Wait) => {
			const { detail, shown } = opened();
			if (detail && shown && current && shown === left && shown !== current) setJumped({ detail, shown, current });
		};
		const end = () => {
			const over = wait;
			if (over === undefined) return;
			clearTimeout(over.timer);
			wait = undefined;
			block(null);
			over.left = opened().shown;
			hint(over);
		};
		const endIn = (now: Wait, ms: number) => {
			clearTimeout(now.timer);
			now.until = performance.now() + ms;
			now.timer = setTimeout(end, ms);
		};
		const follow = async (gone: string) => {
			clearTimeout(wait?.timer);
			const mine: Wait = {};
			wait = mine;
			endIn(mine, WAIT_MS);
			const read = await overlap((context) =>
				host.root(
					// The id as Pi Roam wrote it on the page.
					async (ctx) => (await ctx.get(TaskVersions, {})).of({ requests: [gone as RequestId] }, ctx),
					context,
				),
			);
			// Not known: the block stays for its time.
			if (read.kind !== "done") return;
			const current = read.value[0]?.current;
			if (current !== undefined) mine.current = current;
			if (wait !== mine) hint(mine);
			// Settled, by the person or another: Pi Roam's next item is the right one.
			else if (current === undefined) end();
			else look();
		};
		/** Opens the new version as soon as its row is there. Pi Roam takes the list away while it reads it again. */
		const goTo = (now: Wait, detail: Element, shown: string) => {
			if (now.current === undefined || now.opened) return;
			if (shown === now.current) {
				if (detail.querySelector(TASK_TITLE) === null) return;
				now.opened = true;
				endIn(now, SETTLE_MS);
				return;
			}
			const row = document.querySelector<HTMLElement>(`[data-coding-inbox-row="${CSS.escape(now.current)}"]`);
			if (row === null || row === now.pressed) return;
			// Late in its time, the new version still gets a moment to open.
			if (now.pressed === undefined && (now.until ?? 0) < performance.now() + SETTLE_MS) endIn(now, SETTLE_MS);
			now.pressed = row;
			pressItself(row);
		};
		const look = () => {
			const { detail, shown } = opened();
			if (detail && shown) {
				const before = last;
				const same = before?.request === shown;
				// Its title goes for a moment while Pi Roam reads it again.
				const kind =
					detail.querySelector(TASK_TITLE) !== null
						? "task"
						: detail.querySelector("h2") !== null
							? "other"
							: same
								? before.kind
								: undefined;
				last = { request: shown, kind };
				// Beside the list, not on a page of its own. A list that isn't there says nothing, so the server is asked.
				const left =
					before !== undefined &&
					before.kind !== "other" &&
					!same &&
					!choosing &&
					detail.closest(PAGE) === null &&
					document.querySelector(`${LIST} [${ITEM}="${CSS.escape(before.request)}"]`) === null;
				// While it waits, the person's own task is the one asked about, whatever Pi Roam opens meanwhile.
				if (left && (wait === undefined || before.request === wait.current)) void follow(before.request);
			}
			if (wait === undefined) return;
			block(detail);
			if (detail && shown) goTo(wait, detail, shown);
		};
		/** The person does something themselves. */
		const act = (event: Event) => {
			if (isOwnPress()) return;
			if (event instanceof KeyboardEvent && !acts(event)) return;
			if ((event.type === "pointerdown" || event.type === "click") && !hitsControl(event)) return;
			// Pi Roam opens what they press at once. With nothing open, there is nothing it could have moved on from.
			choosing = event.type === "click";
			if (choosing)
				setTimeout(() => {
					choosing = false;
				});
			if (opened().detail === null) last = undefined;
			end();
		};
		look();
		const observer = new MutationObserver(look);
		observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [DETAIL] });
		const choices = ["pointerdown", "click", "keydown", "input"] as const;
		for (const each of choices) window.addEventListener(each, act, true);
		window.addEventListener("popstate", act);
		return () => {
			for (const each of choices) window.removeEventListener(each, act, true);
			window.removeEventListener("popstate", act);
			observer.disconnect();
			clearTimeout(wait?.timer);
			wait = undefined;
			block(null);
		};
	}, [host, overlap]);
	if (jumped === undefined || jumped.detail.getAttribute(DETAIL) !== jumped.shown || !jumped.detail.isConnected)
		return null;
	return createPortal(
		<Notice.Root semantic="warning">
			<Notice.Icon />
			<Notice.Title>
				{t("jumped")}
				<ItemLink request={jumped.current}>{t("currentVersion")}</ItemLink>
			</Notice.Title>
		</Notice.Root>,
		jumped.detail,
	);
}
