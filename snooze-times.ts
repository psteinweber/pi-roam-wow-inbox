// When a snoozed item comes back, in the viewer's own time zone: vague on purpose, so that not everything is back at once.

import { type EpochMs, epochOf, epochPlus } from "@earendil-works/pi-roam/v1";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const HALF_HOUR_MS = 30 * MINUTE_MS;
/** What comes back must leave time to answer it. */
const LEAVES_MS = HOUR_MS;

export const SNOOZE_CHOICES = ["today", "tomorrow", "nextWeek", "nextMonth"] as const;
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number];

/** A stretch of time an item may come back in. */
export type Span = { readonly from: EpochMs; readonly to: EpochMs };

/** The latest an item may come back: before it expires, and on its due day at the latest. */
export function latestReturn(expiresAt: EpochMs, due: string | undefined): EpochMs {
	const end = due === undefined ? undefined : dayAt(due, 24);
	return end === undefined || end > expiresAt ? expiresAt : end;
}

/** When `choice` made at `now` may bring an item back, one span a day; none where that is past `latest`. */
export function spansOf(choice: SnoozeChoice, now: EpochMs, latest: EpochMs): readonly Span[] {
	const date = new Date(now);
	const [year, month, day] = [date.getFullYear(), date.getMonth(), date.getDate()];
	const spans: (Span | undefined)[] = [];
	if (choice === "today") spans.push(laterToday(now));
	else if (choice === "tomorrow") spans.push(morning(year, month, day + 1));
	else if (choice === "nextWeek") {
		const monday = day + ((8 - date.getDay()) % 7 || 7);
		spans.push(workday(year, month, monday), workday(year, month, monday + 1));
	} else
		for (let next = 1; spans.length < 3; next++) {
			const at = new Date(year, month + 1, next);
			const free = at.getDay() === 0 || at.getDay() === 6 || (at.getMonth() === 0 && next === 1);
			if (!free) spans.push(workday(year, month + 1, next));
		}
	return within(spans, now, latest);
}

/** The morning of `day` (`2026-12-31`); none when it is no day, over, or past `latest`. */
export function spansOn(day: string, now: EpochMs, latest: EpochMs): readonly Span[] {
	const [year = Number.NaN, month = 0, date = Number.NaN] = day.split("-").map(Number);
	return Number.isNaN(new Date(year, month - 1, date).getTime())
		? []
		: within([morning(year, month - 1, date)], now, latest);
}

/**
 * A time in `spans`, by chance, so that items snoozed together trickle back. Of a few it takes the one farthest from
 * `others`, the times at which other items come back.
 */
export function pickIn(spans: readonly Span[], others: readonly EpochMs[], random = Math.random): EpochMs | undefined {
	const total = spans.reduce((sum, { from, to }) => sum + to - from, 0);
	let best: { readonly at: EpochMs; readonly gap: number } | undefined;
	for (let turn = 0; turn < 8; turn++) {
		let left = random() * total;
		for (const { from, to } of spans) {
			if (left >= to - from) {
				left -= to - from;
				continue;
			}
			const at = epochPlus(from, Math.floor(left));
			const gap = Math.min(...others.map((other) => Math.abs(other - at)));
			if (best === undefined || gap > best.gap) best = { at, gap };
			break;
		}
	}
	return best?.at;
}

/** The day of `at`, as a date field takes it. */
export function dayOf(at: EpochMs): string {
	const date = new Date(at);
	const two = (part: number) => String(part).padStart(2, "0");
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** In two hours or a little more: within the working day, in the evening after it, and not at night. */
function laterToday(now: EpochMs): Span | undefined {
	const date = new Date(now);
	const at = (hour: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour).getTime();
	const from = Math.max(Math.ceil((now + 2 * HOUR_MS) / HALF_HOUR_MS) * HALF_HOUR_MS, at(9));
	const end = from <= at(17) ? at(18) : at(21);
	return from > at(20) ? undefined : span(from, Math.min(from + 3 * HALF_HOUR_MS, end));
}

/** The clock's hours, also over a change to summer or winter time. */
function morning(year: number, month: number, day: number): Span {
	return span(new Date(year, month, day, 8, 30).getTime(), new Date(year, month, day, 11).getTime());
}

function workday(year: number, month: number, day: number): Span {
	return span(new Date(year, month, day, 8, 30).getTime(), new Date(year, month, day, 16).getTime());
}

function span(from: number, to: number): Span {
	return { from: epochOf(from), to: epochOf(to) };
}

function within(spans: readonly (Span | undefined)[], now: EpochMs, latest: EpochMs): readonly Span[] {
	const last = latest - LEAVES_MS;
	return spans.flatMap((each) => {
		if (each === undefined) return [];
		const [from, to] = [Math.max(each.from, now), Math.min(each.to, last)];
		return from < to ? [span(from, to)] : [];
	});
}

function dayAt(day: string, hour: number): EpochMs | undefined {
	const [year = Number.NaN, month = 0, date] = day.split("-").map(Number);
	const at = new Date(year, month - 1, date, hour).getTime();
	return Number.isNaN(at) ? undefined : epochOf(at);
}
