// A task's number and title in its card, its full view and the Inbox list.

import type { TaskInput } from "./own.ts";
import { ItemTitle } from "./question-title.tsx";
import styles from "./task-title.module.css";

export function TaskTitle({ input }: { readonly input: TaskInput }) {
	return (
		<>
			<span className={styles.number}>{`#${input.number} `}</span>
			<ItemTitle text={input.title} />
		</>
	);
}
