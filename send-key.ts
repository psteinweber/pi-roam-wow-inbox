// Cmd+Enter (Ctrl+Enter elsewhere) in a text field sends, as its button does. Enter alone stays a new line.

import type { KeyboardEvent } from "react";

/** A text field's `onKeyDown` that calls `send`; not while an input method is composing a character. */
export function sendOnKey(send: () => void) {
	return (event: KeyboardEvent) => {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
		event.preventDefault();
		if (!event.repeat) send();
	};
}
