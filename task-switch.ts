// Gives the agents both task tools while the one switch "send" is on where they work.
//
// Pi Roam's own helper (`switchedTools`) wants a switch for each tool, and one more would change what is stored for every
// place that has switched the tools. Otherwise this does as it does, also checking a call again when it runs.

import { type FacetSelf, forbidden, until, withTicks } from "@earendil-works/pi-roam/v1";
import { againWhen, type CodeModeTool, managedPart, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { TaskToolsKind } from "./own.ts";
import { taskTool, updateTool } from "./task-tool.ts";

const TOOLS: readonly CodeModeTool[] = [taskTool(), updateTool()];

export function giveTaskTools(self: FacetSelf): void {
	let nearestNow: string | undefined;
	thingHarness(self, TaskToolsKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest && withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const { ref, thing } = nearest;
		const off = use.disabled.value;
		const tools = TOOLS.map((tool) => ({
			...tool,
			execute: async (...[args, api, context]: Parameters<CodeModeTool["execute"]>) => {
				// A link down for a moment says nothing about access.
				if (ref.state.value.kind === "loading") await until(ref.state, ({ kind }) => kind !== "loading", context);
				const now = ref.state.value.kind === "live" ? withTicks(ref, "use") : undefined;
				if (nearestNow !== thing || now === undefined) throw forbidden(`${tool.name} is no longer given here`);
				if (now.disabled.value.includes("send")) throw forbidden(`${tool.name} is switched off here`);
				return tool.execute(args, api, context);
			},
		}));
		return {
			tools: off.includes("send") ? [] : tools,
			...managedPart(off),
			again: againWhen([use.disabled], (disabled) => [...disabled].sort().join()),
		};
	});
}
