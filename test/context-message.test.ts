// The context message is complete on its own, and says that the choice following it can be ignored.
import assert from "node:assert/strict";
import { it } from "node:test";
import { contextMessage, noneMessage, noteMessage } from "../context-message.ts";

it("holds the choice and the context, and says the choice follows again", () => {
	const message = contextMessage(null, "Deploy now?", "Yes", "  Only to staging.\n");
	assert.match(message, /^This is the user's complete answer to the question below/);
	assert.match(message, /will follow again separately[^\n]*you can ignore it\./);
	assert.match(
		message,
		/\n\nQuestion: Deploy now\?\n\nThe user chose: Yes\n\nContext from the user: Only to staging\.$/,
	);
});

it("names the item's Inbox number once it is known", () => {
	assert.match(contextMessage(17, "Deploy now?", "Yes", "x"), /\n\nQuestion: #17 Deploy now\?\n/);
	assert.match(noneMessage(17, "Deploy now?", "x"), /\n\nQuestion: #17 Deploy now\?\n/);
	assert.match(noteMessage(17, "Sign in", "", "r1", "x"), /\n\nRequest: #17 Sign in\nRequest id: r1\n/);
	assert.match(noteMessage(null, "Sign in", "", "r1", "x"), /\n\nRequest: Sign in\n/);
});
