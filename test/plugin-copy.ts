// The plugin's own files in a temporary folder, for a test server to load. It refuses the repository itself: the
// built-in plugins it runs lie in the repository's `node_modules`, and plugins never lie inside one another.

import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LEFT_OUT = new Set(["node_modules", ".git", "test"]);

export type PluginCopy = { readonly dir: string; refresh(): Promise<void>; remove(): Promise<void> };

export async function pluginCopy(before?: (own: string) => string): Promise<PluginCopy> {
	const parent = await mkdtemp(join(tmpdir(), "wow-inbox-test-"));
	const dir = join(parent, "wow-inbox");
	const refresh = () => cp(ROOT, dir, { recursive: true, filter: (from) => !LEFT_OUT.has(basename(from)) });
	await refresh();
	if (before !== undefined) {
		const own = join(dir, "own.ts");
		await writeFile(own, before(await readFile(own, "utf8")));
	}
	return { dir, refresh, remove: () => rm(parent, { recursive: true, force: true }) };
}
