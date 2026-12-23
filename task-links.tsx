// The quiet line on a task that was updated, with a link to the version before it, and on one that was replaced, with a
// link to the current one. A version the person may not read has no link.

import { Link, Text } from "@earendil-works/elanor-react";
import type { Ctx, Principal, RequestId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { homePath, plugin, slotOf, useAction, useHost, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect } from "react";
import { messages } from "./messages.ts";
import { NUMBERS_MAX, type TaskVersion, TaskVersions } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import styles from "./task-form.module.css";

/** Each task's place among its versions, by request. */
const Versions = plugin(wowInboxPlugin.name).pageSlot<TaskVersion | null>("task-versions", { initial: null });

export function useVersion(request: string | undefined): TaskVersion | null {
	return usePageSlot(Versions, request ?? "")[0];
}

/** Reads the versions of the tasks `requests`, and again whenever they or `now` change. */
export function useReadVersions(requests: readonly string[], now?: unknown): void {
	const host = useHost();
	const { overlap } = useAction();
	const key = requests.join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: `now` only says when to read again.
	useEffect(() => {
		// Ids as Pi Roam wrote them on the page.
		const all = (key === "" ? [] : key.split(" ")) as RequestId[];
		if (all.length === 0) return;
		void overlap(async (context) => {
			for (let from = 0; from < all.length; from += NUMBERS_MAX) {
				const requests = all.slice(from, from + NUMBERS_MAX);
				const found = await host.root(
					async (ctx) => (await ctx.get(TaskVersions, {})).of({ requests }, ctx),
					context,
				);
				for (const version of found) slotOf(host, Versions, version.request).set(version);
			}
		});
	}, [key, now, host, overlap]);
}

/** The most versions before a task that are searched for what the person was writing. */
const DRAFTS_BACK = 20;

/** The nearest version before `request` for which `holds`, among the last ones the person may read. */
export async function versionBefore(
	request: RequestId,
	holds: (request: RequestId) => boolean,
	ctx: Ctx<Principal>,
): Promise<RequestId | undefined> {
	const versions = await ctx.get(TaskVersions, {});
	let at = request;
	for (let left = DRAFTS_BACK; left > 0; left--) {
		const [version] = await versions.of({ requests: [at] }, ctx);
		if (version?.previous === undefined) return undefined;
		at = version.previous;
		if (holds(at)) return at;
	}
	return undefined;
}

export function TaskLinks({ request }: { readonly request: RequestId }) {
	const { t } = useMessages(messages);
	const version = useVersion(request);
	if (version === null) return null;
	const { updated, replaced, previous, current } = version;
	if (!updated && !replaced) return null;
	return (
		<Text className={styles.quiet}>
			{replaced ? (
				<>
					{t("replacedLong")}
					{current && <ItemLink request={current}>{t("currentVersion")}</ItemLink>}
				</>
			) : (
				<>
					{t("updated")}
					{previous && <ItemLink request={previous}>{t("previousVersion")}</ItemLink>}
				</>
			)}
		</Text>
	);
}

/** A link to an item in the Inbox, open or closed. */
export function ItemLink({ request, children }: { readonly request: RequestId; readonly children: ReactNode }) {
	const href = homePath(["~inbox", request], CodingApp);
	return (
		<>
			{" · "}
			<Link href={href} variant="inherit">
				{children}
			</Link>
		</>
	);
}
