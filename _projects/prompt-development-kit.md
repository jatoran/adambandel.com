---
title: Prompt Development Kit
summary: A desktop app for building chains of AI prompts as connected nodes, with reusable variables and code from your projects
started: 2025-05-04
updated: 2025-05-04
stack:
  - TypeScript
  - React
  - Tauri
  - Rust
  - SQLite
  - ReactFlow
---

![A flow for writing release notes: five connected prompts on the canvas, and the variables they share on the right](/images/projects/prompt-development-kit/flow.png)

Each prompt is a node on a canvas, and you connect nodes into sequences.
Variables fill in the parts that change, and code from your own projects can go straight into a prompt.

I never released it, and I stopped using it.
The code context part outlived it as its own app, [Code Context Builder](/projects/code-context-builder/).

## Why I built it

Working with prompts means keeping several versions of each one and pasting code into them.
I wanted to string predefined prompts together and reuse them by changing only the variables.

## How it works

- Variables come in three scopes: global, per flow, and code context. Most can contain other variables, with a check for loops.
- Code context variables update when the source files change.
- Several flows can be open side by side.
- Flows and nodes keep their earlier versions.
- It uses an embedded SQLite database, so there is nothing else to install.

It was the first thing I built with Tauri, because I wanted something cross-platform that I could share easily.

## Why I stopped using it

It was good for managing prompts I wanted to remember, and for building chains of them, some quite complex, mostly for coding and for generating documentation.
Overall, though, defining prompt workflows in it was too cumbersome.

Once you code a lot, you find you don't use the same prompts over and over: every project is different, every day is different, and different models need different prompting.
What I kept using was the code context builder inside it, so I took that out and made it a standalone app.
