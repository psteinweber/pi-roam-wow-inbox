// How dates read: day before month in English, whatever the browser's English is, and German as Germans write it.
import { afterEach, it, mock } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import { Task } from "../own.ts";
import { card, closePage, page, request } from "./card.tsx";

afterEach(async () => {
	await closePage();
	mock.timers.reset();
});

const INPUT = {
	number: 12,
	title: "Renew the domain",
	context: "It runs out.",
	steps: "Press Renew",
	due: "2027-01-31",
};
const NOW = new Date(2026, 11, 23, 10, 15);
const DAYS_60 = 60 * 24 * 3_600_000;

for (const [language, due, back, snooze, month] of [
	["en-US", "Due Sun, 31 Jan", "Back Thu, 24 Dec, 09:05", "Snooze", "Next month back 4 to 6 Jan"],
	["en-GB", "Due Sun, 31 Jan", "Back Thu, 24 Dec, 09:05", "Snooze", "Next month back 4 to 6 Jan"],
	[
		"de",
		"Fällig am So., 31. Jan.",
		"Wieder da: Do., 24. Dez., 09:05",
		"Zurückstellen",
		"Nächsten Monat 4. bis 6. Jan.",
	],
] as const)
	it(`writes dates in ${language}`, async () => {
		mock.timers.enable({ apis: ["Date"], now: NOW });
		const task = { type: Task.name, input: INPUT, expiresIn: DAYS_60, language };
		await card(task);
		await page.screen.findByText(due);
		await page.user.click(await page.screen.findByRole("button", { name: snooze }));
		await page.screen.findByRole("menuitem", { name: month });
		await closePage();
		const until = epochOf(new Date(2026, 11, 24, 9, 5).getTime());
		await card({ ...task, snoozes: [{ request, until }] });
		await page.screen.findByText(back);
	});
