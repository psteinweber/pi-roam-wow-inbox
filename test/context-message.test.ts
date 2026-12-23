// The context message is complete on its own, and says that the choice following it can be ignored.
import assert from "node:assert/strict";
import { it } from "node:test";
import { contextMessage } from "../context-message.ts";

it("holds the choice and the context, and says the choice follows again", () => {
	const message = contextMessage("Deploy now?", "Yes", "  Only to staging.\n");
	assert.match(message, /^This is the user's complete answer to the question below/);
	assert.match(message, /will follow again separately[^\n]*you can ignore it\./);
	assert.match(
		message,
		/\n\nQuestion: Deploy now\?\n\nThe user chose: Yes\n\nContext from the user: Only to staging\.$/,
	);
});
