---
title: Tab Collection Manager
summary: A Chrome and Edge extension that replaces the new tab page with a place to save groups of tabs and open them again later
date: 2025-04-01
started: 2025-04-01
updated: 2026-12-16
github: https://github.com/jatoran/tab-collection-manager
type: browser-extension
stack:
  - JavaScript
  - Chrome Extension APIs
  - IndexedDB
  - SortableJS
tags:
  - developer-tools
  - productivity
  - automation
architecture:
  auth: none
  database: IndexedDB
  api: none
  realtime: none
  background: none
  cache: in-memory
  search: none
---

## Overview

Tab Collection Manager (TCM) is a Chrome and Edge extension that replaces the new tab page with a place to save groups of tabs and open them again later.
Saved tabs go into collections, and collections into libraries.

It's free and open source, and you install it by downloading the [GitHub repo](https://github.com/jatoran/tab-collection-manager) and loading the folder in the browser.
An older version, 2.2.2 from April 2025, is on the [Chrome Web Store](https://chromewebstore.google.com/detail/tcm-tab-collection-manage/gbmiadjpoefalcdghpepllhhhnnhfelc).
The repo has the current one.

It's plain JavaScript on Manifest V3, with no framework and no build step.
The data lives in IndexedDB, and every change goes through the service worker, which then tells every open new tab page to reload its data, so they all show the same thing.

## Screenshots

![The new tab page, with libraries on the left, saved collections in the middle and the open windows on the right](/images/projects/tab-collection-manager/screenshot-1.png){: style="max-width: 100%; height: auto;"}

![Dragging an open tab from the right pane into a collection](/images/projects/tab-collection-manager/screenshot-2.png){: style="max-width: 100%; height: auto;"}

![The toolbar popup, which saves the whole window or the current tab](/images/projects/tab-collection-manager/screenshot-3.png){: style="width: 400px; max-width: 100%; height: auto;"}

## Problem

I always end up with lots of tabs open when I'm deep in a topic or working with some set of tools, and moving from one topic to the next leaves a pile of them.
Sometimes I want to close them and get back to them later, or save a group of related links for a project.
Browsers have bookmarks, but no good way to save a whole set of tabs and bring it back, so the fallback is leaving windows open.

I used the Toby Tabs extension for this for years, and it was free.
In 2024 Toby cut down its free plan to push people onto a paid one, and the free plan now stops at 60 saved tabs.
I'm not having it, and Chrome extensions are a joke to create, so I made my own.
The first version took me one day.
It has every feature I used Toby for, except sync, and no limit on how many tabs you save.
Toby does more than this does, such as sharing, notes and tags.
The other tab collection extensions I've seen all get bloated with features.

## Approach

### Stack

- Plain JavaScript with ES modules, no framework.
- IndexedDB for the saved data, with indexes for collections by library and tabs by collection. With the `unlimitedStorage` permission it isn't held to chrome.storage quotas.
- Chrome extension APIs on Manifest V3. A service worker handles every change to the saved data, and the tabs and windows APIs keep track of what's open.
- SortableJS for drag and drop, both for reordering and for moving tabs between collections.

### Challenges

- A Manifest V3 service worker isn't a persistent background page. The browser stops it after about 30 seconds without work, and anything in its memory goes with it. The first version kept a list of the open new tab pages in memory, so after a pause it forgot them: a new collection didn't show up and an export did nothing. Now it keeps nothing between events. It broadcasts each change, and the browser delivers it to whichever pages are open.
- Saving a tab reads a collection, adds to it and writes it back. Two of those at once could overwrite each other, and a tab would be saved but never shown. The service worker now runs every change through a queue, one at a time.
- Dragging a tab from the open-windows pane into a collection needed two SortableJS groups to cooperate. The source group uses `pull: 'clone'`, and a custom `onAdd` handler creates the saved tab and closes the original browser tab.
- Site icons used to come from Google's favicon service, which meant sending it the address of every site in a collection. They now come from the browser's own icon cache, and the extension makes no network requests of its own.

## Outcomes

Once it's installed, there's nothing to set up: it replaces the new tab page.
The page has three panes, with libraries on the left, the current library's collections and tabs in the middle, and the open browser windows and their tabs on the right.
Libraries hold collections, and collections hold tabs.

Everything can be exported as JSON and imported again, one library at a time or all of them.

There's no sync.
Saved collections stay in the browser that saved them.
I could build it, but there were trade-offs I didn't care about enough.

## Implementation Notes

### Data Model

Each level keeps an array of its children's IDs, which holds the order the user arranged them in:

```javascript
Library {
  id, name, color, createdAt,
  collectionOrder: [collectionId, ...]  // User-defined order
}

Collection {
  id, libraryId, name, color, createdAt, lastModifiedAt,
  tabOrder: [tabId, ...]  // User-defined order
}

Tab {
  id, collectionId, title, url, faviconUrl, createdAt
}
```

### Message-Passing Architecture

Every change to the saved data goes through the service worker, which then notifies each open page (shortened):

```javascript
// A page sends a request
chrome.runtime.sendMessage({
  action: 'addCollection',
  payload: { libraryId, name }
});

// The service worker runs requests one at a time
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action, payload = {} } = message;
  enqueue(() => runAction(action, payload, op)).then(sendResponse);
  return true; // The response is sent later.
});

// After writing the change, it tells every open extension page
chrome.runtime.sendMessage({ action: 'dataUpdated', details });
```

### Dual Update Strategy

The new tab page updates in two ways:

- Collapsing or expanding a collection or a side pane changes the DOM directly, and the state is saved in the browser's extension storage.
- Any data change clears the cache and re-renders from the stored data.

Collapsing happens often and changes no saved data, so it skips the reload.
Data changes always reload, so every page matches what's stored.
