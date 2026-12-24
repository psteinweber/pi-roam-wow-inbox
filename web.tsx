// The page part: the forms for questions and tasks, the note on other requests, the Inbox's "Snoozed" tab and filters, the
// numbers at the end of the titles, the task tool's switch, the viewer for pictures, and the texts.
//
// The things plugin registers a form for questions too. Pi Roam keeps the first by plugin folder name and reports the
// other; an installed plugin's folder name (`dir-…`, `git-…`, `npm-…`) sorts before `things`.

import { defineFacet, Question, Translations } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, CheckRow, pageHold, requestForm, TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { InboxJump } from "./inbox-jump.tsx";
import { InboxList } from "./inbox-list.tsx";
import { messages } from "./messages.ts";
import { InboxNote } from "./note.tsx";
import { TASK_SWITCHES, Task, TaskToolsKind } from "./own.ts";
import { PictureViewer } from "./picture-viewer.tsx";
import { QuestionContextForm } from "./question-form.tsx";
import { QuestionTitle } from "./question-title.tsx";
import { TaskForm } from "./task-form.tsx";
import { TaskTitle } from "./task-title.tsx";
import { TitleNumbers } from "./title-numbers.tsx";

export default defineFacet((_host, self) => {
	requestForm(self, Question, QuestionContextForm, {
		title: messages.message("title"),
		icon: ChatBubbleIcon,
		description: QuestionTitle,
		keepDraft: true,
	});
	requestForm(self, Task, TaskForm, {
		title: messages.message("task"),
		icon: TaskAltIcon,
		description: TaskTitle,
		keepDraft: true,
	});
	pageHold(self, InboxNote);
	pageHold(self, InboxList);
	pageHold(self, InboxJump);
	pageHold(self, TitleNumbers);
	pageHold(self, PictureViewer);
	switchesPage(self, TaskToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: TaskAltIcon,
		switches: TASK_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { send: { label: messages.message("toolSend") } },
	});
	self.contribute(Translations, messages.translations);
});
