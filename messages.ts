// The texts people read. Some repeat the built-in question form's, which plugins can't import.

import { formatTime } from "@earendil-works/pi-roam/v1";
import { wowInboxPlugin } from "./plugin.ts";
import type { SnoozeChoice, Span } from "./snooze-times.ts";

const WHEN: Intl.DateTimeFormatOptions = {
	weekday: "short",
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
};
const DAY: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" };

const CLOCK = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
const DAY_AND_MONTH = { day: "numeric", month: "short" } as const;

/** A calendar day (`2026-12-31`) as `formatTime` takes it with `DAY`, the same in every time zone. */
const dayAt = (day: string) => `${day}T00:00:00Z`;

/** English dates: day before month for every reader, also where the browser's English is American. */
const english = {
	day: (at: number | string, zone: { readonly timeZone?: string } = {}) => {
		const part = (options: Intl.DateTimeFormatOptions) => formatTime(at, { ...options, ...zone });
		return `${part({ weekday: "short" })}, ${part({ day: "numeric" })} ${part({ month: "short" })}`;
	},
	when: (at: number) => `${english.day(at)}, ${formatTime(at, CLOCK)}`,
};

/** The parts of a snooze's time, in the reader's words. */
function whenOf(spans: readonly Span[]) {
	const [first, last] = [spans[0]?.from ?? 0, spans.at(-1)?.to ?? 0];
	return {
		from: formatTime(first, CLOCK),
		to: formatTime(last, CLOCK),
		one: spans.map(({ from }) => formatTime(from, { weekday: "short" })),
		first: new Date(first).getDate(),
		last: new Date(last).getDate(),
		month: formatTime(last, { month: "short" }),
		lastDay: formatTime(last, DAY_AND_MONTH),
	};
}

export const messages = wowInboxPlugin.messages({
	en: {
		title: "Question",
		task: "Task",
		done: "Done",
		handOff: "Hand off to…",
		handAgent: "The agent that asked",
		backTo: (session: string) => `Back to ${session}`,
		backToAgent: "Back to the agent",
		backHint: "It does the task itself",
		handPeople: "People",
		handPeopleImages: "People. They get your note, not the images",
		handPeopleFailed: "Couldn't load the people. Close this and try again.",
		handSessions: "Sessions. Everyone in the session can then read the task",
		handSessionsImages: "Sessions. Everyone in the session can then read the task. Images aren't passed on",
		handMore: (count: number) => `${count} more: type to find them`,
		handRefused: (session: string) => `You can't hand tasks to ${session}. Nothing was sent.`,
		handUnclear: (session: string) =>
			`It isn't clear whether ${session} got the task. Try again: it won't get it twice.`,
		handUnfinished: (session: string) =>
			`${session} has the task, but it couldn't be closed here. Try again: nothing is sent twice.`,
		tryAgain: "Try again",
		sendAlone: "Send text",
		sentAlone:
			"Sent. The task is still open. The answer comes in the session's chat, and the agent updates the task if something changes.",
		aloneFailed: "Couldn't send it. Your text is still here. Try again.",
		noteTooLong: "The note is too long to pass on: at most 4,000 characters.",
		givenBy: (name: string, note: string) => (note === "" ? `From ${name}` : `From ${name}: ${note}`),
		taskWords: "Note (optional)",
		taskFailed: "Couldn't tell the agent, so the task is still open. Try again.",
		noAccess: "You can't write to this agent. Clear your note to close the task without it.",
		taskNotClosed: "The agent was told, but the task couldn't be closed. Try again.",
		due: (day: string) => `Due ${english.day(dayAt(day), { timeZone: "UTC" })}`,
		updated: "Updated",
		previousVersion: "Previous version",
		replaced: "Replaced",
		replacedLong: "This is an earlier version of the task.",
		currentVersion: "Open the current one",
		jumped: "The task you had open was updated. This is another item.",
		settledDone: "Done.",
		settledBack: "Back with the agent.",
		settledGiven: (name: string) => `Given to ${name}.`,
		settledHanded: (name: string) => `Handed to ${name}.`,
		snooze: "Snooze",
		snoozeToday: "Later today",
		snoozeTomorrow: "Tomorrow",
		snoozeNextWeek: "Next week",
		snoozeNextMonth: "Next month",
		snoozeBack: (choice: SnoozeChoice, spans: readonly Span[]) => {
			const { from, to, one, first, last, month } = whenOf(spans);
			if (choice === "today") return `back ${from} to ${to}`;
			if (choice === "tomorrow") return "back in the morning";
			if (choice === "nextWeek") return `back ${one.join(" or ")}`;
			return first === last ? `back ${first} ${month}` : `back ${first} to ${last} ${month}`;
		},
		snoozeDate: "Pick a date",
		snoozeDateRefused: (at: number) => `Pick a later day, up to ${english.when(at)}.`,
		snoozeLimit: (at: number) => `At most until ${english.when(at)}`,
		snoozeFailed: "Couldn't snooze it. Try again.",
		cancel: "Cancel",
		backAt: (at: number) => `Back ${english.when(at)}`,
		bringBack: "Bring back now",
		inboxTabs: "Inbox",
		snoozed: "Snoozed",
		onlySnoozed: "Nothing is waiting for you. What you snoozed comes back by itself.",
		toolsTitle: "Tasks for people",
		toolsNote: "Agents can give people tasks, which wait in their Inbox.",
		toolsHidden: "Disabled here: agents here and below can't give people tasks.",
		toolSend: "Give people tasks and update them",
		urgent: "Urgent",
		fileUnavailable: "not available",
		pictureTooLarge: "too large for a preview",
		pictureOpen: (name: string) => `Show ${name} large`,
		pictureCount: (at: number, count: number) => `${at} of ${count}`,
		pictureClose: "Close",
		picturePrevious: "Previous picture",
		pictureNext: "Next picture",
		pictureZoom: "Zoom",
		pictureLarger: "Zoom in, up to real size",
		pictureSmaller: "Zoom out",
		pictureFit: "Fit to window",
		answer: "Your answer",
		context: "Context (optional)",
		contextRequired: "Context (required)",
		contextHint: "Paste or drop images here",
		addImages: "Add images",
		partAtWork: "Something is still being added to your text. Finish or discard it first.",
		unsent: "Not sent yet. Check your text, then press Submit.",
		unsentChoose: "Not sent yet. Your text is in the field: pick an answer, then press Submit.",
		removeImage: (name: string) => `Remove ${name}`,
		imagesRefused: "You can add up to 4 images: PNG, JPEG, GIF or WebP.",
		none: "None of these, see context",
		choose: 'Pick an answer. If none fits, pick "None of these, see context" and write your answer as context.',
		contextMissing: "Write your answer in the context field or add an image.",
		submit: "Submit",
		filterProjects: "Filter by project",
		filterAllProjects: "All projects",
		filterTypes: "Filter by type",
		filterAllTypes: "All types",
		typeQuestions: "Questions",
		typeTasks: "Tasks",
		typeSignIns: "Sign-ins",
		typeAccess: "Admin access",
		typeCreate: "To create",
		typeOther: "Other",
		filterNone: "No project",
		filterUrgent: (count: number) =>
			count === 1 ? "1 urgent item is hidden by the filter" : `${count} urgent items are hidden by the filter`,
		note: "Note to the agent",
		noteHint: "Everyone in the session can read it. Don't put passwords or keys here.",
		noteSend: "Send note",
		noteSent: "Note sent. The request is still open.",
		noteFailed: "Couldn't send your note. Try again.",
		submitting: "Submitting…",
		decline: "Decline",
		invalid: "Enter an answer of 1 to 4,000 characters or select one of the offered answers.",
		answerFailed: "Couldn't send your answer. Check the request and try again.",
		contextFailed: "Couldn't send your context, so your answer wasn't sent either. Try again.",
	},
	de: {
		title: "Frage",
		task: "Aufgabe",
		done: "Erledigt",
		handOff: "Übergeben an…",
		handAgent: "Der Agent, der gefragt hat",
		backTo: (session: string) => `Zurück an ${session}`,
		backToAgent: "Zurück an den Agenten",
		backHint: "Er macht die Aufgabe selbst",
		handPeople: "Personen",
		handPeopleImages: "Personen. Sie bekommen deine Notiz, nicht die Bilder",
		handPeopleFailed: "Die Personen konnten nicht geladen werden. Schließ das und versuche es erneut.",
		handSessions: "Sessions. Alle in der Session können die Aufgabe dann lesen",
		handSessionsImages: "Sessions. Alle in der Session können die Aufgabe dann lesen. Bilder gehen nicht mit",
		handMore: (count: number) => `${count} weitere: zum Finden tippen`,
		handRefused: (session: string) => `Du kannst ${session} keine Aufgaben übergeben. Es wurde nichts gesendet.`,
		handUnclear: (session: string) =>
			`Es ist unklar, ob ${session} die Aufgabe bekommen hat. Versuche es erneut: Sie kommt dort nicht doppelt an.`,
		handUnfinished: (session: string) =>
			`${session} hat die Aufgabe, aber sie konnte hier nicht geschlossen werden. Versuche es erneut: Nichts wird doppelt gesendet.`,
		tryAgain: "Erneut versuchen",
		sendAlone: "Text senden",
		sentAlone:
			"Gesendet. Die Aufgabe ist weiterhin offen. Die Antwort kommt im Chat der Session, und der Agent aktualisiert die Aufgabe, wenn sich etwas ändert.",
		aloneFailed: "Konnte nicht gesendet werden. Dein Text ist noch da. Versuche es erneut.",
		noteTooLong: "Die Notiz ist zu lang zum Weitergeben: höchstens 4.000 Zeichen.",
		givenBy: (name: string, note: string) => (note === "" ? `Von ${name}` : `Von ${name}: ${note}`),
		taskWords: "Notiz (optional)",
		taskFailed: "Der Agent konnte nicht informiert werden, die Aufgabe ist weiterhin offen. Versuche es erneut.",
		noAccess: "Du kannst diesem Agenten nicht schreiben. Lösch deine Notiz, um die Aufgabe ohne sie zu schließen.",
		taskNotClosed:
			"Der Agent wurde informiert, aber die Aufgabe konnte nicht geschlossen werden. Versuche es erneut.",
		due: (day: string) => `Fällig am ${formatTime(dayAt(day), DAY)}`,
		updated: "Aktualisiert",
		previousVersion: "Vorherige Version",
		replaced: "Ersetzt",
		replacedLong: "Das ist eine frühere Version der Aufgabe.",
		currentVersion: "Aktuelle öffnen",
		jumped: "Die Aufgabe, die du offen hattest, wurde aktualisiert. Das hier ist ein anderer Eintrag.",
		settledDone: "Erledigt.",
		settledBack: "Wieder beim Agenten.",
		settledGiven: (name: string) => `An ${name} übergeben.`,
		settledHanded: (name: string) => `An ${name} übergeben.`,
		snooze: "Zurückstellen",
		snoozeToday: "Später heute",
		snoozeTomorrow: "Morgen",
		snoozeNextWeek: "Nächste Woche",
		snoozeNextMonth: "Nächsten Monat",
		snoozeBack: (choice: SnoozeChoice, spans: readonly Span[]) => {
			const { from, to, one, first, last, lastDay } = whenOf(spans);
			if (choice === "today") return `${from} bis ${to}`;
			if (choice === "tomorrow") return "am Morgen";
			if (choice === "nextWeek") return one.join(" oder ");
			return first === last ? lastDay : `${first}. bis ${lastDay}`;
		},
		snoozeDate: "Datum wählen",
		snoozeDateRefused: (at: number) => `Wähle einen späteren Tag, höchstens ${formatTime(at, WHEN)}.`,
		snoozeLimit: (at: number) => `Höchstens bis ${formatTime(at, WHEN)}`,
		snoozeFailed: "Konnte nicht zurückgestellt werden. Versuche es erneut.",
		cancel: "Abbrechen",
		backAt: (at: number) => `Wieder da: ${formatTime(at, WHEN)}`,
		bringBack: "Jetzt zurückholen",
		inboxTabs: "Inbox",
		snoozed: "Zurückgestellt",
		onlySnoozed: "Nichts wartet auf dich. Zurückgestelltes kommt von selbst wieder.",
		toolsTitle: "Aufgaben für Personen",
		toolsNote: "Agenten können Personen Aufgaben geben, die in deren Inbox warten.",
		toolsHidden: "Hier deaktiviert: Agenten hier und darunter können Personen keine Aufgaben geben.",
		toolSend: "Personen Aufgaben geben und sie aktualisieren",
		urgent: "Dringend",
		fileUnavailable: "nicht verfügbar",
		pictureTooLarge: "zu groß für eine Vorschau",
		pictureOpen: (name: string) => `${name} groß zeigen`,
		pictureCount: (at: number, count: number) => `${at} von ${count}`,
		pictureClose: "Schließen",
		picturePrevious: "Vorheriges Bild",
		pictureNext: "Nächstes Bild",
		pictureZoom: "Zoom",
		pictureLarger: "Vergrößern, bis zur Originalgröße",
		pictureSmaller: "Verkleinern",
		pictureFit: "Ins Fenster einpassen",
		answer: "Deine Antwort",
		context: "Kontext (optional)",
		contextRequired: "Kontext (erforderlich)",
		contextHint: "Bilder hier einfügen oder ablegen",
		addImages: "Bilder hinzufügen",
		partAtWork: "Deinem Text wird noch etwas hinzugefügt. Beende oder verwirf das zuerst.",
		unsent: "Noch nicht gesendet. Prüfe deinen Text und drücke dann „Absenden“.",
		unsentChoose: "Noch nicht gesendet. Dein Text steht im Feld: Wähle eine Antwort und drücke dann „Absenden“.",
		removeImage: (name: string) => `${name} entfernen`,
		imagesRefused: "Du kannst bis zu 4 Bilder hinzufügen: PNG, JPEG, GIF oder WebP.",
		none: "Nichts davon, siehe Kontext",
		choose:
			'Wähle eine Antwort. Wenn keine passt, wähle "Nichts davon, siehe Kontext" und schreib deine Antwort in den Kontext.',
		contextMissing: "Schreib deine Antwort in das Kontextfeld oder füge ein Bild hinzu.",
		submit: "Absenden",
		filterProjects: "Nach Projekt filtern",
		filterAllProjects: "Alle Projekte",
		filterTypes: "Nach Art filtern",
		filterAllTypes: "Alle Arten",
		typeQuestions: "Fragen",
		typeTasks: "Aufgaben",
		typeSignIns: "Anmeldungen",
		typeAccess: "Admin-Zugriff",
		typeCreate: "Zu erstellen",
		typeOther: "Andere",
		filterNone: "Ohne Projekt",
		filterUrgent: (count: number) =>
			count === 1
				? "1 dringender Eintrag ist durch den Filter ausgeblendet"
				: `${count} dringende Einträge sind durch den Filter ausgeblendet`,
		note: "Notiz an den Agenten",
		noteHint: "Alle in der Session können sie lesen. Schreib hier keine Passwörter oder Schlüssel hinein.",
		noteSend: "Notiz senden",
		noteSent: "Notiz gesendet. Die Anfrage ist weiterhin offen.",
		noteFailed: "Deine Notiz konnte nicht gesendet werden. Versuche es erneut.",
		submitting: "Wird abgesendet…",
		decline: "Ablehnen",
		invalid: "Gib eine Antwort mit 1 bis 4.000 Zeichen ein oder wähle eine der angebotenen Antworten.",
		answerFailed: "Deine Antwort konnte nicht gesendet werden. Prüfe die Anfrage und versuche es erneut.",
		contextFailed:
			"Dein Kontext konnte nicht gesendet werden, deine Antwort wurde deshalb auch nicht gesendet. Versuche es erneut.",
	},
});
