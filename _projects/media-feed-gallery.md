---
title: Media Feed Gallery
summary: A self-hosted gallery that syncs 4chan, Reddit and booru sites into one feed, hides reposts, and caches what you view or save
started: 2026-01-16
updated: 2026-08-02
stack:
  - JavaScript
  - Node.js / Express
  - SQLite (better-sqlite3, FTS5)
  - Preact
  - Vite
  - Sharp
  - ffmpeg
  - Docker
---

![A view mixing five sources in one grid, with filters along the top and the sources on the left, filled with example posts](/images/projects/media-feed-gallery/feed.png)

It pulls media from 4chan boards, subreddits, booru image boards and sites that gallery-dl can read.
Thumbnails are stored at sync time, and full files when you open or save them.
There are feeds per source, views that mix several sources, full-text search, saved items that export as a zip, and a fullscreen slideshow.

Since July 2026 it runs on my home server, reachable only on my own network.
By June 2026 it held about 286,000 posts and 470,000 media items.

## Why I built it

Browsing media across these sites means switching between tabs and interfaces and losing track of things.
Imageboard content also doesn't last: threads get pruned, and their media disappears with them.

## How it works

- It syncs a source when asked, or once a day when automatic refresh is switched on.
- It is built to be a polite client: rate limits per site, backoff that respects `Retry-After`, and by default at most one automatic refresh per source a day.
- Refresh jobs sit in a queue in SQLite, so they survive a restart. Each source gets its own time of day, and a source that is plainly gone, like a banned subreddit, is switched off instead of retried.
- Reddit and gallery-dl go through my [Search Gateway](/projects/search-gateway/), so this app holds no Reddit credentials.
- For 4chan it tracks each thread's image count and only re-fetches threads with new images.
- A separate Browse tab is a read-only explorer for another media library on the same server, about 281,000 files.

## Problems and fixes

### Reposts

Every thumbnail gets a fingerprint, and a new post that matches an older one is hidden, keeping the earliest copy.
On 4chan only exact matches count; elsewhere it also catches re-encodes, small edits and mirrored copies.
The first full pass hid 60,302 posts.
Looser settings were dropped, because one low-detail thumbnail matched about 20 unrelated images.

### Reddit access

In May 2026 Reddit's login for script apps started returning 401 while its app-creation form was also broken.
The app moved to Reddit's anonymous endpoints, and by June to the Search Gateway.

### Slow queries

At hundreds of thousands of posts, one slow query stalls every other request, because SQLite runs on the one Node thread.
Search moved to a full-text index, filters became counter columns, and feeds stopped computing exact totals, which had cost 1.6 to 3.6 seconds a page.
A view of about 114 subreddits went from 5.5 seconds to 1.1.

## Limits

- There is no login.
- When the Search Gateway is down, Reddit and gallery-dl syncs wait until it is back.
- A pruned 4chan thread loses the full images nobody opened.
- Duplicate hiding only applies to single-image posts, and videos are compared by their thumbnail alone.
- Two gallery-dl sites are wired up so far.
