// Which questions are urgent: the asking agent starts the reason ("why") with this exact prefix.

const URGENT_PREFIX = "Urgent: ";

/** Whether `why` marks its question as urgent. */
export function isUrgent(why: string): boolean {
	return why.startsWith(URGENT_PREFIX);
}

/** `why` as shown beside the "Urgent" label, which says the prefix already. */
export function besideLabel(why: string): string {
	return isUrgent(why) ? why.slice(URGENT_PREFIX.length) : why;
}
