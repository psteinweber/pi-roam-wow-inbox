# Wow Inbox

A decision inbox for [Pi Roam](https://github.com/earendil-works/pi). Your agents keep working and bring you only what needs
you: a decision, an answer or a task. You settle it in one place, without opening a chat.

<img src="docs/inbox.png" alt="The Inbox with filters by type and project, and an urgent question at the top" width="664">

- **Filter** by type and project.
- **Urgent** items come first.
- **Every item has a number**, so you can tell an agent "about #17".

## Tasks

When an agent needs something only you can do, it sends a task with the steps and the text to copy.

<img src="docs/task.png" alt="An opened task with its steps, a text to copy, and the buttons Snooze, Hand off to, Decline and Done" width="421">

- Press **Done** or **Decline**, and the agent gets your note and images.
- Ask something first with the arrow in the text box. The task stays open, and the agent can update it.
- **Hand off** a task to a person, to another session, or back to the agent.

## Answers with context

Pick a choice and add what the agent should know, or paste an image. If no choice fits, say so in your own words.

<img src="docs/question.png" alt="A question with one choice selected and the context field filled in" width="421">

## Snooze

Snooze anything until later today, tomorrow, next week or next month. Items trickle back at slightly different times, not
all at once.

<img src="docs/snooze.png" alt="The Snooze menu: later today, tomorrow, next week, next month or a date" width="421">

Until then they wait in their own tab.

<img src="docs/snoozed.png" alt="The Snoozed tab with two items, each with its return time and Bring back now" width="664">

## Install

Add this source on Pi Roam's Plugins page:

```
git:github.com/psteinweber/pi-roam-wow-inbox
```

To undo it, turn it off there. Open questions stay answerable; open tasks wait until it is on again.

## Before you install

This is an unofficial, experimental plugin, written by AI agents and tested on Pi Roam 1.10.0 and 1.11.0.

- Its server part runs with the server's full rights, like every plugin's. Read the code first.
- It replaces Pi Roam's question form and relies on the page's markup, so a Pi Roam update can break parts of it.
- Its texts are in English and German.

[How everything works in detail, what it can access, its limits, and how to develop it](docs/details.md)

## License

[MIT](LICENSE)
