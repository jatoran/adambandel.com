---
title: Tab Collection Manager
summary: A Chrome and Edge extension that replaces the new tab page with a place to save groups of tabs and open them again later
started: 2025-04-01
updated: 2026-12-16
github: https://github.com/jatoran/tab-collection-manager
stack:
  - JavaScript
  - Chrome Extension APIs
  - IndexedDB
  - SortableJS
---

![The new tab page, with libraries on the left, saved collections in the middle and the open windows on the right](/images/projects/tab-collection-manager/screenshot-1.png)

Saved tabs go into collections, and collections into libraries.
You drag an open tab from the right side into a collection, or save the whole window from the toolbar popup.

It's free and open source.
You install it by downloading the [GitHub repo](https://github.com/jatoran/tab-collection-manager) and loading the folder in the browser.
An older version, 2.2.2 from April 2025, is on the [Chrome Web Store](https://chromewebstore.google.com/detail/tcm-tab-collection-manage/gbmiadjpoefalcdghpepllhhhnnhfelc).

## Why I built it

I always end up with lots of tabs open when I'm deep in a topic, and moving from one topic to the next leaves a pile of them.
Browsers have bookmarks, but no good way to save a whole set of tabs and bring it back.

I used the Toby Tabs extension for this for years, and it was free.
In 2024 Toby cut down its free plan to push people onto a paid one, and the free plan now stops at 60 saved tabs.
I'm not having it, and Chrome extensions are a joke to create, so I made my own.
The first version took me one day.

It has every feature I used Toby for, except sync, and no limit on how many tabs you save.
Toby does more than this does, such as sharing, notes and tags.

## How it works

- It's plain JavaScript on Manifest V3, with no framework and no build step.
- The data stays in the browser, in IndexedDB. Every change goes through one background worker, which tells every open new tab page to reload, so they all show the same thing.
- Everything can be exported as JSON and imported again, one library at a time or all of them.

## Problems and fixes

- The browser stops an extension's background worker after about 30 seconds without work, and its memory goes with it. The first version kept its list of open pages there, so after a pause a new collection didn't show up and an export did nothing. Now it keeps nothing between events.
- Two saves at once could overwrite each other, and a tab would be saved but never shown. Changes now run through a queue, one at a time.
- Site icons used to come from Google's favicon service, which meant sending it the address of every site in a collection. They now come from the browser's own icon cache, and the extension makes no network requests of its own.

## Limits

There's no sync.
Saved collections stay in the browser that saved them.
I could build it, but there were trade-offs I didn't care about enough.
