---
title: Continuity
summary: A Markdown notes editor for Windows that saves every keystroke to a local database, and the Rust editing engine under it
started: 2026-05-09
updated: 2026-10-12
github: https://github.com/jatoran/continuity
stack:
  - Rust
  - Win32
  - DirectWrite / Direct2D
  - SQLite
  - tree-sitter
  - WASM
---

![The editor on a note, with headings, checkboxes, a table, and a Rust code block rendered live](/images/projects/continuity/hero.png)

Every keystroke goes to a local SQLite database.
The database is the document, and writing a `.md` file is an export you can do whenever you want one.
A crash or a force-close loses nothing.

The editing engine under it is a separate Rust crate that knows nothing about where the text is stored.
The same engine runs in four places: the native app, a browser Web Component, a Python module, and a C ABI.

## Why I built it

Sublime Text has the speed, ephemerality, and crash-safety I want and doesn't do Markdown.
Obsidian does Markdown and also wants to be a knowledge graph with a plugin ecosystem and a startup time.
Neither one is the thing.

The engine is separate because the valuable part, the text handling and selections and undo and Markdown, was welded to an application that only runs on Windows.
None of that logic is Windows-specific.

## How it works

### Markdown renders as you type

Each line renders as it is completed, and the line under the caret shows its raw source.
There is no preview pane and no mode switch.

![Typing a note from empty, with each line rendering as it is finished](/images/projects/continuity/live-markdown.gif)

The rendering can hide, replace, or wrap parts of the source text.
It cannot add content.

### A crash loses nothing

Here the process is killed mid-sentence and relaunched.
The note, the open tab and the caret position all come back.
The tab is still marked unsaved, because the note was never written to a file.

![Killing the process mid-sentence and relaunching, with the note, tab and caret restored](/images/projects/continuity/crash-safety.gif)

### Speed limits are tests

The build fails if any of these slips:

- 8 ms from key press to screen, at p99
- 400 ms for typed text to reach the database, at p99
- 9 MiB for the stripped exe

Key press to pixel measured 3.4 ms on a release build in August 2026, and the exe was 8.55 MiB.

### The engine only does editing

It owns buffers, selections, edits, undo, and revisions.
It has no SQLite, no filesystem, no threads, and no window.

One shared set of tests runs against every binding, so when Python and the browser disagree about an edit, that's a failing test.

## Installing it

```
winget install Continuity.Continuity     # Windows desktop
cargo add continuity-engine              # Rust, crates.io
npm i @continuity-editor/editor          # Browser and Electron
```

Each GitHub release also has an MSI, a portable zip, a standalone exe, the Python wheel and the C DLL.

## Limits

- The desktop app is Windows-only and will stay Windows-only.
- It's not a code editor. Fenced blocks highlight, but it isn't an IDE.
- It's early, currently 0.4.13, and things break.
- Builds are unsigned, so installs show a SmartScreen warning.
- There is no hosted browser demo yet, and the Python wheel isn't on PyPI.

MIT licensed.
