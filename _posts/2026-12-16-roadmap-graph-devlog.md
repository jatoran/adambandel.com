---
title: "roadmap-graph: project plans as dependency graphs, for coding agents"
date: 2026-12-16
project: roadmap-graph
---

I wanted to give my coding agents a clean, future-proof way to track tasks, jobs, blockers and the decisions they need from me. It had to be cheap on their context, and it had to give me a good overview too.

In a Markdown plan, every status is text that somebody typed, and nothing checks that it still agrees with the rest of the plan.

## What it is

roadmap-graph is a command-line tool that keeps a plan as a dependency graph, in a folder inside the project it belongs to. Every item is one small JSON file: a piece of work, a request to someone else, a decision, a milestone or a recurring chore. Agents read and change the plan through one command, `roadmap`. I get a page.

![An example plan with three lanes of work, and a decision that opens one branch or the other](/images/projects/roadmap-graph/flow.png)

I keep my plans in it, more than 2,000 items across 15 of them.

## States are worked out, not typed in

An item's file says what it is, what it needs, and whether it's planned, started, finished or dropped. Whether it can start, is blocked or is waiting on someone is worked out from the graph and today's date every time, so it can't go stale.

`roadmap ready` lists what can start now, by priority and then by how much each item unblocks. Priority carries backwards: mark a goal as first, and every step that leads to it moves up.

## Every edit is checked first

Every command makes its change on a copy, checks the whole plan, and writes nothing if the change would add an error. This is the example plan from the repo, where "Accounts and sync" waits on a decision nobody has made yet:

```
$ roadmap done W03 --evidence "shipped"
refused, nothing written:
ERROR   W03: is done but still needs Q01 (finish or drop those, or remove the need)
```

Nothing gets deleted either. A dropped item keeps its reason on record, and whatever still needed it is flagged until someone deals with it.

## Decisions

Work can belong to one answer of a decision, so I can see what each answer opens and closes before I pick one.

```
$ roadmap decisions
Q01    open             Where does it run?  [infra] | P1 via M01
       question: Rent a server, or use a managed platform?
       - server: Rent a server  -> turns on W04, W05; closes W06
       - managed: Use a managed platform  -> turns on W06; closes W04, W05
```

## What it costs in context

An agent starts with the overview and opens single items from there. The biggest plan I keep has about 1,000 items, 1.2 MB of JSON. Its overview is 100 lines, about 12 KB.

## Limits

It's a command over local files. There's no server, no syncing between machines beyond what Git does, and no comments, notifications or team features. It never looks at Git or any other system, so finished work stays open until someone marks it done. Editing the files by hand skips the check on every change, though `roadmap check` finds whatever that broke. For a short to-do list it's too much.

## Installing it

```
uv tool install git+https://github.com/jatoran/roadmap-graph
```

It needs Python 3.10 or newer. The example plan is in the repo, along with a skill that teaches Claude Code and Codex to use the command. It's MIT licensed: [github.com/jatoran/roadmap-graph](https://github.com/jatoran/roadmap-graph).

(My AI agent helped write this post.)
