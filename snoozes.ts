// The signed-in person's snoozes: read live, written one item at a time, and cleaned up once an item is closed.

import {
	type Context,
	type EpochMs,
	epochNow,
	invalid,
	isChordError,
	Request,
	type RequestId,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { useAction, useHeld, useHost } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Snooze, Snoozes } from "./own.ts";

const CURRENT = ["current"] as const;
const NONE: readonly Snooze[] = [];
/** The longest a browser timer runs. */
const TIMER_MAX = 2 ** 31 - 1;

/** The person's snoozes; `set` is absent until they are known, as it writes them all. */
export function useSnoozes() {
	const hold = useHeld(MyPreferences, { key: Snoozes.name }, CURRENT);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const current = held?.data.current;
	return useMemo(() => {
		// Another version: the server part is off or older, and would refuse a write.
		if (held === undefined || current === undefined || current.version !== Snoozes.version)
			return { snoozes: NONE, set: undefined, keep: undefined };
		const snoozes: readonly Snooze[] = readPreferenceValue(Snoozes, current);
		const write = (value: readonly Snooze[], ctx: Context) =>
			held.plain.set({ version: Snoozes.version, value: [...value] }, ctx);
		return {
			snoozes,
			/** Snoozes `request` until `until`; `undefined` forgets it. */
			set: async (request: RequestId, until: EpochMs | undefined, ctx: Context): Promise<void> => {
				const others = snoozes.filter((snooze) => snooze.request !== request);
				if (until === undefined && others.length === snoozes.length) return;
				await write(until === undefined ? others : [...others, { request, until }], ctx);
			},
			keep: async (requests: ReadonlySet<RequestId>, ctx: Context): Promise<void> => {
				await write(
					snoozes.filter((snooze) => requests.has(snooze.request)),
					ctx,
				);
			},
		};
	}, [held, current]);
}

/** How `request` stands: snoozed until a time still ahead (`asleep`), back from a snooze, or never snoozed. */
export function useSnooze(request: RequestId | undefined) {
	const { snoozes, set } = useSnoozes();
	const until = snoozes.find((snooze) => snooze.request === request)?.until;
	const asleep = useAhead(until);
	return { until, asleep, back: until !== undefined && !asleep, set };
}

/** The items snoozed now, whose time is still ahead; renews itself as each one's time comes. */
export function useAsleep(): ReadonlySet<string> {
	const { snoozes } = useSnoozes();
	const now = epochNow();
	const ahead = snoozes.filter(({ until }) => until > now);
	const next = ahead.reduce<EpochMs | undefined>(
		(first, { until }) => (first === undefined || until < first ? until : first),
		undefined,
	);
	useAhead(next);
	const key = ahead.map(({ request }) => request).join(" ");
	return useMemo(() => new Set(key.split(" ")), [key]);
}

/** Whether `at` is still ahead; renders again when it comes. */
function useAhead(at: EpochMs | undefined): boolean {
	const [, passed] = useState(0);
	const ahead = at !== undefined && at > epochNow();
	useEffect(() => {
		if (at === undefined) return;
		let timer: ReturnType<typeof setTimeout>;
		const wait = () => {
			const left = at - epochNow();
			if (left <= 0) passed((count) => count + 1);
			else timer = setTimeout(wait, Math.min(left, TIMER_MAX));
		};
		if (at > epochNow()) wait();
		return () => clearTimeout(timer);
	}, [at]);
	return ahead;
}

/**
 * Forgets the snoozes of items that are closed or no longer the person's. `waiting` is what waits for the person: only a
 * snooze of something else is looked at, once for each reading of the Inbox.
 */
export function useSnoozeCleanup(waiting: readonly { readonly request: string }[] | undefined): void {
	const host = useHost();
	const { snoozes, keep } = useSnoozes();
	const { overlap } = useAction();
	const looked = useRef<{ readonly at: unknown; readonly requests: Set<RequestId> }>(undefined);
	useEffect(() => {
		if (waiting === undefined || keep === undefined) return;
		if (looked.current?.at !== waiting) looked.current = { at: waiting, requests: new Set() };
		const { requests } = looked.current;
		const open = new Set(waiting.map(({ request }) => request));
		const missing = snoozes.filter(({ request }) => !open.has(request) && !requests.has(request));
		if (missing.length === 0) return;
		for (const { request } of missing) requests.add(request);
		void overlap(async (context) => {
			const still = await Promise.all(
				missing.map(({ request }) =>
					host
						.root(async (ctx) => {
							const read = (await ctx.get(Request, { request })).read;
							if (read === undefined) throw invalid("args", "wow-inbox: the request can't be read");
							return (await read({}, ctx)).outcome === null;
						}, context)
						.catch((error: unknown) => !isChordError(error, "forbidden") && !isChordError(error, "gone")),
				),
			);
			const closed = new Set(missing.filter((_, at) => !still[at]).map(({ request }) => request));
			if (closed.size === 0) return;
			await keep(new Set(snoozes.map(({ request }) => request).filter((request) => !closed.has(request))), context);
		});
	}, [waiting, snoozes, keep, overlap, host]);
}
