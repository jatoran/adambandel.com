---
title: Task Windows
summary: A task manager that schedules work into 3-day windows instead of single days, with a point budget for each window
started: 2025-11-20
updated: 2025-11-30
stack:
  - TypeScript
  - Next.js 16
  - React 19
  - Zustand
  - TailwindCSS
  - dnd-kit
---

![Three overlapping windows with their tasks and point budgets, a calendar showing which days are heaviest, and the inbox below it](/images/projects/task-windows/windows.png)

A new window starts every day and covers that day and the next two, so a task goes into a three-day span instead of onto one date.
Tasks that take longer can span several windows.
Each window has a point budget, and a bar shows how much of it is already committed.

## Why I built it

Calendar-style task managers make you put every task on a specific day.
A task that doesn't fit neatly into one day slips to the next, and gets rescheduled again and again.
Most of them also have no sense of capacity, so it's easy to overcommit without noticing until you burn out.

## How it works

- Everything moves by drag and drop. Holding Shift, Ctrl or Alt during a drag sets a task's points, context or project instead of moving it, which keeps those controls off the screen.
- A task that spans several windows shows as a faded copy in each later one. The copies are drawn from the one stored task.
- Capacity is also added up over three windows in a row, so a heavy stretch shows even when no single window looks overloaded.
- The day changes at 4 AM Central time instead of midnight, so late work counts toward the day before.
- Edits show immediately and roll back if the save fails.

The data is a JSON file.
It started on SQLite, but the driver compiled on Linux wouldn't load on Windows.
