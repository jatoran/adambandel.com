---
title: List Import Studio
summary: A desktop app for cleaning contact and company lists and matching them against existing records before an import
started: 2025-10-03
updated: 2025-10-15
stack:
  - TypeScript
  - React 19
  - Tauri 2
  - Python
  - Polars
  - SQLite
---

![An example plan: new contacts are cleaned, deduplicated against existing ones, matched to companies and split into three exports](/images/projects/list-import-studio/plan.png)

You load a CSV or XLSX file, map its columns, and build the cleanup as a graph of nodes that filter, branch, transform and match.
The run removes duplicates, fuzzy-matches against existing records, and stops at review gates where a person checks the edge cases.

## Why I built it

For my work, I do a lot of list cleaning and importing of contacts and companies into our database.
Phone numbers come in inconsistent formats, emails need validating, company names need standardizing, and an import can't overwrite or duplicate something that's already there.
There are lots of tools for this, and probably some better ones, but I wanted a node-based flow.

I also wanted to save a workflow that comes up often and run it again.
Trade show leads are an example: if a company does several shows a month, the import comes up constantly, and the lead scanner formats, the reps' notes and the amount of data are different each time.

I use it consistently, and it saves me hours on each list I have to upload.

## How it works

- The interface is React in a Tauri window. A Python process does the heavy work with Polars, and the two talk over stdin and stdout, with no HTTP.
- Every node has a preview of the data at that point, so you can change a setting and check the result straight away.
- Match scores show as a histogram. Thresholds are set from it, and borderline cases are reviewed by hand before export.
- When validation finds a problem, like invalid phone formats, "Apply fix" adds a node with the right cleanup already set up.
- The workspace saves automatically as you move between screens.

## Problems and fixes

### Tracing a row back to its source

After filtering, cleaning and deduplicating, it has to be clear which input row each output row came from.
Every row carries an ID through the whole pipeline, and clicking an output row shows the path it took, with the values at each step.

### Stopping and resuming

A run on a large list can take a long time, and it has to stop for review and pick up later.
Each node's output is cached under a hash of its input and settings, so a resumed or changed run only recomputes what is affected.

### Matching without comparing everything

Comparing every new row with every existing one is too slow on big lists.
Records are first grouped by shared keys, and only rows in the same group are compared.
