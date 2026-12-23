// Which project an Inbox item belongs to: the path of places above the session that asked, as the Inbox row shows it.

const SEPARATOR = " › ";
const ROOT = `Root${SEPARATOR}`;
const AGENT = "'s agent";

type Item = { readonly place: string; readonly asker: string };

/** The project's path; `""` for an item that belongs to none (asked at the root, or its place isn't visible). */
export function projectOf({ place, asker }: Item): string {
	const path = place.startsWith(ROOT) ? place.slice(ROOT.length) : place;
	if (path === "Root" || path === "Workspace") return "";
	const session = asker.endsWith(AGENT) ? asker.slice(0, -AGENT.length) : undefined;
	if (session === undefined) return path;
	if (path === session) return "";
	return path.endsWith(SEPARATOR + session) ? path.slice(0, -(SEPARATOR.length + session.length)) : path;
}

/** The projects of `items` by name; items of no project last. */
export function projectsOf(items: readonly { readonly project: string }[]): readonly string[] {
	return [...new Set(items.map(({ project }) => project))].sort(
		(a, b) => Number(a === "") - Number(b === "") || a.localeCompare(b),
	);
}

/** Each path's shortest name: its last folder, with as many folders above it as tell it from the others. */
export function shortNames(paths: readonly string[]): ReadonlyMap<string, string> {
	const name = (path: string, folders: number) => path.split(SEPARATOR).slice(-folders).join(SEPARATOR);
	return new Map(
		paths.map((path) => {
			const depth = path.split(SEPARATOR).length;
			let folders = 1;
			while (
				folders < depth &&
				paths.some((other) => other !== path && name(other, folders) === name(path, folders))
			)
				folders++;
			return [path, name(path, folders)];
		}),
	);
}
