---
title: Code Context Builder
summary: A desktop app for picking files from a codebase and copying them as one formatted prompt for a chat model, with token counts
started: 2025-05-06
updated: 2025-08-15
github: https://github.com/jatoran/code_context_builder
stack:
  - TypeScript
  - React
  - Rust
  - Tauri
  - SQLite
  - tree-sitter
---

![An example project with six files ticked in the tree, each line showing lines and tokens, the prompt text on the left, and the total of 774 tokens at the bottom](/images/projects/code-context-builder/select-files.png)

You scan a project folder, pick files from the tree, and copy them out as one prompt, with the token count showing before you copy.
Everything runs on keyboard shortcuts: Ctrl+Shift+C copies the prompt, Ctrl+F searches, and the arrow keys move through the tree.

## Why I built it

Before the CLI coding tools, getting accurate code out of a model meant feeding it a lot of your codebase, and that meant pasting files into a chat window one by one.
It is easy to lose track of what you've included that way, and to go over the token limit without noticing.

I started with scripts that concatenated the codebase.
They turned into a Python and Tkinter tool that I used for about six months.
It then went into [PDK](/projects/prompt-development-kit/), and once I realized it was more useful on its own, I took it out again and made it this Tauri app, which is much faster than the Python one.

## How it works

- React handles the interface, and Rust does the file reading, parsing and token counting.
- Optional compression parses the code with tree-sitter, collapses function bodies and removes comments, and keeps the signatures. It supports Python and TypeScript/TSX.
- Tokens are counted live with OpenAI's cl100k_base tokenizer.
- There are four output formats: Sentinel (loud BEGIN and END FILE markers), Markdown, XML and Raw.
- Presets save the instructions and tasks you wrap around the code.
- Files that changed after the last scan are flagged, so you don't copy something out of date.
- File changes are found by polling every 30 seconds, because the OS file watchers differ by platform.

It has builds for Windows, Linux and macOS.

## Limits

Rescanning a large codebase is cheap, but displaying it isn't: select 300,000 tokens and the preview takes a second to render.

## How I use it now

For about a year and a half it was how I got code into models, using the top ones through their chat interfaces instead of Cursor or the CLI tools of the time.
For coding, it has run its course.
Now it is mostly for attaching the right personal and work notes to a prompt, and occasionally for getting code into tools that have no CLI, such as GPT-5 Pro.
