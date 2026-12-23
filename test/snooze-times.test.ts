// When snoozed items come back, in a time zone with summer time.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import { dayOf, latestReturn, pickIn, type SnoozeChoice, type Span, spansOf, spansOn } from "../snooze-times.ts";

process.env.TZ = "Europe/Berlin";
const at = (local: string) => epochOf(new Date(local).getTime());
const local = (time: EpochMs) => new Date(time).toString().slice(0, 21);
const shown = (spans: readonly Span[]) => spans.map(({ from, to }) => `${local(from)} - ${local(to).slice(16)}`);
const FAR = at("2030-01-01T00:00");
const spans = (choice: SnoozeChoice, now: string, latest = FAR) => shown(spansOf(choice, at(now), latest));

it("comes back later today by day, in the evening after work, and not at night", () => {
	assert.deepEqual(spans("today", "2026-12-23T10:15"), ["Wed Dec 23 2026 12:30 - 14:00"]);
	assert.deepEqual(spans("today", "2026-12-23T04:00"), ["Wed Dec 23 2026 09:00 - 10:30"]);
	assert.deepEqual(spans("today", "2026-12-23T14:50"), ["Wed Dec 23 2026 17:00 - 18:00"]);
	assert.deepEqual(spans("today", "2026-12-23T16:00"), ["Wed Dec 23 2026 18:00 - 19:30"]);
	assert.deepEqual(spans("today", "2026-12-23T18:00"), ["Wed Dec 23 2026 20:00 - 21:00"]);
	assert.deepEqual(spans("today", "2026-12-23T18:01"), []);
});

it("comes back tomorrow morning, early next week, or on the first working days of next month", () => {
	const now = "2026-12-23T10:15";
	assert.deepEqual(spans("tomorrow", now), ["Thu Dec 24 2026 08:30 - 11:00"]);
	assert.deepEqual(spans("nextWeek", now), ["Mon Dec 28 2026 08:30 - 16:00", "Tue Dec 29 2026 08:30 - 16:00"]);
	assert.deepEqual(spans("nextMonth", now), [
		"Mon Jan 04 2027 08:30 - 16:00",
		"Tue Jan 05 2027 08:30 - 16:00",
		"Wed Jan 06 2027 08:30 - 16:00",
	]);
	assert.match(spans("nextWeek", "2027-03-29T08:00")[0] ?? "", /^Mon Apr 05/, "never today");
	assert.match(spans("nextMonth", "2027-01-31T12:00")[0] ?? "", /^Mon Feb 01/, "February isn't skipped");
	assert.deepEqual(spans("tomorrow", "2027-03-27T15:30"), ["Sun Mar 28 2027 08:30 - 11:00"], "summer time starts");
});

it("comes back by the due day, and with an hour left before the item is gone", () => {
	const now = at("2027-05-10T12:00");
	const latest = latestReturn(FAR, "2027-05-12");
	assert.equal(local(latest), "Thu May 13 2027 00:00");
	assert.deepEqual(shown(spansOf("nextWeek", now, latest)), []);
	assert.deepEqual(shown(spansOn("2027-05-12", now, latest)), ["Wed May 12 2027 08:30 - 11:00"]);
	assert.deepEqual(spansOn("2027-05-13", now, latest), []);
	for (const day of ["2027-05-10", "2027-05-09", "", "soon"]) assert.deepEqual(spansOn(day, now, FAR), [], day);
	assert.equal(latestReturn(at("2027-05-11T00:00"), "2027-05-12"), at("2027-05-11T00:00"));
	assert.equal(dayOf(now), "2027-05-10");
	assert.deepEqual(spans("nextWeek", "2026-12-23T10:15", at("2026-12-28T11:00")), ["Mon Dec 28 2026 08:30 - 10:00"]);
});

it("spreads what is snoozed together over all of the time, away from each other", () => {
	const week = spansOf("nextWeek", at("2026-12-23T10:15"), FAR);
	const times: EpochMs[] = [];
	for (let item = 0; item < 40; item++) {
		const time = pickIn(week, times);
		assert.ok(time !== undefined && week.some(({ from, to }) => time >= from && time < to));
		times.push(time);
	}
	assert.equal(new Set(times.map((time) => new Date(time).getDay())).size, 2, "Monday and Tuesday");
	assert.ok(new Set(times.map((time) => new Date(time).getHours())).size > 4);
	assert.equal(pickIn([], []), undefined);
	const draws = [0.5, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
	const [monday] = week;
	assert.ok(monday);
	const middle = epochOf((monday.from + monday.to) / 2);
	assert.ok(
		(pickIn([monday], [middle], () => draws.shift() ?? 0.5) ?? 0) > middle,
		"not where one comes back already",
	);
});
