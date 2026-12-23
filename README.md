# Wow Inbox

Tasks for people, and better questions, in the Inbox and in the chat card.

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

- Every task has a running number (#12) from one counter for the whole Pi. No number comes twice. One can be missing,
  when a task was refused after it took its number.
- **Done** and **I won't do this** tell the agent what was pressed, with your words and images, and then close the task.
  If the agent can't be told, the task stays open and says so.
- **Send text** appears at the text field once you wrote something or added an image. It sends that to the agent as a
  question or note, and the task stays open.
- **Hand off to…** opens one searchable list, which works with the keyboard and as a sheet on a phone:
  - **Back to** the session that asked: its agent does the task itself.
  - **People** who may answer tasks from that session. Your copy closes and says who has it; theirs keeps the number and
    the end date. Their result goes to the agent that first asked, also when they hand it on.
  - **Sessions** you may write to, the last active first. Your page sends the task there as a message from you: number,
    title, context, steps, due date and your note. Everyone in that session can read it. The agent that asked is told who
    has it, and the task closes as "Handed to" that session. If a step fails, the card says so and **Try again**
    finishes it without sending anything twice.
  - Images only go to the agent that asked.
- **Decline** in the Inbox list's own menu means "I won't do this", without words.
- **Snooze** works as for every Inbox item (see below), up to the due date.
- A task expires after 90 days, also while snoozed.

## Snooze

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

- A question with choices keeps its choices and gets a "Context (optional)" field below them.
- What you write goes to the asking conversation as a chat message from you, together with your choice, just before Pi
  Roam's own answer notice. It says that the notice can be ignored. Everyone who can read the session can read it.
- You can paste or drop up to 4 images into the context field (PNG, JPEG, GIF, WebP). They are uploaded when you submit,
  to the session's uploads folder, as files attached in the chat are. They stay there after the plugin is turned off.
- "None of these, see context" sends your context as the answer, then closes the question as declined, because Pi Roam
  accepts only the offered choices. The message tells the agent so.
- An open question whose reason starts with exactly "Urgent: " gets an "Urgent" label, also in the Inbox list, where it
  comes first.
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
- **On the server** it serves the task request type, the counter for the numbers (session workers only), the switch for
  the agents' tool, and each person's snoozes, which only they can read or change. To give a task
  on, it looks up who may answer it, sends that person a copy in the asking session's name, and tells the asking
  conversation how it ended. It uses no network and no files. Like
  every plugin's server code, it runs with the server's full rights.
- **For agents** it adds one tool, `wow__inbox__tasks__send`, in every session. The thing "Tasks for people" in Pi's
  Settings switches it off, for all of Pi or for one place.

## Limits

- Pi Roam's own Inbox counter still counts snoozed items.
- A task that was given on has no card in the chat, and the agent can't withdraw it.
- A task handed to a session is only a message there: no Inbox item, no end date, and nothing checks that it gets done.
  The agent there is asked to report back with its own message tool, which Pi Roam may refuse, for example to a session
  that takes only replies. It then tells the people in its own session.
- An unfinished handover is remembered in the browser it was started in, not on your other devices.
- Tasks need this version or a newer one from now on: an older one can't read their new answer.
- The "Snoozed" tab loads the list further, 25 items at a time, until every snoozed item is there.
- The "Snoozed" tab, the order, the filter, the note and the "Urgent" label find their places in Pi Roam's page by its markup. If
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
task being given on waits too, and goes on then. The counter, the snoozes and closed tasks stay stored. Messages sent earlier stay in the chat.

## Develop

Needs Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

## License

MIT, see `LICENSE`.
