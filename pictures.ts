// The pictures the page has loaded, each until nothing shows it any more.
//
// Pi Roam draws an item's title anew whenever it reads the Inbox again. So a picture stays for a moment after the last
// thing that showed it, and is there at once when it is drawn anew. The server is asked again all the same.

import { ImageViewer, type ImageViewerHandle, type ImageViewerItem } from "@earendil-works/elanor-react";
import type { Picture } from "./picture-load.ts";

const LINGER_MS = 3_000;

/** A loaded picture, and the file it was. */
export class LoadedPicture {
	readonly path: string;
	readonly modified: number;
	readonly size: number;
	readonly picture: Picture;
	#holds = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#gone = false;

	constructor(file: { readonly path: string; readonly modified: number; readonly size: number }, picture: Picture) {
		this.path = file.path;
		this.modified = file.modified;
		this.size = file.size;
		this.picture = picture;
	}

	/** Keeps it until the function answered is called. */
	hold(): () => void {
		clearTimeout(this.#timer);
		this.#holds++;
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			if (--this.#holds > 0) return;
			this.#timer = setTimeout(() => {
				this.#gone = true;
				URL.revokeObjectURL(this.picture.src);
			}, LINGER_MS);
		};
	}

	/** Whether its bytes were let go. */
	get gone(): boolean {
		return this.#gone;
	}
}

/** A picture in the viewer. */
export type Shown = ImageViewerItem & { readonly loaded: LoadedPicture };

type PagePictures = {
	readonly viewer: ImageViewerHandle<Shown>;
	/** By item and written path. */
	readonly last: Map<string, LoadedPicture>;
	/** Lets go what the viewer keeps while it is open: it can step to pictures whose previews are gone. */
	readonly keep: (pictures: readonly Shown[]) => void;
	readonly closed: () => void;
};
const pages = new WeakMap<object, PagePictures>();

export function picturesOf(host: object): PagePictures {
	let page = pages.get(host);
	if (page === undefined) {
		let releases: readonly (() => void)[] = [];
		const keep = (pictures: readonly Shown[]) => {
			const before = releases;
			releases = pictures.map(({ loaded }) => loaded.hold());
			for (const release of before) release();
		};
		page = { viewer: ImageViewer.createHandle<Shown>(), last: new Map(), keep, closed: () => keep([]) };
		pages.set(host, page);
	}
	return page;
}

/** Marks a preview, with its item's request as the value. */
export const PREVIEW = "data-wow-inbox-picture";

const previews = new WeakMap<Element, Shown>();
export const setPreview = (preview: Element, shown: Shown): void => void previews.set(preview, shown);

/**
 * Opens the viewer at `preview`, with the other pictures of its item in the page's order, each file once. They are found
 * on the page: an item's title and its form are apart in Pi Roam's page.
 */
export function openViewer(host: object, preview: Element): void {
	const pressed = previews.get(preview);
	if (pressed === undefined) return;
	const byPath = new Map<string, Shown>();
	for (const each of document.querySelectorAll(`[${PREVIEW}="${CSS.escape(preview.getAttribute(PREVIEW) ?? "")}"]`)) {
		const shown = previews.get(each);
		if (shown && !byPath.has(shown.loaded.path)) byPath.set(shown.loaded.path, shown);
	}
	byPath.set(pressed.loaded.path, pressed);
	const pictures = [...byPath.values()];
	const { viewer, keep } = picturesOf(host);
	keep(pictures);
	viewer.open({ pictures, index: pictures.indexOf(pressed) }, preview);
}
