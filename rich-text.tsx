// Markdown in what agents write in a request: links open, bold is bold, and a code block has Pi Roam's copy button. Raw
// HTML stays text, and only web and mail addresses become links (Elanor's own rules). A path to a file on the
// conversation's machine becomes a preview or a link (`item-files.tsx`). A picture on the web stays a link: a text never
// makes the page load anything from there.

import type { UrlTransform } from "@earendil-works/elanor-markdown/core";
import {
	imageLinks,
	Markdown,
	type MarkdownComponents,
	type MarkdownContentProps,
	type MarkdownImageProps,
	type MarkdownInlineCodeProps,
	type MarkdownLinkProps,
	markdownComponents,
} from "@earendil-works/elanor-markdown/react";
import { InlineCode } from "@earendil-works/elanor-react";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, createContext, type ReactNode, useContext, useMemo } from "react";
import { type FilesOrigin, InLink, ItemFiles, NamedFile, WithRow } from "./item-files.tsx";
import { isPicture, nameOf, pathOfAddress, pathOfCode } from "./paths.ts";
import styles from "./rich-text.module.css";

/** Marks the address of a picture on the machine on its way through Elanor's check. It is never loaded. */
const LOCAL = "/wow-inbox-file/";

const addresses: UrlTransform = (url, kind, address) => {
	if (kind !== "image" || address !== null) return address;
	const path = pathOfAddress(url);
	return path?.isWellFormed() ? LOCAL + encodeURIComponent(path) : null;
};

const WebPicture = imageLinks.image;
const WebLink = markdownComponents.link;

function TextPicture(props: MarkdownImageProps) {
	const { src, alt, inLink } = props;
	if (!src.startsWith(LOCAL)) return <WebPicture {...props} />;
	const path = decodeURIComponent(src.slice(LOCAL.length));
	return inLink ? alt || nameOf(path) : <NamedFile alt={alt} path={path} />;
}

function TextCode({ code }: MarkdownInlineCodeProps) {
	const path = pathOfCode(code);
	if (useContext(InLink) || path === undefined) return <InlineCode>{code}</InlineCode>;
	return <NamedFile path={path} />;
}

function TextLink(props: MarkdownLinkProps) {
	const { target } = props;
	const children = <InLink value={true}>{props.children}</InLink>;
	if (target.kind === "web") return <WebLink {...props}>{children}</WebLink>;
	const path = pathOfAddress(target.raw);
	return path === undefined ? children : <NamedFile path={path}>{children}</NamedFile>;
}

function withRow<Props extends MarkdownContentProps>(Part: ComponentType<Props>): ComponentType<Props> {
	return (props) => (
		<WithRow>
			{(row) => (
				<Part {...props}>
					{props.children}
					{row}
				</Part>
			)}
		</WithRow>
	);
}

const FILES: Partial<MarkdownComponents> = {
	...imageLinks,
	image: TextPicture,
	inlineCode: TextCode,
	link: TextLink,
};
const IN_TEXT: Partial<MarkdownComponents> = {
	...FILES,
	paragraph: withRow(markdownComponents.paragraph),
	heading: withRow(markdownComponents.heading),
	listItem: withRow(markdownComponents.listItem),
	tableCell: withRow(markdownComponents.tableCell),
};

/** Paths in backticks, and addresses in round brackets. */
const NAMED = /`([^`\n]+)`|\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g;

/** Whether `text` may name a file. Links to the web alone don't. */
export function namesFiles(text: string): boolean {
	return [...text.matchAll(NAMED)].some(
		([, code, bracketed, address]) =>
			(code !== undefined ? pathOfCode(code) : pathOfAddress(bracketed ?? address ?? "")) !== undefined,
	);
}

/** Whose text it is: the item, and the conversation whose files it names. */
export type TextOf = { readonly request: string | undefined; readonly origin: FilesOrigin };

function Text({
	text,
	of,
	components,
}: {
	readonly text: string;
	readonly of: TextOf;
	readonly components: Partial<MarkdownComponents>;
}) {
	const named = useMemo(() => namesFiles(text), [text]);
	return (
		<ItemFiles named={named} origin={of.origin} request={of.request}>
			<Markdown breaks components={components} text={text} urlTransform={addresses} />
		</ItemFiles>
	);
}

/** What follows a title's last words, on their line. */
const TitleEnd = createContext<ReactNode>(null);
const End = () => {
	const end = useContext(TitleEnd);
	return end === null ? null : <span className={styles.end}>{end}</span>;
};

/** Inside a heading: its font, and no heading or paragraph elements. */
const IN_HEADING: Partial<MarkdownComponents> = {
	...FILES,
	root: ({ children }) => (
		<WithRow>
			{(row) => (
				<span className={styles.title}>
					{children}
					<End />
					{row}
				</span>
			)}
		</WithRow>
	),
	paragraph: ({ children }) => <span className={styles.line}>{children}</span>,
	heading: ({ children }) => <span className={styles.line}>{children}</span>,
};

/** Pictures alone at a text's end. */
const LAST_PICTURES = /(?:\s*!\[[^\]\n]*\]\((?:<[^>\n]*>|[^\s)]*)\))+\s*$/;

export function TitleText({ text, end, of }: { readonly text: string; readonly end: ReactNode; readonly of: TextOf }) {
	// What follows the words must stay on their line, not beside a picture.
	const words = text.replace(LAST_PICTURES, "");
	const pictures = words.trim() === "" ? "" : text.slice(words.length);
	return (
		<>
			<TitleEnd value={end}>
				<Text components={IN_HEADING} of={of} text={pictures === "" ? text : words} />
			</TitleEnd>
			{pictures !== "" && (
				<span className={styles.pictures}>
					<Text components={IN_HEADING} of={of} text={pictures} />
				</span>
			)}
		</>
	);
}

/**
 * A request's reason in Markdown, in place of Pi Roam's plain one below `heading`. It is added after the plain one, which
 * `rich-text.module.css` hides only while this is there. `plain` is Pi Roam's, `text` what to show for it.
 */
export function Reason(props: {
	readonly heading: Element | null;
	readonly plain: string;
	readonly text: string;
	readonly of: TextOf;
}) {
	const { heading, plain, text, of } = props;
	return (
		<ReasonPlace heading={heading} plain={plain}>
			<Text components={IN_TEXT} of={of} text={text} />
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
export function RichText({ text, of }: { readonly text: string; readonly of: TextOf }) {
	return (
		<div className={styles.rich}>
			<Text components={IN_TEXT} of={of} text={text} />
		</div>
	);
}

/** `text` without Markdown's characters, for the Inbox list, whose rows are buttons and can't hold links. */
export function plainText(text: string): string {
	return text
		.replace(/^\s*(```|~~~).*$/gm, "")
		.replace(
			/!\[([^\]]*)\]\(\s*(?:<([^>\n]*)>|([^\s)]*))(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g,
			(_, alt: string, bracketed?: string, address?: string) => alt || nameOf(bracketed ?? address ?? ""),
		)
		.replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1")
		.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, "$1")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
		.replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
		.replace(/`([^`\n]+)`/g, (_, code: string) => {
			const path = pathOfCode(code);
			return path !== undefined && isPicture(path) ? nameOf(path) : code;
		})
		.trim();
}
