// The worker part: the agents' task tools, while their switch is on where they work, and the line that tells an agent the
// Inbox number of what it asked for.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { numberHook } from "./number-hook.ts";
import { TASK_SWITCHES, TaskToolsKind } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { giveTaskTools } from "./task-switch.ts";
import { TOOLS_DESCRIPTION } from "./task-tool.ts";

export default defineFacet((host, self) => {
	giveTaskTools(self);
	switchesTools(self, TaskToolsKind, {
		description: TOOLS_DESCRIPTION,
		names: TASK_SWITCHES,
		seed: "Tasks for people",
	});
	contribute(host, wowInboxPlugin.id("number-hook"), (own) => {
		own.contribute(HarnessPlugins, [defineExtension({ name: wowInboxPlugin.id("numbers"), hooks: [numberHook()] })]);
	});
});
