// Markdown in what agents write in a request: links open, bold is bold, and a code block has Pi Roam's copy button. Raw
// HTML stays text, and only web and mail addresses become links (Elanor's own rules).

import { Markdown, type MarkdownComponents } from "@earendil-works/elanor-markdown/react";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext } from "react";
import styles from "./rich-text.module.css";

/** What follows a title's last words, on their line. */
const TitleEnd = createContext<ReactNode>(null);
const End = () => {
	const end = useContext(TitleEnd);
	return end === null ? null : <span className={styles.end}>{end}</span>;
};

/** Inside a heading: its font, and no heading or paragraph elements. */
const IN_HEADING: Partial<MarkdownComponents> = {
	root: ({ children }) => (
		<span className={styles.title}>
			{children}
			<End />
		</span>
	),
	paragraph: ({ children }) => <span className={styles.line}>{children}</span>,
	heading: ({ children }) => <span className={styles.line}>{children}</span>,
};

export function TitleText({ text, end }: { readonly text: string; readonly end: ReactNode }) {
	return (
		<TitleEnd value={end}>
			<Markdown breaks components={IN_HEADING} text={text} />
		</TitleEnd>
	);
}

/**
 * A request's reason in Markdown, in place of Pi Roam's plain one below `heading`. It is added after the plain one, which
 * `rich-text.module.css` hides only while this is there. `plain` is Pi Roam's, `text` what to show for it.
 */
export function Reason(props: { readonly heading: Element | null; readonly plain: string; readonly text: string }) {
	const { heading, plain, text } = props;
	return (
		<ReasonPlace heading={heading} plain={plain}>
			<Markdown breaks text={text} />
		</ReasonPlace>
	);
}

/**
 * `children` in place of the `plain` reason below `heading`. Where Pi Roam doesn't show the reason right below the
 * heading: nothing, or with `fallback` the children where this is rendered.
 */
export function ReasonPlace(props: {
	readonly heading: Element | null;
	readonly plain: string;
	readonly fallback?: boolean;
	readonly children: ReactNode;
}) {
	const { heading, plain, fallback = false, children } = props;
	const parent = heading?.parentElement;
	if (!parent || plain === "" || heading?.nextElementSibling?.textContent !== plain) return fallback ? children : null;
	return createPortal(
		<div className={styles.reason} data-wow-inbox-reason="">
			{children}
		</div>,
		parent,
	);
}

/** Markdown an agent wrote, in the page's own font. */
export function RichText({ text }: { readonly text: string }) {
	return (
		<div className={styles.rich}>
			<Markdown breaks text={text} />
		</div>
	);
}

/** `text` without Markdown's characters, for the Inbox list, whose rows are buttons and can't hold links. */
export function plainText(text: string): string {
	return text
		.replace(/^\s*(```|~~~).*$/gm, "")
		.replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, "$1")
		.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, "$1")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
		.replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
		.replace(/`([^`\n]+)`/g, "$1")
		.trim();
}
