// A picture's bytes from the address Pi Roam gave for them, checked before they show.

import type { Context } from "@earendil-works/pi-roam/v1";

/** The largest file, and the most pixels, of a picture shown as a preview. */
export const BYTES_MAX = 10 * 1024 * 1024;
export const PIXELS_MAX = 64_000_000;

export type Picture = { readonly src: string; readonly width: number; readonly height: number };

/** The picture is over a limit. */
export class TooLarge extends Error {}

/**
 * The picture of `size` bytes behind `url`, as a blob address to revoke; `undefined` if the bytes are no PNG, JPEG, GIF
 * or WebP, whatever the file's name says.
 */
export async function loadPicture(
	size: number,
	url: () => Promise<string>,
	context: Context,
): Promise<Picture | undefined> {
	if (size > BYTES_MAX) throw new TooLarge();
	const response = await fetch(await url(), { signal: context.abortSignal ?? null });
	if (!response.ok) throw new Error("wow-inbox: a picture couldn't be read");
	const bytes = await limited(response);
	const type = typeOf(bytes);
	if (type === undefined) return undefined;
	const src = URL.createObjectURL(new Blob([bytes], { type }));
	try {
		const { width, height } = await sizeOf(src);
		if (width * height > PIXELS_MAX) throw new TooLarge();
		return { src, width, height };
	} catch (error) {
		URL.revokeObjectURL(src);
		if (error instanceof TooLarge) throw error;
		return undefined;
	}
}

/** The answer's bytes; the file may have grown since its size was read. */
async function limited(response: Response): Promise<Uint8Array<ArrayBuffer>> {
	const chunks: Uint8Array[] = [];
	let length = 0;
	const reader = response.body?.getReader();
	for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
		length += read.value.length;
		if (length > BYTES_MAX) {
			await reader?.cancel();
			throw new TooLarge();
		}
		chunks.push(read.value);
	}
	const bytes = new Uint8Array(length);
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.length;
	}
	return bytes;
}

/** The picture type the first bytes say. */
export function typeOf(bytes: Uint8Array): string | undefined {
	const start = String.fromCharCode(...bytes.subarray(0, 12));
	if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
	if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
	if (/^GIF8[79]a/.test(start)) return "image/gif";
	return /^RIFF[\s\S]{4}WEBP/.test(start) ? "image/webp" : undefined;
}

/** Read from the picture's head, before its pixels are decoded. */
function sizeOf(src: string): Promise<{ readonly width: number; readonly height: number }> {
	return new Promise((done, failed) => {
		const image = new Image();
		image.onload = () => done({ width: image.naturalWidth, height: image.naturalHeight });
		image.onerror = () => failed(new Error("wow-inbox: no picture"));
		image.src = src;
	});
}
