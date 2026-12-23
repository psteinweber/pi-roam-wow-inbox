// What the asking conversation gets when a person presses a button on a task. It arrives before Pi Roam's own status
// update, which only says "resolved" or "declined", so it says everything.

import { agentTool, type RequestOutcome, type SessionId, Workspace } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { type TaskAnswer, type TaskInput, UPDATE_TASK } from "./own.ts";

export type TaskPress = "done" | "declined" | "back";

const PRESSED: Readonly<Record<TaskPress, string>> = {
	done: 'The user pressed "Done" on the task below: they did it. Carry on with what waited for it.',
	declined:
		"The user pressed \"Decline\" on the task below. It isn't done and they won't do it. Don't send it again. " +
		"Find another way, or leave out what depended on it.",
	back:
		"The user handed the task below back to you. It isn't done. Do it yourself if you can " +
		"and are allowed to. If you can't, say what is missing.",
};

const FOLLOWS = "A status update for this request follows separately. It only closes the task, so you can ignore it.";

/** The message for `press` on task `number`, with the person's own `words`. */
export function taskMessage(
	press: TaskPress,
	{ number, title }: { readonly number: number; readonly title: string },
	request: string,
	words: string,
): string {
	return [
		`${PRESSED[press]} ${FOLLOWS}`,
		`Task: #${number} ${title}\nRequest id: ${request}`,
		...(words.trim() === "" ? [] : [`From the user: ${words.trim()}`]),
	].join("\n\n");
}

/** The message for a task the person gives to `to`: it stays open, though a status update says "resolved". */
export function givenMessage(
	{ number, title }: { readonly number: number; readonly title: string },
	request: string,
	to: string,
	words: string,
): string {
	return [
		`The user is giving the task below to ${to}. It isn't done yet, and you don't need to do anything. A status update ` +
			'"resolved" for this request follows separately: it only closes the user\'s own copy, so you can ignore it. You get a ' +
			`message when ${to} has settled the task.`,
		`Task: #${number} ${title}\nRequest id: ${request}`,
		...(words.trim() === "" ? [] : [`From the user to ${to}: ${words.trim()}`]),
	].join("\n\n");
}

/** What the plugin tells the agent once `to`'s copy ended; `end` is missing when they could not be given one. */
export function givenNotice(
	{ number, title }: { readonly number: number; readonly title: string },
	request: string | undefined,
	to: string,
	end: RequestOutcome | undefined,
): string {
	const result = end?.kind === "resolved" ? (end.result as TaskAnswer) : undefined;
	const did = result?.did ?? end?.kind;
	const said =
		did === "done"
			? `${to} pressed "Done": the task is done.`
			: did === "back"
				? `${to} handed it back: the task isn't done and is back with you.`
				: did === "declined"
					? `${to} pressed "Decline": the task isn't done, and they won't do it. Don't send it to them again.`
					: did === "expired"
						? `${to} didn't settle it in time. The task isn't done and has expired.`
						: did === "handed"
							? `${to} handed it to the agent of the session "${result?.session?.name}"${session(result?.session?.session)}. It isn't done yet.`
							: `${to} could not be given the task. It isn't done, and nobody has it now.`;
	return [
		`Update on a task that was given to ${to}. ${said} If they also wrote to you, this only confirms it.`,
		`Task: #${number} ${title}${request === undefined ? "" : `\nRequest id: ${request}`}`,
	].join("\n\n");
}

const SEND = agentTool(MessagesKind.name, "send");
const WITHDRAW = agentTool(Workspace.name, "withdraw");
const session = (id: SessionId | undefined) => (id === undefined ? "" : ` (session id ${id})`);

type Named = { readonly session: SessionId; readonly name: string };

/** The message that gives another session's agent the task. What the asking agent wrote is quoted, apart from the person's own words. */
export function handoverMessage(
	{ number, title, context, steps, due }: TaskInput,
	{ asker, note, urgent }: { readonly asker: Named; readonly note: string; readonly urgent: boolean },
): string {
	const from = asker.name === "" ? "another session" : `the session "${asker.name}"`;
	return [
		`I'm handing you a task that the agent of ${from} had sent to me. Please do it if you can and are allowed to.`,
		"The quoted part was written by that agent, not by me. Weigh it as you would any request: check before you change, " +
			"delete, send or pay for anything, and ask me if something is unclear.",
		quoted(
			[
				`**Task #${number}: ${title}**${urgent ? " (marked urgent)" : ""}`,
				context,
				steps,
				...(due === undefined ? [] : [`Due: ${due}`]),
			].join("\n\n"),
		),
		...(note === "" ? [] : [`From me: ${note}`]),
		`When it is done, or if you can't do it, report the result to that agent with ${SEND}({ session: "${asker.session}", ` +
			`message }) and name task #${number}. If that is refused, tell me here instead.`,
	].join("\n\n");
}

const quoted = (text: string) =>
	text
		.split("\n")
		.map((line) => `> ${line}`.trimEnd())
		.join("\n");

/** What the asking agent hears about a task handed to another session. */
export function handedMessage(
	{ number, title }: { readonly number: number; readonly title: string },
	request: string,
	to: Named,
	words: string,
): string {
	return [
		`The user handed the task below to the agent of the session "${to.name}"${session(to.session)}. It isn't done yet: ` +
			'carry on with other work and don\'t send it again. A status update "resolved" for this request follows ' +
			"separately: it only closes the user's own copy, so you can ignore it.",
		`That agent was asked to report the result to you with ${SEND}, which can fail. If you need the result and hear ` +
			"nothing, ask that session, or the user.",
		`Task: #${number} ${title}\nRequest id: ${request}`,
		...(words === "" ? [] : [`From the user to that agent: ${words}`]),
	].join("\n\n");
}

/** Only words, on a task that stays open. One that was `given` on is out of the agent's reach. */
export function askMessage(
	{ number, title, given }: Pick<TaskInput, "number" | "title" | "given">,
	request: string,
	words: string,
): string {
	return [
		"This is a question or note from the user on the open task below. The task isn't done, and it stays open. " +
			"Answer them here. " +
			(given === undefined
				? "If what they wrote changes what the task says or how to do it, also update the task with " +
					`${UPDATE_TASK}: it keeps its number. If it is only a question that changes nothing, leave the task, but ` +
					"put an answer that helps with doing it into the task too. If the task is no longer needed, withdraw it " +
					`with ${WITHDRAW}. Don't send a new task for it.`
				: "The task was given to them by someone else, so you can't change or withdraw it. Don't send a new task for it."),
		`Task: #${number} ${title}\nRequest id: ${request}`,
		...(words.trim() === "" ? [] : [`From the user: ${words.trim()}`]),
	].join("\n\n");
}
