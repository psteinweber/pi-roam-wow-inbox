// The images added to a question's context: kept in the page until the answer is sent, then uploaded through the same
// `attach` parts as the session composer's files. Nothing is uploaded for an image that is removed again.

import { IconButton, Stack } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue, Request, type RequestId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { CloseIcon, useAction, useHost, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type Attach, type AttachReport, ComposerParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import styles from "./images.module.css";
import { messages } from "./messages.ts";
import type { Origin } from "./own.ts";

/** How many images one message's agent reads (the mentions plugin's limit per input). */
export const IMAGES_MAX = 4;

/** The image types every model provider takes. */
const TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

type MentionSent = Exclude<SendPart, string>;

/** One added image; `landed` once it was uploaded, so a retry doesn't upload it again. */
export type AddedImage = { readonly id: number; readonly file: File; landed?: MentionSent };

type Store = {
	readonly of: (request: RequestId) => readonly AddedImage[];
	readonly set: (request: RequestId, images: readonly AddedImage[]) => void;
	readonly subscribe: (changed: () => void) => () => void;
};

const NONE: readonly AddedImage[] = [];

/** Each page host's added images: files can't be in a page slot, and a form's own state ends with the form. */
const stores = new WeakMap<object, Store>();

function storeOf(host: object): Store {
	let store = stores.get(host);
	if (store === undefined) {
		const byRequest = new Map<RequestId, readonly AddedImage[]>();
		const listeners = new Set<() => void>();
		store = {
			of: (request) => byRequest.get(request) ?? NONE,
			set: (request, images) => {
				if (images.length === 0) byRequest.delete(request);
				else byRequest.set(request, images);
				for (const changed of listeners) changed();
			},
			subscribe: (changed) => {
				listeners.add(changed);
				return () => listeners.delete(changed);
			},
		};
		stores.set(host, store);
	}
	return store;
}

export const hasImages = (host: object, request: RequestId): boolean => storeOf(host).of(request).length > 0;

/** Moves the images added to `from` to `to`, which has none. */
export function moveImages(host: object, from: RequestId, to: RequestId): void {
	const store = storeOf(host);
	const images = store.of(from);
	if (images.length === 0 || store.of(to).length > 0) return;
	store.set(to, images);
	store.set(from, NONE);
}

/** The images added while answering `request`; `add` answers whether it took every file. */
export function useImages(request: RequestId) {
	const store = storeOf(useHost());
	const images = useSyncExternalStore(store.subscribe, () => store.of(request));
	return useMemo(
		() => ({
			images,
			add: (files: readonly File[]): boolean => {
				const now = store.of(request);
				const taken = files.filter((file) => TYPES.has(file.type)).slice(0, IMAGES_MAX - now.length);
				const from = (now.at(-1)?.id ?? 0) + 1;
				if (taken.length > 0) store.set(request, [...now, ...taken.map((file, at) => ({ id: from + at, file }))]);
				return taken.length === files.length;
			},
			remove: (id: number) =>
				store.set(
					request,
					store.of(request).filter((image) => image.id !== id),
				),
			clear: () => store.set(request, NONE),
		}),
		[images, store, request],
	);
}

/** The image files a paste or a drop carries. A paste that also has plain text (a spreadsheet's) stays a text paste. */
export function imageFiles(data: DataTransfer): readonly File[] {
	if (data.getData("text/plain") !== "") return [];
	return [...data.files].filter((file) => file.type.startsWith("image/"));
}

/** Uploads what hasn't landed yet, in order; throws at the first that fails. */
export async function uploadImages(images: readonly AddedImage[], attach: Attach): Promise<readonly MentionSent[]> {
	const sent: MentionSent[] = [];
	for (const image of images) {
		if (image.landed === undefined) {
			const result = await attach.upload(image.file, () => {}, new AbortController().signal);
			if (result.kind === "failed") throw new Error("wow-inbox: an image didn't upload");
			const { type, subject, label } = result.mention;
			image.landed = { kind: "mention", type, subject: subject as JsonValue, label };
		}
		sent.push(image.landed);
	}
	return sent;
}

/** The added images, each with its preview and a button removing it. */
export function ImageRow(props: {
	readonly images: readonly AddedImage[];
	readonly disabled: boolean;
	readonly remove: (id: number) => void;
}) {
	return (
		<Stack direction="row" gap="small" wrap="wrap">
			{props.images.map((image) => (
				<ImagePreview disabled={props.disabled} image={image} key={image.id} remove={props.remove} />
			))}
		</Stack>
	);
}

function ImagePreview(props: {
	readonly image: AddedImage;
	readonly disabled: boolean;
	readonly remove: (id: number) => void;
}) {
	const { image, disabled, remove } = props;
	const { t } = useMessages(messages);
	const { file } = image;
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		const made = URL.createObjectURL(file);
		setUrl(made);
		return () => URL.revokeObjectURL(made);
	}, [file]);
	return (
		<span className={styles.image}>
			<img alt={file.name} className={styles.preview} src={url} />
			<IconButton
				aria-label={t("removeImage", file.name)}
				disabled={disabled}
				onClick={() => remove(image.id)}
				type="button"
			>
				<CloseIcon />
			</IconButton>
		</span>
	);
}

/**
 * Finds out how files upload where the conversation that asked `request` works, and reports it. Rendered only while
 * there are images: it holds the conversation's machine.
 */
export function ImageUploads(props: {
	readonly request: RequestId;
	/** The conversation, for a request that names it. */
	readonly origin?: Origin | undefined;
	readonly report: (report: AttachReport) => void;
}) {
	const { request, origin, report } = props;
	const host = useHost();
	const parts = useRegistry(ComposerParts);
	const { overlap } = useAction();
	const [asking, setWhere] = useState<MentionWhere>();
	const session = origin?.session;
	const conversation = origin?.conversation;
	const where = useMemo(
		() => (session === undefined ? asking : { workspace: session, session, conversation }),
		[session, conversation, asking],
	);
	useEffect(() => {
		if (session !== undefined) return;
		let current = true;
		void overlap((context) =>
			host.root(async (ctx) => (await ctx.get(Request, { request })).read?.({}, ctx), context),
		).then((read) => {
			if (!current) return;
			const asked = read.kind === "done" ? read.value?.conversation : undefined;
			if (asked === undefined || checkValue(ConversationKey, asked.key) !== undefined)
				report({ kind: "none", why: "" });
			else
				setWhere({
					workspace: asked.session,
					session: asked.session,
					// Checked just now: `checkValue` doesn't narrow.
					conversation: asked.key as ConversationKey,
				});
		});
		return () => {
			current = false;
		};
	}, [host, overlap, request, report, session]);
	if (where === undefined) return null;
	return [...(parts?.values() ?? [])].map(({ value }) =>
		value.slot === "attach" ? <value.component key={value.part} report={report} where={where} /> : null,
	);
}

/** What `ImageUploads` reported: the first part that attaches is kept. */
export function useAttachReport() {
	const [report, setReport] = useState<AttachReport>({ kind: "loading" });
	const onReport = useCallback(
		(next: AttachReport) =>
			setReport((before) => (next.kind === "attach" || before.kind !== "attach" ? next : before)),
		[],
	);
	return [report, onReport] as const;
}
