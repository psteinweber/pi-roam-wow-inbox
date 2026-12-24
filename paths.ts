// Which words of a text name a file, from their form alone. Nothing here asks whether it is there.

import { fileUrlPath, isFullPath, lastName, pathParts, resolvedPath } from "@earendil-works/pi-roam/v1";

/** The longest path Pi Roam's `Files` takes. */
const PATH_MAX = 4_096;

/** `https:`, `data:`, but no Windows drive (`C:\`). */
const SCHEME = /^[a-z][a-z0-9+.-]+:/i;

/** What a path in backticks doesn't hold: it is code then. */
const CODE = /[\s"'`<>()[\]{}*?|$;,=]/;

/** A line after a path: `:12`, `:12-20`, `#L12`. */
const LINE = /(?::\d+(?:[:-]\d+)?|#L\d+(?:-L?\d+)?)$/;

const EXTENSION = /[^\\/]\.[a-z][a-z0-9]{0,9}$/i;
const PICTURE = /[^\\/]\.(?:png|jpe?g|gif|webp)$/i;

/** Whether `path` is named as a picture that can show: no SVG, which is a document that can run scripts. */
export const isPicture = (path: string): boolean => PICTURE.test(path);

export const hasExtension = (path: string): boolean => EXTENSION.test(path);

/** The file an address in Markdown names (`![…](/tmp/a.png)`), or `undefined` for one that is no file's. */
export function pathOfAddress(address: string): string | undefined {
	const path = address.startsWith("file://")
		? pathOfUrl(address)
		: SCHEME.test(address)
			? undefined
			: unescaped(address);
	// `//host` and `\\host` are other machines.
	if (path === undefined || path === "" || path.length > PATH_MAX || /^(?:[\\/]{2}|[#?])|\0/.test(path))
		return undefined;
	return path;
}

/** The file that words in backticks name, or `undefined`: full, from the home folder, or relative with a `/` in it. */
export function pathOfCode(code: string): string | undefined {
	if (CODE.test(code)) return undefined;
	const path = pathOfAddress(code.replace(LINE, ""));
	if (path === undefined || /[\\/]$/.test(path)) return undefined;
	if (isFullPath(path)) return path;
	return /^~\//.test(path) || (/^[\w.-]+\//.test(path) && hasExtension(path)) ? path : undefined;
}

/** `path` in full, as the chat reads it: in the folder the conversation works in, or in the machine's home folder. */
export function fullPath(path: string, folder: string | undefined, home: string | undefined): string | undefined {
	if (path.startsWith("~"))
		return home !== undefined && path.startsWith("~/") ? resolvedPath(home, path.slice(2)) : undefined;
	if (isFullPath(path)) return resolvedPath(path, "");
	const from = folder ?? home;
	return from === undefined ? undefined : resolvedPath(from, path);
}

/** A path's last name, for people. */
export const nameOf = (path: string): string =>
	(pathParts(path) === undefined ? path.split("/").at(-1) : lastName(path)) || path;

function pathOfUrl(address: string): string | undefined {
	try {
		const url = new URL(address);
		return url.host === "" ? fileUrlPath(url) : undefined;
	} catch {
		return undefined;
	}
}

/** `%20` in an address is a space. */
function unescaped(address: string): string {
	try {
		return decodeURIComponent(address);
	} catch {
		return address;
	}
}
