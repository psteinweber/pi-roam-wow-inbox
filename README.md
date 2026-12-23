# Wow Inbox

Tasks for people, and better questions, in the Inbox and in the chat card.

<img src="docs/inbox.png" alt="The Inbox with filters by type and project, and an urgent question at the top" width="664">

> **Experimental.** An unofficial plugin for [Pi Roam](https://github.com/earendil-works/pi), written by AI agents and tested on
> 1.10.0 and 1.11.0. It replaces Pi Roam's question form and finds places in its page by the markup, so an update of Pi Roam can break parts of it. Its server part runs with the server's full rights: read the code before you install it.

## Install

Add this source on Pi Roam's Plugins page:

```
git:github.com/psteinweber/pi-roam-wow-inbox
```

## Tasks

A task is something only a person can do. An agent sends one with `wow__inbox__tasks__send` and carries on; it never
waits. The tool asks for a title, a short context for someone who hasn't followed the session, the steps, and why a
person has to do it, and refuses a task without them. A due date is optional.

<img src="docs/task.png" alt="An opened task with its steps, a text to copy, and the buttons Snooze, Hand off to, Decline and Done" width="421">

- Its number is the one every Inbox item has (see below). A number can be missing, when a task was refused after it took one.
- **Done** and **Decline** tell the agent what was pressed, with your words and images, and then close the task. Declined
  means: closed, and not done.
  If the agent can't be told, the task stays open and says so.
- **Send text** appears at the text field once you wrote something or added an image. It sends that to the agent as a
  question or note, and the task stays open. The agent answers in the chat and is asked to update the task if your text
  changes something in it.
- **Hand off to…** opens one searchable list, which works with the keyboard and as a sheet on a phone:
  - **Back to** the session that asked: its agent does the task itself.
  - **People** who may answer tasks from that session. Your copy closes and says who has it; theirs keeps the number and
    the end date. Their result goes to the agent that first asked, also when they hand it on.
  - **Sessions** you may write to, the last active first. Your page sends the task there as a message from you: number,
    title, context, steps, due date and your note. Everyone in that session can read it. The agent that asked is told who
    has it, and the task closes as "Handed to" that session. If a step fails, the card says so and **Try again**
    finishes it without sending anything twice.
  - Images only go to the agent that asked.
- **Decline** in the Inbox list's own menu does the same, without words.
- **Snooze** works as for every Inbox item (see below), up to the due date.
- A task expires after 90 days, also while snoozed.
- **Updates**: an agent can change an open task its session sent, with `wow__inbox__tasks__update`. You see the new text
  under the same number, with "Updated" and a link to the version before it. That one is in History, marked "Replaced",
  with a link to the current task. Your snooze stays, and so does what you typed but hadn't sent. Nobody is alerted
  again. A task you gave or handed to someone else can't be updated.

## Numbers

- Every Inbox item of any type has a number, such as #17, quietly at the end of its title: in the list, in the opened item
  and on the card in the chat. There is one count for the whole Pi. No number comes twice, and an item keeps its number,
  for everyone who sees it and when it is given on.
- An item from before gets its number when someone first sees it while it is open. One that closed before that stays
  without a number in History.
- An agent that asks for something reads "Inbox number: #17" in the tool's result, so you can write "about #17". The
  messages this plugin sends to the agent name it too.
- If a number can't be read, the item shows without it and works as always.

## Snooze

<img src="docs/snooze.png" alt="The Snooze menu: later today, tomorrow, next week, next month or a date" width="421">

<img src="docs/snoozed.png" alt="The Snoozed tab with two items, each with its return time and Bring back now" width="664">

- Every open Inbox item can be snoozed: later today, tomorrow, next week, next month or a day you pick. The
  time is vague on purpose: items trickle back over the first hours of a morning or over a few days, not all at once. Questions and tasks have
  **Snooze** in their form; every other request has it below its own form once you open it in the Inbox.
- Never past the item's end. When that rules out some times, the menu says until when it can be snoozed. A question
  usually ends after 7 days, also while snoozed.
- Snoozed items wait in a **Snoozed** tab between "Waiting for me" and "History", each with its return time and **Bring
  back now**. The tab is there only while you have snoozed items. The number at "Waiting for me" then leaves them out.
- An item comes back by itself near the top, urgent ones first. Nothing rings again, and the agent isn't told. A snooze is
  yours alone: others who can answer the item still see it.

## Questions and other requests

<img src="docs/question.png" alt="A question with one choice selected and the context field filled in" width="421">

- A question with choices keeps its choices and gets a "Context (optional)" field below them.
- What you write goes to the asking conversation as a chat message from you, together with your choice, just before Pi
  Roam's own answer notice. It says that the notice can be ignored. Everyone who can read the session can read it.
- You can paste or drop up to 4 images into the context field (PNG, JPEG, GIF, WebP). They are uploaded when you submit,
  to the session's uploads folder, as files attached in the chat are. They stay there after the plugin is turned off.
- "None of these, see context" sends your context as the answer, then closes the question as declined, because Pi Roam
  accepts only the offered choices. The message tells the agent so.
- An open question whose reason starts with exactly "Urgent: " gets an "Urgent" label, also in the Inbox list, where it
  comes first. Beside the label, the reason shows without that word.
- Other requests (a sign-in, an admin approval, a thing to create) get a "Note to the agent" field in the Inbox, with
  images. The note goes to the asking conversation, and the request stays open. Its own form is unchanged.
- Markdown an agent writes in a question or a reason is drawn: links open, bold is bold, and a code block has a copy
  button. The Inbox list shows it as plain text. In the chat, this covers questions only.
- Buttons above the Inbox list filter it by type (questions, tasks, sign-ins and so on) and by project, also both at once.
  Each row shows once there are two types or two projects. They count and filter the tab you are in. The choice lasts until the page is loaded again. Urgent items
  the filter hides are counted there. The arrows in an opened item ignore the filter.
- Cmd+Enter (Ctrl+Enter on Windows and Linux) in a text field sends the answer or the note. On a task it sends
  only the text, and the task stays open.
- A question without choices has the same text field as before.
- If the context can't be sent, the answer isn't sent either, and the form says so.

## What it can access

- **In the browser**, as the signed-in person: it reads the item being answered to find its conversation, uploads added
  images for that conversation, and sends messages there. It never reads messages. To hand a task to a session, it lists the
  sessions the person has a role in and sends one message to the chosen one. For the tabs, the filter and to forget old
  snoozes it reads the person's own Inbox items.
- **On the server** it serves the task request type, the numbers of Inbox items (only of those the
  asking person or session may read), the switch for
  the agents' tool, what each task says and who it is for (kept so that it can be updated), and each person's snoozes, which only they can read or change. To give a task
  on, it looks up who may answer it, sends that person a copy in the asking session's name, and tells the asking
  conversation how it ended. It uses no network and no files. Like
  every plugin's server code, it runs with the server's full rights.
- **For agents** it adds two tools, `wow__inbox__tasks__send` and `wow__inbox__tasks__update`, in every session. The thing "Tasks for people" in Pi's
  Settings switches both off, for all of Pi or for one place. After any tool that asks a person for something, it adds the
  item's number to the result. It changes nothing else there.

## Limits

- Pi Roam's own Inbox counter still counts snoozed items.
- A task that was given on has no card in the chat, and the agent can't withdraw it.
- A task handed to a session is only a message there: no Inbox item, no end date, and nothing checks that it gets done.
  The agent there is asked to report back with its own message tool, which Pi Roam may refuse, for example to a session
  that takes only replies. It then tells the people in its own session.
- Pi Roam can't change a request, so an update sends a new one and closes the old one. For a moment both can show. Each
  update starts Pi Roam's 90 days anew, but only within 90 days of the first version, so a task ends after 180 days at
  the latest. A task sent to everyone in a session goes to whoever is in it at the update.
- A task from before updates existed can be updated once someone it was sent to opened it.
- A snooze moves to the new version when you next open the Inbox.
- An unfinished handover is remembered in the browser it was started in, not on your other devices.
- Tasks need this version or a newer one from now on: an older one can't read their new answer.
- The "Snoozed" tab loads the list further, 25 items at a time, until every snoozed item is there.
- On the cards of sign-ins, admin requests and things to create in the chat, the number shows only among your newest 100
  open and 100 closed Inbox items.
- The numbers on titles Pi Roam draws, the "Snoozed" tab, the order, the filter, the note, the "Urgent" label and the centred icons find their places in Pi Roam's page by its markup. If
  an update changes it, they are gone and every item shows in its usual place.
- Pi Roam has no official way to replace the question form. This plugin registers a second form for the built-in
  question type. Pi Roam uses the first by plugin folder name and logs that the form "is contributed twice". A Pi Roam
  update may change that.
- The Inbox list loads 25 questions at a time. An older urgent question moves up once it is loaded. The arrows in an
  opened question still go by date.
- While it is on, it draws every question. Its texts are in English and German only.
- If someone else answers in the moment between your context and your answer, the agent gets your choice and context
  although the question was settled by the other answer.

## Undo

Turn it off on the Plugins page. Pi Roam's own question form comes back and open questions stay answerable. The agents'
task tool is gone. Open tasks can't be answered meanwhile; they come back when it is on again, unless they expired. A
task being given on waits too, and goes on then. The numbers, the snoozes, the texts of tasks and closed tasks stay stored. Messages sent earlier stay in the chat.

## Develop

Needs Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

To take this page's pictures again, with invented projects on a throwaway server (they land in `/tmp/wow-shots`):

```sh
PI_ROAM_SHOTS=/tmp/wow-shots PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/google-chrome node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test test/screenshots.test.ts
```

## License

MIT, see `LICENSE`.
