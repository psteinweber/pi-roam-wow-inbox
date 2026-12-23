// The one counter behind the task numbers. A number is written down before it is handed out, so none comes twice, also
// across sessions and restarts. One whose task was refused is never used.

import {
	allow,
	constant,
	deny,
	type FacetHost,
	int,
	method,
	obj,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { TaskNumbers } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";

const Counter = wowInboxPlugin.table("counter", {
	version: 1,
	columns: { slot: str(), last: int() },
	key: ["slot"],
});
const SLOT = "tasks";

const NumberStore = wowInboxPlugin.local("number-store", {
	version: 1,
	params: {},
	members: { next: method(obj({}), int()) },
});

export function serveNumbers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(NumberStore, (_params, self) => {
		const counter = self.table(Counter);
		return {
			next: (_args, ctx) =>
				self.tx(async (tx) => {
					const next = ((await tx.get(counter, { slot: SLOT }))?.last ?? 0) + 1;
					tx.put(counter, { slot: SLOT, last: next });
					return next;
				}, ctx),
		};
	});
	host.serve(
		TaskNumbers,
		(_params, _principal, _admitted, self) => {
			const store = self.get(NumberStore, {});
			return { next: (_args, ctx) => store.next({}, ctx) };
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("wow-inbox: a session's worker only")),
		},
	);
}
