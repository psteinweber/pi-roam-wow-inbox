// A task's title and number in its card, its full view and the Inbox list.

import type { TaskInput } from "./own.ts";
import { ItemTitle } from "./question-title.tsx";

export function TaskTitle({ input }: { readonly input: TaskInput }) {
	return <ItemTitle own={input.number} text={input.title} />;
}
