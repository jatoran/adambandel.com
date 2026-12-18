---
title: Disciplina
summary: A website for browsing 2,595 academic fields one column per level, with definitions and images from Wikipedia
started: 2026-07-03
updated: 2026-12-16
github: https://github.com/jatoran/disciplina
demo: https://www.adambandel.com/disciplina/
stack:
  - TypeScript
  - React 19
  - Vite
  - d3-hierarchy
  - Zustand
  - Python
---

![Glaciology open under Social science, Geography and Physical geography, with its definition on the right](/images/projects/disciplina/explorer.png)

It works like a file browser: five domains on the left, then the fields under whichever one you open, down to seven levels.
Each field has a definition, usually an image, its sub-fields, related fields and a link to its Wikipedia article.
Each one also has its own address, and there is nothing to install or sign up for.

## Why I built it

In 2020 I kept a spreadsheet of academic disciplines with this note in it: "Publish this list on a website - a list like it doesn't exist very well. Nothing that is browsable or connected... just a collection of pages, all unsorted and incomplete."

It was pure curiosity, and it stayed a spreadsheet until July 2026.

## How it works

The fields come from Wikipedia's [Outline of academic disciplines](https://en.wikipedia.org/wiki/Outline_of_academic_disciplines).
A Python script turns its headings and bulleted lists into one tree.
Two other sources were considered.
Britannica's Propaedia was last revised in 2010 and organizes topics rather than disciplines, and the UNESCO and OECD classifications are shallow, with roughly 42 to 250 fields.

An earlier version drew the whole tree as a sunburst.
Columns replaced it because every label stays readable and the path you took stays on screen.

There is no backend.
The app reads one JSON file of about 2.7 MB, and search runs in the browser.

## Limits

- Most links between related fields are generated, from matching words in their names or from the same field appearing in two places. Only 185 of the 1,577 were written by hand, so some are wrong.
- 2,577 of the 2,595 fields have a definition and 1,629 have an image.
- It inherits Wikipedia's gaps and opinions, and it is a snapshot from July 2026.
- It is English only.

The code is MIT licensed.
The text is from Wikipedia and its contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and the images load from Wikimedia, where each has its own license.
