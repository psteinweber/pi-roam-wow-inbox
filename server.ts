// The server part: the task request and its updates, the items' numbers, the agents' tool switch, and the preference that holds snoozes.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { serveGiving } from "./giving.ts";
import { serveNumbers } from "./numbers.ts";
import { Snoozes, TASK_SWITCHES, Task, TaskToolsKind } from "./own.ts";
import { wowInboxPlugin } from "./plugin.ts";
import { serveTaskVersions } from "./task-versions.ts";

const Switches = wowInboxPlugin.thingValue(TaskToolsKind, "switches", switchesValue(TASK_SWITCHES));

export default defineFacet((host, self) => {
	serveRequestTypes(self, [Task]);
	self.contribute(Preferences, [Snoozes]);
	serveToolSwitches(host, TaskToolsKind, TASK_SWITCHES, Switches);
	serveNumbers(host);
	serveGiving(host);
	serveTaskVersions(host);
});
