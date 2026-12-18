---
title: swe-mux
summary: A terminal multiplexer for coding agents with high optimization for mobile use and development
started: 2026-07-12
updated: 2026-11-08
github: https://github.com/jatoran/swe-mux
demo: https://swemux.dev/demo/
stack:
  - Python
  - aiohttp
  - Preact
  - TypeScript
  - xterm.js
  - SQLite
  - WebView2
  - Tailscale
discussions:
  - name: "Hacker News"
    url: "https://news.ycombinator.com/item?id=49867905"
---

![Two projects and their sessions on the left, a Claude Code session in the middle, and the project's branches on the right, all from the demo](/images/projects/swe-mux/desktop.png)

swe-mux runs Claude Code, Codex, opencode, pi, oh-my-pi or any other shell in real terminals on your own machine.
The phone gets the same live sessions with the same features, installed from the browser as a web app over your own Tailscale network.

## Why I built it

I usually have several Codex and Claude sessions running across different projects.
I found the phone and project-notes experience in herdr, cmux and Orca lacking for how I work, so I built swe-mux.

Running several agents at once was never the hard part.
Finding the one sitting on a question was, and so was answering it away from the desk.

## What it does

- The same keys and controls work in Claude Code, Codex, opencode, pi and oh-my-pi: Shift+Enter for a new line, Ctrl+Backspace to delete a word, the same submit, the same paste (images too), and the same text selection and click-to-place-the-cursor.
- A compact sidebar lists every project and its sessions with each one's state: working, idle, or waiting on you and why.
- The phone has git diff review, files, notes, a row of extra keys, and a push notification when an agent needs a decision. It can also open a dev server running on the host.
- Hands-free voice control sends a message, interrupts an agent, reads the last reply aloud or starts a new agent. I use it while jogging and driving without looking at my phone.
- Every project gets a Markdown notes editor that renders as you type, and a selection from it can be sent to an agent.

![Three phone screens from the demo: the project list, a Claude Code session with the row of extra keys, and the branches of a project](/images/projects/swe-mux/phone.png)

It is the actual terminal, not a UI wrapped around an agent.
Start `claude` in a plain shell pane and that pane becomes an agent session.

## How it works

### Status from three signals

Status comes from the CLI's hooks, its transcript, and the terminal screen.
None of the three alone can tell "waiting on you" apart from "busy in the background", so they are weighed together.
That logic is tested against 71 recordings of real sessions.

### Restarts don't end sessions

A separate process owns the terminals, so the daemon, the server behind the app, can restart and the app can update underneath them.
My own daemon started 619 times in the 104 days its log covered up to 6 November.
A reboot, a power loss or that process dying still ends the live processes; what survives is the transcript and enough state to resume each agent.

### Agents land their own branches

Agents work in their own git worktrees.
A land queue merges trunk into a branch, runs the project's verification command, and fast-forwards trunk, one branch at a time.
A conflict or a failed check goes back to the agent that owns the branch.
Between Aug 21 and Sep 8 it landed 339 branches across three of my projects.

swe-mux itself was built largely with the agents it runs, working inside it.

## Limits

- Windows is where I use it every day and the only platform with a packaged desktop app. macOS and Linux run the daemon and use a browser. CI runs all three, and I've tested Linux myself, not macOS.
- The installer is unsigned, so SmartScreen warns. `uv tool install swe-mux` avoids that.
- There is no separate login. Your Tailscale network is the access control, so any device it admits gets a terminal on the machine.

There is no swe-mux account, no server of mine in the path, and no telemetry.
A once-a-day update check can be turned off.
