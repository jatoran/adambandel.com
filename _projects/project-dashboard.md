---
title: Project Dashboard
summary: A Windows project launcher where a hotkey brings up a search box and one shortcut opens a project in VS Code, a terminal or Claude Code
started: 2025-11-29
updated: 2026-11-16
github: https://github.com/jatoran/project-dashboard
stack:
  - Python
  - FastAPI
  - Next.js 16
  - React 19
  - TypeScript
  - CustomTkinter
  - Tailwind CSS
---

![The web dashboard with example projects, each card showing its path, its launch buttons and a dot that is green when the project's site is running](/images/projects/project-dashboard/dashboard.png)

`Win+Shift+W` brings up the search box over any application.
Alt+C opens the project you pick in VS Code, Alt+T in a terminal, and Ctrl+C in Claude Code.
The launchers and their keys are set in a JSON file, so any command-line tool can be added.

There is also a web dashboard for adding, editing and reordering projects.
Scanning a project picks up its framework and its documentation files.

## Why I built it

Opening a project usually means finding its folder, starting the editor, maybe opening a terminal, and checking whether its services are running.
Across many projects, that adds up.

## How it works

It runs in the system tray.
The search box is a native window that starts programs directly, without going through the web server.
Projects are stored in a JSON file, which is enough for a personal tool with fewer than 100 records.

## Problems and fixes

- Creating the search window on each key press was too slow. It is now created once, off-screen, and shown and hidden.
- Windows works hard to stop apps from taking focus. Focusing the search box reliably took two Windows API calls, `AttachThreadInput` and `SetForegroundWindow`.
- Large monorepos with deep `node_modules` folders made the scanner hang. Scans now stop after 10 seconds and only look in known subfolders.
