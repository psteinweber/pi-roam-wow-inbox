// Replacing an open task by its new version. Pi Roam can't change a request once it is raised, so the new one is raised
// and then the old one is withdrawn: a failure in between leaves the old task, and never none.
//
// Run again for the same call after a restart, `raise` answers the same request, so the swap goes on where it stopped.

import { invalid, type RequestId } from "@earendil-works/pi-roam/v1";

export type Status = "open" | "resolved" | "declined" | "expired" | "closed";

export type SwapSteps = {
	/** Raises the new version once, however often it is called. */
	readonly raise: () => Promise<{ readonly request: RequestId; readonly status: Status }>;
	/** Remembers that `next` replaces the old one, or that it doesn't after all. */
	readonly link: (next: RequestId) => Promise<unknown>;
	readonly unlink: (next: RequestId) => Promise<unknown>;
	/** Closes an open request; how it stands then. */
	readonly withdraw: (request: RequestId) => Promise<Status>;
	readonly status: (request: RequestId) => Promise<Status>;
};

/** Replaces the open task `old`, and answers the new one's request. Throws with `old` as it was. */
export async function swapTask(old: RequestId, steps: SwapSteps): Promise<RequestId> {
	const { request: next, status } = await steps.raise();
	if (status === "closed" || status === "expired") {
		// This call was cut off while it took the new one back.
		await steps.unlink(next);
		throw invalid("args", "The update failed, and the task is as it was. Try again.");
	}
	try {
		await steps.link(next);
		const how = await steps.withdraw(old);
		// The person was faster: what they pressed counts.
		if (how !== "closed") throw invalid("args", `The person settled the task meanwhile (${how}). It wasn't changed.`);
	} catch (error) {
		// Withdrawn after all: taking back the new one too would leave no task.
		if ((await steps.status(old)) === "closed") return next;
		await steps.withdraw(next);
		await steps.unlink(next);
		throw error;
	}
	return next;
}
