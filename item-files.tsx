// The files an agent names in an item's text: a picture as a small preview, any other file as a link.
//
// The page never reads a file by a path itself. It asks Pi Roam's own `Files`, as the signed-in person, from the session
// that asked: the same object the chat's file links use. Pi Roam's server checks at every call, and again at the
// download, what this person may open there. The file's bytes come from the address `Files` gives, which works once; no
// address in a text is ever fetched.
//
// Whatever goes wrong, the path stays as text.

import { InlineCode, Link } from "@earendil-works/elanor-react";
import {
	type Context,
	checkValue,
	pathSegments,
	type RequestView,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	createPortal,
	type Held,
	useAction,
	useHeld,
	useHost,
	useLinks,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	createContext,
	type MouseEvent,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import styles from "./item-files.module.css";
import { messages } from "./messages.ts";
import type { Origin } from "./own.ts";
import { fullPath, hasExtension, isPicture, nameOf } from "./paths.ts";
import { loadPicture, TooLarge } from "./picture-load.ts";
import { LoadedPicture, openViewer, PREVIEW, picturesOf, setPreview } from "./pictures.ts";

/** The most files looked up for one text: an agent's list of hundreds must not load them all. */
const FILES_MAX = 20;

const HOME = ["home"] as const;
type HeldFiles = Held<typeof Files, typeof HOME>;

/** The conversation whose files a text names: `null` if the person can't read it, `undefined` until that is known. */
export type FilesOrigin = Origin | null | undefined;

/** What the person can open where the conversation works. */
type Access =
	| { readonly kind: "waiting" }
	| { readonly kind: "none" }
	| {
			readonly kind: "ready";
			readonly files: HeldFiles;
			readonly session: SessionId;
			readonly machine: MachineId;
			readonly folder: string | undefined;
			readonly home: string | undefined;
	  };
const WAITING: Access = { kind: "waiting" };
const NONE: Access = { kind: "none" };

type Item = {
	readonly request: string;
	readonly access: Access;
	/** Whether there is a conversation to look in: only then is a place kept for a picture. */
	readonly looking: boolean;
	/** Takes one of the text's lookups; `undefined` if none is left. */
	readonly claim: () => (() => void) | undefined;
};
const ItemContext = createContext<Item | undefined>(undefined);

/** Where a block's previews go, below its words: `null` until it is on the page. */
const RowContext = createContext<Element | null | undefined>(undefined);

/** In a link's words, which already lead somewhere. */
export const InLink = createContext(false);

/** The conversation that asked for the item `shown`, or the one a given task names. */
export function useFilesOrigin(shown: RequestView | undefined, given?: Origin): FilesOrigin {
	const asked = shown?.conversation;
	const session = given?.session ?? asked?.session;
	const key = given?.conversation ?? asked?.key;
	const known = given !== undefined || shown !== undefined;
	return useMemo(() => {
		if (!known) return undefined;
		if (session === undefined || key === undefined || checkValue(ConversationKey, key) !== undefined) return null;
		// Checked just now: `checkValue` doesn't narrow.
		return { session, conversation: key as ConversationKey };
	}, [known, session, key]);
}

/** Gives the text in `children` its files. `named`: whether it names any; without, nothing is asked of the server. */
export function ItemFiles(props: {
	readonly request: string | undefined;
	readonly origin: FilesOrigin;
	readonly named: boolean;
	readonly children: ReactNode;
}) {
	const { request = "", origin, named, children } = props;
	const [read, setRead] = useState<Access>(WAITING);
	const claimed = useRef(0);
	const claim = useCallback(() => {
		if (claimed.current >= FILES_MAX) return undefined;
		claimed.current++;
		return () => {
			claimed.current--;
		};
	}, []);
	const access = origin === null ? NONE : origin === undefined ? WAITING : read;
	const looking = access !== NONE && origin !== undefined;
	const item = useMemo(
		() => (named ? { request, access, looking, claim } : undefined),
		[named, request, access, looking, claim],
	);
	return (
		<ItemContext value={item}>
			{children}
			{named && origin && (
				<Reader key={`${origin.session} ${origin.conversation}`} origin={origin} report={setRead} />
			)}
		</ItemContext>
	);
}

/** Finds where the conversation works, as the chat does, and holds that machine's files as the person. */
function Reader({ origin, report }: { readonly origin: Origin; readonly report: (access: Access) => void }) {
	const { session, conversation } = origin;
	const where = useConversationLocation(session, conversation);
	const devices = useThings(session, { kind: ThisDevice });
	const chosen = where.kind === "ready" ? where.chosen : undefined;
	const device = devices.kind === "ready" ? devices.rows.at(-1)?.thing : undefined;
	// Without a place of its own a conversation works on Pi Roam's own machine, in its home folder.
	const machine = chosen?.machine ?? (chosen === null ? (device as MachineId | undefined) : undefined);
	const folder = chosen?.folder;
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace: session, machine }, HOME);
	const files = hold.kind === "ready" ? hold.held : undefined;
	const homeRead = files?.data.home;
	const home = homeRead?.kind === "found" ? homeRead.home : undefined;
	const refused =
		where.kind === "unavailable" ||
		where.kind === "failed" ||
		(chosen === null && machine === undefined && devices.kind !== "loading") ||
		hold.kind === "unavailable" ||
		hold.kind === "failed";
	useEffect(() => {
		if (refused) report(NONE);
		else if (files === undefined || machine === undefined) report(WAITING);
		else report({ kind: "ready", files, session, machine, folder, home });
	}, [refused, files, machine, session, folder, home, report]);
	useEffect(() => () => report(WAITING), [report]);
	return null;
}

/** What a path names: a picture that shows, another file (`tooLarge`: a picture beyond the limit), or nothing. */
type Found =
	| { readonly kind: "picture"; readonly path: string; readonly loaded: LoadedPicture }
	| { readonly kind: "file"; readonly path: string; readonly tooLarge?: boolean }
	| { readonly kind: "none" };
const NOTHING: Found = { kind: "none" };
const pictureOf = (loaded: LoadedPicture): Found => ({ kind: "picture", path: loaded.path, loaded });

/** What `path` is on the machine, for this person. `last`: the picture it was a moment ago, if it was one. */
async function find(files: HeldFiles, path: string, last: LoadedPicture | undefined, context: Context): Promise<Found> {
	const entry = await files.plain.info({ path }, context);
	if (entry.kind !== "file") return NOTHING;
	const file = { kind: "file", path: entry.path } as const;
	if (!isPicture(entry.path)) return file;
	if (last?.path === entry.path && last.modified === entry.modified && last.size === entry.size)
		return pictureOf(last);
	try {
		const url = async () => (await files.plain.download({ path: entry.path, lasts: "once" }, context)).url;
		const picture = await loadPicture(entry.size, url, context);
		return picture === undefined ? file : pictureOf(new LoadedPicture(entry, picture));
	} catch (error) {
		if (error instanceof TooLarge) return { ...file, tooLarge: true };
		throw error;
	}
}

/** What `path` names now, for this person; `undefined` until that is known, or while it isn't looked up at all. */
function useFound(path: string): Found | undefined {
	const item = useContext(ItemContext);
	const access = item?.access ?? WAITING;
	const claim = item?.claim;
	const { last } = picturesOf(useHost());
	const key = `${item?.request} ${path}`;
	const [before, setBefore] = useState<Found>();
	const [found, setFound] = useState<Found>();
	const { overlap } = useAction(access.kind === "ready" ? access.files : undefined);
	// Drawn anew: the picture from a moment ago shows until the server has answered.
	useLayoutEffect(() => {
		const loaded = last.get(key);
		if (loaded === undefined || loaded.gone) return;
		const release = loaded.hold();
		setBefore(pictureOf(loaded));
		return () => {
			release();
			setBefore(undefined);
		};
	}, [last, key]);
	useEffect(() => {
		if (access.kind !== "ready") return;
		const full = fullPath(path, access.folder, access.home);
		if (full === undefined) return setFound(NOTHING);
		const release = claim?.();
		if (release === undefined) return;
		const ended = new AbortController();
		const kept = last.get(key);
		const usable = kept?.gone === false ? kept : undefined;
		let letGo = usable?.hold();
		void overlap((context) => find(access.files, full, usable, withAbortSignal(ended.signal, context))).then(
			(result) => {
				// Missing, refused, or not to be asked now: the path stays as text.
				const now = result.kind === "done" ? result.value : NOTHING;
				const loaded = now.kind === "picture" ? now.loaded : undefined;
				const hold = loaded?.hold();
				if (ended.signal.aborted) return hold?.();
				letGo?.();
				letGo = hold;
				if (loaded) last.set(key, loaded);
				else last.delete(key);
				setFound(now);
			},
		);
		return () => {
			ended.abort();
			release();
			letGo?.();
			setFound(undefined);
		};
	}, [access, path, claim, overlap, last, key]);
	return access.kind === "none" ? NOTHING : (found ?? before);
}

/**
 * The file `path`. `alt` is a picture's description, and then the picture stands here; a path in the words leaves its
 * short name here, and the picture goes below the words. `children`: the words of a link to it.
 */
export function NamedFile(props: { readonly path: string; readonly alt?: string; readonly children?: ReactNode }) {
	const { path, alt, children } = props;
	const { t } = useMessages(messages);
	const item = useContext(ItemContext);
	const row = useContext(RowContext);
	const host = useHost();
	const preview = useRef<HTMLButtonElement>(null);
	const found = useFound(path);
	const words = children ?? (alt || undefined);
	const written = <InlineCode>{path}</InlineCode>;
	const name = nameOf(path);
	if (children === undefined && isPicture(path) && found?.kind !== "file" && found?.kind !== "none" && item?.looking) {
		const picture = found?.kind === "picture" ? found : undefined;
		const open = () => preview.current && openViewer(host, preview.current);
		const shown = picture ? (
			<Preview button={preview} label={alt || name} onOpen={open} loaded={picture.loaded} request={item.request} />
		) : (
			<span aria-hidden="true" className={styles.loading} />
		);
		if (alt !== undefined) return shown;
		return (
			<>
				{picture ? (
					<button className={styles.name} onClick={open} title={path} type="button">
						{name}
					</button>
				) : (
					written
				)}
				{row === undefined ? shown : row && createPortal(shown, row)}
			</>
		);
	}
	const note = (text: string) => <span className={styles.note}> ({text})</span>;
	if (found?.kind === "file" || found?.kind === "picture")
		return (
			<>
				<FileLink path={found.path}>{words ?? written}</FileLink>
				{found.kind === "file" && found.tooLarge && note(t("pictureTooLarge"))}
			</>
		);
	return (
		<>
			{words}
			{words !== undefined && children === undefined && " "}
			{children === undefined && written}
			{/* `/settings` may be a page's address: only what is surely a file's name is said to be missing. */}
			{found?.kind === "none" && hasExtension(path) && note(t("fileUnavailable"))}
		</>
	);
}

function Preview(props: {
	readonly button: React.RefObject<HTMLButtonElement | null>;
	readonly request: string;
	readonly label: string;
	readonly loaded: LoadedPicture;
	readonly onOpen: () => void;
}) {
	const { button, request, label, loaded, onOpen } = props;
	const { t } = useMessages(messages);
	const { src, width, height } = loaded.picture;
	useLayoutEffect(() => {
		if (button.current) setPreview(button.current, { ...loaded.picture, alt: label, loaded });
	}, [button, label, loaded]);
	return (
		<button
			aria-haspopup="dialog"
			aria-label={t("pictureOpen", label)}
			className={styles.preview}
			{...{ [PREVIEW]: request }}
			onClick={onOpen}
			ref={button}
			title={label}
			type="button"
		>
			<img alt="" draggable={false} height={height} src={src} width={width} />
		</button>
	);
}

/** Opens a file as a path in the chat does: in the session's File pane, beside the chat where that already shows. */
function FileLink({ path, children }: { readonly path: string; readonly children: ReactNode }) {
	const access = useContext(ItemContext)?.access;
	const links = useLinks();
	const side = useSessionSide();
	if (access?.kind !== "ready") return children;
	const { session, machine } = access;
	const piece = ["~side", FilePane.part, machine, ...pathSegments(path)];
	const href = links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece });
	const open = (event: MouseEvent) => {
		if (side === undefined || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		side.open(FilePane, { machine, path }, { pending: true });
	};
	return (
		<Link href={href} onClick={open} title={path}>
			{children}
		</Link>
	);
}

/** A block of text, with the previews of the pictures its words name in a row at its end. */
export function WithRow({ children }: { readonly children: (row: ReactNode) => ReactNode }) {
	const [row, setRow] = useState<Element | null>(null);
	const named = useContext(ItemContext) !== undefined;
	return (
		<RowContext value={named ? row : undefined}>
			{children(named ? <span className={styles.row} ref={setRow} /> : null)}
		</RowContext>
	);
}
