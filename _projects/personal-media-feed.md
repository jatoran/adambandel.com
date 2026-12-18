---
title: Personal Media Feed
summary: A self-hosted library for videos, articles, books, shows, games and music that fills in the details from a pasted link
started: 2025-04-15
updated: 2026-07-03
stack:
  - Python
  - FastAPI
  - React
  - TypeScript
  - SQLite
  - ChromaDB
  - TailwindCSS
  - Docker
---

![The feed with an example library of books, films and music, each card showing its type, length, author and date](/images/projects/personal-media-feed/feed.png)

It keeps videos, articles, podcasts, books, TV shows, movies, games, music, manga and comics in one library, next to the channels, feeds, shows and authors they belong to.
Given a link or a title, it works out what the thing is, fetches its details, and adds a summary, keywords and moods.

It runs on my home server.
A copy of its database from July 2026 held 915 items.

## Why I built it

Media is spread across YouTube, Spotify, Goodreads, Steam, Crunchyroll and dozens of other platforms, and none of them gives one view of what to watch, read or play next.
The tools that pull some of it together either cover one medium, like Plex for video or Calibre for books, or need everything entered by hand.
I wanted something I could give a URL to that would do the rest.

## How it works

- Bulk add takes one link or title per line. Links from sites like YouTube, IMDb, Spotify, Goodreads and Steam are recognized, and plain titles are searched for and ranked.
- Details come from services that fit the type, such as TMDB and TVMaze for shows, IGDB for games, Open Library for books, MusicBrainz for music, AniList for anime, MangaDex for manga, and iTunes and PodcastIndex for podcasts.
- A model reads each item, including a video's transcript when there is one, and fills in the summary, keywords, moods and entities.
- Search works by words and by meaning, so "find me something like that documentary about space" can find an item without its title.
- Channels, shows and feeds are checked for new entries, weekly by default, and a New Releases page lists them.
- It checks Sonarr and Radarr for a show or movie and adds it if it isn't there.
- Saved filter views, a chat panel that answers from the library, and a graph of related items.

All model calls go through my [Generative Gateway](/projects/generative-gateway/).

## Problems and fixes

### Matching the wrong show

Linking an item to the show or series it belongs to can pick the wrong one.
When the top two candidates are close, a model compares them, and if it still isn't sure, the top three are offered as suggestions.
YouTube videos only ever get suggestions, because trailers and clips look too much like the shows they're about.

### Duplicates

URLs and video IDs are checked before an item is created.
After that, its nearest neighbors are scored on meaning, title, site, author and date.
Clear matches are marked as duplicates, clear misses are kept, and a model decides the cases in between.

### Two writers, one SQLite file

Background work and web requests write to the same database.
It waits up to 30 seconds for the lock, and background writes retry up to three times.

### YouTube quota

A search costs 100 units of API quota.
A page of a channel's uploads playlist costs 1, and its ID is the channel ID with `UC` swapped for `UU`, so it reads that instead.

### Broken JSON from models

A response that fails to parse is cleaned up and repaired first, and only then is the model asked again, once.

## Limits

- It is single-user, with no login, and only reachable on my own network.
- The model sees only the first 4,000 characters of an article, so a long piece is summarized from its opening. A long video transcript is cut to about 6,000 characters from its start, middle and end.
