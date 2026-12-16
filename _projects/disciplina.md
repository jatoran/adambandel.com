---
title: Disciplina
summary: A website for browsing 2,595 academic fields one column per level, with definitions and images from Wikipedia
status: Active
date: 2026-07-03
started: 2026-07-03
updated: 2026-12-16
github: https://github.com/jatoran/disciplina
demo: https://www.adambandel.com/disciplina/
type: web-app
stack:
  - TypeScript
  - React 19
  - Vite
  - d3-hierarchy
  - Zustand
  - Python
tags:
  - data
  - education
architecture:
  auth: none
  database: none
  api: none
  realtime: none
  background: none
  cache: none
  search: in-browser
---

## Overview

Disciplina is a website for browsing academic fields.
It shows one column per level, like a file browser: five domains on the left, then the fields under whichever one you open, down to seven levels.
Each field has a definition, usually an image, its sub-fields, related fields and a link to its Wikipedia article, and each one has its own address.

It runs at [adambandel.com/disciplina](https://www.adambandel.com/disciplina/), with nothing to install or sign up for.

## Screenshots

![Glaciology open under Social science, Geography and Physical geography, with its definition on the right](/images/projects/disciplina/explorer.png)

## Problem

In 2020 I kept a spreadsheet of academic disciplines with this note in it: "Publish this list on a website - a list like it doesn't exist very well. Nothing that is browsable or connected... just a collection of pages, all unsorted and incomplete."

It was pure curiosity, and it stayed a spreadsheet until July 2026.

## Approach

### The tree is Wikipedia's

The fields come from Wikipedia's [Outline of academic disciplines](https://en.wikipedia.org/wiki/Outline_of_academic_disciplines), which mixes two kinds of nesting, headings for the top levels and bulleted lists below them.
A Python script reads the page's source and turns both into one tree.

Two other sources were considered.
Britannica's Propaedia is coherent, but it was last revised in 2010 and it organizes topics rather than disciplines.
The UNESCO and OECD classifications are authoritative but shallow, with roughly 42 to 250 fields.

### Columns instead of a chart

An earlier version drew the whole tree as a sunburst.
Columns replaced it because every label stays horizontal and readable, and the path you took stays on screen.

### No backend

The whole app reads one JSON file of about 2.7 MB, and search runs in the browser.

## Outcomes

2,577 of the 2,595 fields have a definition and 1,629 have an image.

## Limits

Most of the links between related fields are generated, from matching words in their names or from the same field appearing in two places.
Only 185 of the 1,577 were written by hand, so some are wrong.
The tree inherits Wikipedia's gaps and opinions, and it is a snapshot from July 2026.
It is English only.

The code is MIT licensed. The text is from Wikipedia and its contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and the images load from Wikimedia, where each has its own license.
