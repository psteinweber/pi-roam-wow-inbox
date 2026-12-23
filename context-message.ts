// The message that carries a person's context to the agent. It arrives before Pi's own answer notice and can start the
// agent's turn, so it holds everything: the question, the choice and the context, and says the notice adds nothing.

/** An item's Inbox number, `null` while it isn't known: the message then goes without. */
type ItemNumber = number | null;

const numbered = (number: ItemNumber, words: string) => (number === null ? words : `#${number} ${words}`);

/** The message for `context`, written while answering `question` with `choice`. */
export function contextMessage(number: ItemNumber, question: string, choice: string, context: string): string {
	return [
		"This is the user's complete answer to the question below: their choice and the context they gave with it. You can " +
			"act on it now. Their choice will follow again separately as a question status update. That only confirms it, so " +
			"you can ignore it.",
		`Question: ${numbered(number, question)}`,
		`The user chose: ${choice}`,
		...said("Context from the user", context),
	].join("\n\n");
}

/** The message for `context` as the whole answer to `question`: none of the choices fit, and a decline follows. */
export function noneMessage(number: ItemNumber, question: string, context: string): string {
	return [
		"This is the user's answer to the question below. None of the offered choices fit, so they wrote their own answer. " +
			"The question is being closed as declined next: that only means that no offered choice was picked. Treat the " +
			"text below as their answer.",
		`Question: ${numbered(number, question)}`,
		...said("Answer from the user", context),
	].join("\n\n");
}

/** The message for a note on an open request that is no question: `what` it asks for and `why`, as the person saw them. */
export function noteMessage(number: ItemNumber, what: string, why: string, request: string, note: string): string {
	return [
		"This is a note from the user about the open request below. They have not approved, completed or declined it: it is " +
			"still open. Read the note and act on it. If the request should change because of it, withdraw it and make a new one.",
		`Request: ${numbered(number, what)}\nRequest id: ${request}${why === "" ? "" : `\nReason given: ${why}`}`,
		...said("Note from the user", note),
	].join("\n\n");
}

/** What starts the images after the message's text. */
export const IMAGES_LABEL = "\n\nImages from the user: ";

/** The line for `text`; none for images alone. */
function said(label: string, text: string): string[] {
	return text.trim() === "" ? [] : [`${label}: ${text.trim()}`];
}
