---
title: roadmap-graph
summary: A command-line tool that keeps a project's plan as a dependency graph in plain files, for coding agents to read and edit and people to look at
status: Active
date: 2026-10-31
started: 2026-10-31
updated: 2026-12-16
github: https://github.com/jatoran/roadmap-graph
type: cli
stack:
  - Python
tags:
  - ai
  - developer-tools
  - coding-agents
architecture:
  auth: none
  database: none, JSON files
  api: none
  realtime: none
  background: none
  cache: none
  search: in-process
---

## Overview

roadmap-graph keeps a project's plan as a dependency graph in a folder of plain files.
Each piece of work, request to someone else, decision, milestone and recurring chore is one small JSON file, and one command, `roadmap`, reads and changes them.
Coding agents are its main users.
For people it generates a text index and an HTML page.

## Screenshots

![An example plan with three lanes of work, and a decision that opens one branch or the other](/images/projects/roadmap-graph/flow.png)

## Problem

I wanted agents to have a clean, future-proof way of tracking tasks, jobs, blockers and the decisions they need from me, one that doesn't use up their context, and I wanted a good overview for myself.

## Approach

### States are worked out, never stored

A file holds what something is and what it needs.
Whether it is ready, blocked or waiting on someone is worked out every time from the graph and today's date, so there is no status to go stale.
`roadmap ready` ranks what can start now, by priority and then by how much each item unblocks.

### Every edit is checked first

A command changes a working copy, runs the whole check, and writes nothing if the change would add an error, such as a loop or a reference to something that doesn't exist.
Nothing is deleted.
A dropped item keeps its reason on record, and anything that still needed it shows up until someone deals with it.

### Decisions open and close branches

Work can belong to one answer of a decision.
Before the decision is made, `roadmap decisions` shows what each answer opens, what it closes, and what it would leave stuck.

### Several projects at once

A catalog on the machine lists every plan, so an agent can read one from anywhere, and an item in one plan can wait on an item in another.

## Outcomes

I keep my own project plans in it: about 2,200 items across 15 plans.
It is one Python package with no dependencies outside the standard library, apart from time-zone data on Windows, and it has 90 tests.

## Installing it

```
uv tool install git+https://github.com/jatoran/roadmap-graph
```

The repository also has a skill that teaches Claude Code and Codex to use it.

## Limits

It is a command over local files: no server, no syncing between machines beyond what Git does, and no comments, notifications or team features.
For a short to-do list it is too much.

MIT licensed.
