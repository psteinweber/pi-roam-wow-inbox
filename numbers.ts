// The numbers of Inbox items, one counter for every type. A number is written down before it is handed out, so none comes
// twice, also across sessions and restarts.
//
// A task takes its number before it is raised and carries it in its input, which is the truth for it, also on a copy given
// to another person. Any other item gets its number the first time someone who may read it asks, by its request id.

import {
	allow,
	arr,
	bool,
	type Ctx,
	checkValue,
	constant,
	deny,
	type EpochMs,
	type FacetHost,
	int,
	isChordError,
	method,
	obj,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	SessionRequests,
	str,
} from "@earendil-works/pi-roam/v1";
import { InboxNumbers, NumberedItem, Task, type TaskInput, TaskNumbers } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";

const Counter = wowInboxPlugin.table("counter", {
	version: 1,
	columns: { slot: str(), last: int() },
	key: ["slot"],
});
/** The one count. Its name is from when only tasks had numbers. */
const SLOT = "tasks";

/** The numbers of all items but tasks. A row stays when its request is gone. */
const ItemNumbers = wowInboxPlugin.table("item-numbers", {
	version: 1,
	columns: { request: str<RequestId>(), number: int() },
	key: ["request"],
});

const NumberStore = wowInboxPlugin.local("number-store", {
	// 2: `of`.
	version: 2,
	params: {},
	members: {
		next: method(obj({}), int()),
		/** The items' numbers. One without gets the next if it is `open`, in the order given, and is left out otherwise. */
		of: method(obj({ items: arr(obj({ request: str<RequestId>(), open: bool() })) }), arr(NumberedItem)),
	},
});

export function serveNumbers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(NumberStore, (_params, self) => {
		const counter = self.table(Counter);
		const numbers = self.table(ItemNumbers);
		return {
			next: (_args, ctx) =>
				self.tx(async (tx) => {
					const next = ((await tx.get(counter, { slot: SLOT }))?.last ?? 0) + 1;
					tx.put(counter, { slot: SLOT, last: next });
					return next;
				}, ctx),
			of: ({ items }, ctx) =>
				self.tx(async (tx) => {
					const before = (await tx.get(counter, { slot: SLOT }))?.last ?? 0;
					let last = before;
					const found: NumberedItem[] = [];
					for (const { request, open } of items) {
						const known = (await tx.get(numbers, { request }))?.number;
						if (known === undefined && !open) continue;
						const number = known ?? ++last;
						if (known === undefined) tx.put(numbers, { request, number });
						found.push({ request, number });
					}
					if (last !== before) tx.put(counter, { slot: SLOT, last });
					return found;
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
	host.serve(
		InboxNumbers,
		(_params, principal, _admitted, self) => {
			const store = self.get(NumberStore, {});
			return {
				of: async ({ requests }, ctx) => {
					const read = await Promise.all([...new Set(requests)].map((request) => seen(request, principal, ctx)));
					const items = read.filter((item) => item !== undefined);
					const tasks = items.flatMap(({ request, number }) =>
						number === undefined ? [] : [{ request, number }],
					);
					const others = items
						.filter(({ task }) => !task)
						.sort((a, b) => a.raisedAt - b.raisedAt)
						.map(({ request, open }) => ({ request, open }));
					return others.length === 0 ? tasks : [...tasks, ...(await store.of({ items: others }, ctx))];
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker" || principal.kind === "person"
						? allow({})
						: deny("wow-inbox: a person or a session's worker only"),
				),
		},
	);
}

type Seen = {
	readonly request: RequestId;
	readonly raisedAt: EpochMs;
	readonly open: boolean;
	readonly task: boolean;
	/** A task's own number, where the caller may read its input. */
	readonly number?: number;
};

/** `request` as the caller of `ctx` may read it; `undefined` when they may not. */
async function seen(
	request: RequestId,
	principal: PiRoamPrincipal,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Seen | undefined> {
	try {
		if (principal.kind === "worker") {
			// It reads its own session's requests only, and not their input: a task's number is in the tool's answer.
			const row = await (await ctx.get(SessionRequests, { session: principal.session })).read({ request }, ctx);
			return { request, raisedAt: row.raisedAt, open: row.status === "open", task: row.type === Task.name };
		}
		const view = await (await ctx.get(Request, { request })).read?.({}, ctx);
		if (view === undefined) return undefined;
		const item = { request, raisedAt: view.raisedAt, open: view.outcome === null };
		if (view.type !== Task.name) return { ...item, task: false };
		if (checkValue(Task.input, view.input) !== undefined) return { ...item, task: true };
		// Checked just now: `checkValue` doesn't narrow.
		return { ...item, task: true, number: (view.input as TaskInput).number };
	} catch (error) {
		if (isChordError(error, "forbidden") || isChordError(error, "gone")) return undefined;
		throw error;
	}
}
