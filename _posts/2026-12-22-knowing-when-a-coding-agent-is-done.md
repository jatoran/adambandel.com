---
title: Knowing when an AI coding agent is actually done
date: 2026-12-22
project: swe-mux
---

Every tool that runs more than one coding agent has to answer one question all the time: is this agent working, finished, waiting for me, or stuck? Get it wrong one way and you interrupt an agent mid-task. Get it wrong the other way and an agent sits on a permission prompt for as long as you don't look, while the screen says it's working. Notifications, prompt queues and automatic delivery all inherit that answer, so a wrong status quietly breaks every one of them.

It sounds like a solved problem. It isn't.

## The terminal lies

The obvious approach is reading the terminal: a spinner means working, a prompt means ready. It fails constantly.

- TUIs redraw the whole screen, and a repaint isn't activity.
- A parallel batch of tool calls can repaint as idle while work is still running.
- A finished agent and an agent waiting on an approval dialog can look identical.
- Idle isn't input-ready. A startup dialog reads as idle and eats the prompt you send it.

Any single source produces confident garbage. What works is layered. swe-mux reads every layer it can get: the CLI's hooks, its transcript, its own state files where it publishes them, the process tree, and the terminal. Each state names the evidence that's allowed to set it. A turn boundary has to be proven, by a transcript record, a Stop hook or something equivalent. The terminal isn't allowed to invent work at all, outside two narrow rules.

## The corpus

The thing that made it reliable was boring. Every time detection failed on a real session, that session became a test case.

There are about 80 of them now, replayed in CI on every change. The names read like an incident log: compaction mid-turn, a crash mid-turn, idle versus permission versus elicitation, a parallel tool batch repainting as idle, a long tool call that must never be cut off, background tasks finishing after the turn ended. A change that fixes today's bug and re-breaks last month's fails the build. A capture pipeline scrubs a misbehaving session's transcript, removing prompts, tool output and terminal bytes, and turns it into a new fixture.

I wouldn't build detection without one. Without a corpus every refactor is a guess.

## Every transition is written down

Each state change goes to a ledger with what changed, which layer said so, and whether it was proven or inferred. When a session shows the wrong status, the investigation isn't staring at code. It's reading the ledger, finding the transition that was wrong, capturing the session, adding it to the corpus and fixing the layer.

## What trustworthy is allowed to mean

It doesn't mean right. With five sources there are moments when they disagree and moments when none of them can say anything. The design goal isn't to get rid of those moments. It's to make them conservative instead of confident.

Ambiguous or missing evidence keeps the previous state, never a guessed active one. A transition from a source that isn't allowed to produce it still applies, because refusing could strand the session, but it's recorded as a contract violation and counted. The corpus asserts zero of them, and a health alarm fires on any at runtime. What would otherwise be an invisible bug becomes a number someone can watch.

That matters most for alerts, where it's easy to overclaim. Three rules decide whether an idle session is worth interrupting you for. A turn that ended while background work is still running doesn't alert, because the agent will pick itself back up. A session settling after startup doesn't alert, because nothing about it means it wants you. And "ready" has to hold for a moment before it's believed. That's a lot better than a spinner. It still isn't "only when an agent genuinely needs a human", and I'm not going to claim a precision the state machine has an unknown branch for.

## What it pays for

Once status is conservative and its evidence is written down, other things can be built on it. A prompt queue that delivers when the agent is ready, not just quiet. Watches that report "settled" rather than guessing, and that never report bare idle as finished, because idle with background work running and actually done look the same and mean the opposite.

None of that works on top of a status you can't trust.

swe-mux is a terminal multiplexer for coding agents with high optimization for mobile use, and this status is what its sidebar shows for every session, on the desk and on the phone. It's open source (Apache-2.0): [github.com/jatoran/swe-mux](https://github.com/jatoran/swe-mux).
