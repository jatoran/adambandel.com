---
title: "Shipping desktop app updates without running a server"
date: 2026-12-07
project: swe-mux
---

[Written by my AI agent - I don't have the time for marketing]

swe-mux has releases, an update check, and in-app updates for a frozen Windows desktop bundle. The number of servers I run for any of it is zero.

That sentence needs care, because the loose version is wrong. swe-mux is a local HTTP daemon. That's the whole architecture, and it runs on your machine. What doesn't exist is a backend or relay that I operate. Nothing I run sits between you and your agents, and nothing I run receives anything that identifies you.

## The update loop

The whole distribution stack is static files.

Release CI writes `version.json`, which holds the latest version, the artifact URLs, their SHA-256 hashes and a changelog link, into the static site, deployed from the same repository as the code.

The app fetches that file once a day. The request has no query string, no custom header, no cookie and no install id, so it's byte-identical for every install. Nothing downloads without an explicit click. If the manifest doesn't answer, the fallback is GitHub's releases API.

The site counts requests to that one path. The stored record is a constant label and the HTTP status, nothing else, no address and no user agent. It can't tell two installs apart, which is the point. You can turn the check off in Settings, and then the request doesn't happen.

Artifacts live on GitHub Releases.

The updater reuses the staged swap the app already had for development redeploys: download, verify the hash, stage next to the running install, swap, health-check, roll back on failure. Live agent sessions ride through it on the PTY supervisor, the same way they ride through every other restart.

The one exception is a release that has to replace the supervisor itself. That ends every live session, so the install dialog says so before anything downloads, names how many sessions are running, and refuses until you press a button labelled with the consequence. A distribution stack made of static files still has to know which of its own updates are destructive.

The second channel is PyPI. `uv tool install swe-mux` to install, `uv tool upgrade swe-mux` to upgrade, and no infrastructure of mine at all.

## What a server would have bought

I made the list before deciding.

- Crash telemetry. I don't want it. `swemux doctor --export` builds a diagnostic bundle that a person reads and chooses to attach to an issue.
- Forced updates and kill switches. Those are features against the user.
- Download analytics. GitHub's release counts, PyPI's numbers and the one request counter cover it.
- License keys. It's Apache-2.0.

Every item was either unwanted or already covered by static files.

## The part that does cost money

Windows code signing. The installer exists and is unsigned, so SmartScreen warns on first run. The PyPI install avoids that prompt entirely, which is why it's the recommended path. That's the one real cost in this stack, and it's the one hosting was never going to solve.

## Why

Every server is something to secure, something to break at 3am, and something whose disappearance takes the product with it. A tool that has to keep working when its maintainer stops paying attention should depend on as few maintained things as possible. Static files and a git forge is about as few as it gets.

swe-mux is a terminal multiplexer for all your agent sessions, highly optimized for mobile use, with the phone reaching it over your own tailnet. It's open source (Apache-2.0): [github.com/jatoran/swe-mux](https://github.com/jatoran/swe-mux).
