// The worker part: the agents' task tool, while its switch is on where they work.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { TASK_SWITCHES, TaskToolsKind } from "./own.ts";
import { TOOLS_DESCRIPTION, taskTool } from "./task-tool.ts";

export default defineFacet((_host, self) => {
	switchedTools(self, TaskToolsKind, [taskTool()]);
	switchesTools(self, TaskToolsKind, {
		description: TOOLS_DESCRIPTION,
		names: TASK_SWITCHES,
		seed: "Tasks for people",
	});
});
