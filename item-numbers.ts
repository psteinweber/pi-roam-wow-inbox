// The items' numbers on the page. One never changes, so it is read once and kept for the page's life. One that can't be
// read is just not there: nothing waits for it.

import type { RequestId } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useAction, useHost, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { InboxNumbers, NUMBERS_MAX } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";

/** Each item's number, by request. */
const Numbers = plugin(wowInboxPlugin.name).pageSlot<number | null>("numbers", { initial: null });

/** `request`'s number once something on the page has read it. */
export function useNumber(request: string | undefined): number | null {
	return usePageSlot(Numbers, request ?? "")[0];
}

/** Reads the numbers of `requests` that aren't known yet, whenever other requests are given. */
export function useReadNumbers(requests: readonly string[]): void {
	const host = useHost();
	const { overlap } = useAction();
	const key = [...new Set(requests)].join(" ");
	useEffect(() => {
		// Ids as Pi Roam wrote them on the page.
		const ids = (key === "" ? [] : key.split(" ")) as RequestId[];
		const missing = ids.filter((id) => slotOf(host, Numbers, id).read() === null);
		if (missing.length === 0) return;
		void overlap(async (context) => {
			for (let from = 0; from < missing.length; from += NUMBERS_MAX) {
				const requests = missing.slice(from, from + NUMBERS_MAX);
				const found = await host.root(
					async (ctx) => (await ctx.get(InboxNumbers, {})).of({ requests }, ctx),
					context,
				);
				for (const { request, number } of found) slotOf(host, Numbers, request).set(number);
			}
		});
	}, [key, host, overlap]);
}
