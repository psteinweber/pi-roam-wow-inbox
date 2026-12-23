// Presses the plugin makes itself on Pi Roam's page: they are no choice of the person's.

let pressing = false;

export function pressItself(control: HTMLElement | null | undefined): void {
	pressing = true;
	try {
		control?.click();
	} finally {
		pressing = false;
	}
}

/** Whether the event being handled comes from such a press. */
export const isOwnPress = (): boolean => pressing;
