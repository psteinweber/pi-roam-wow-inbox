// Every item waiting for the person, from Pi Roam's own Inbox object, all pages of it.

import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type ItemType, itemTypeOf } from "./item-types.ts";
import { projectOf } from "./projects.ts";
import { isUrgent } from "./urgent.ts";

export type Item = {
	readonly request: string;
	readonly type: ItemType;
	readonly project: string;
	readonly urgent: boolean;
};

/** Read again whenever the Inbox changes; the last ones meanwhile. `undefined` until the first read. */
export function useItems(): readonly Item[] | undefined {
	const hold = useHeld(RequestInbox, {}, ["revision"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [items, setItems] = useState<readonly Item[]>();
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const rows: RequestView[] = [];
			let after: RequestView["request"] | undefined;
			do {
				const page = await held.plain.actionablePage(
					{ limit: 100, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				rows.push(...page.rows);
				after = page.next;
			} while (after !== undefined && current);
			return rows;
		}).then((read) => {
			// A failed read keeps the last items; without any, the whole list shows as Pi Roam draws it.
			if (current && read.kind === "done")
				setItems(
					read.value.map((row) => ({
						request: row.request,
						type: itemTypeOf(row.type),
						project: projectOf(row),
						urgent: isUrgent(row.why),
					})),
				);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return items;
}
