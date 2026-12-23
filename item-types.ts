// The kinds of Inbox items the filter tells apart, by the request types' names. Another plugin's type is "other".

const TYPES = {
	"pi.things.question": "question",
	"wow.inbox.task": "task",
	"pi.mcp.sign-in": "signIn",
	"pi.things.elevation": "access",
	"pi.things.role": "access",
	"pi.things.thing": "create",
} as const;

/** In the order the filter shows them. */
export const ITEM_TYPES = ["question", "task", "signIn", "access", "create", "other"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export function itemTypeOf(request: string): ItemType {
	return Object.hasOwn(TYPES, request) ? TYPES[request as keyof typeof TYPES] : "other";
}
