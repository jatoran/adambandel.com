---
title: News Aggregator
summary: A self-hosted news reader that merges Reddit, RSS and Twitter into one feed, ranked so no source buries the rest
started: 2024-11-10
updated: 2026-12-16
private: true
stack:
  - Python
  - FastAPI
  - PostgreSQL
  - React
  - TypeScript
  - Material UI
  - Docker
---

![The feed in list view, with Reddit and RSS items interleaved](/images/projects/news-aggregator/feed.png)

It runs on my home server.
On 16 December 2026 it was following about 255 sources and taking in about 1,900 new items a day, nearly all of them from RSS and Reddit.

You can sort the feed by date, by preference score or by the raw Reddit and Twitter numbers, but the default is its own ranking.

## Why I built it

I wanted my own news feed, so I'm not controlled by other platforms' algorithms.
A line in my notes from December 2024 sums it up: "really want to be able to filter out nonsense from various feeds."

Merging sources brings its own problem: the busiest one takes over the top of the feed.
The early versions were mostly fresh Reddit posts with a score of 1.

## How it works

### Sources

By default, Reddit and Twitter refresh every 30 minutes, RSS every hour, and sites without a feed every 70 minutes.
Reddit, Twitter, article text and the sites without a feed come through my [Search Gateway](/projects/search-gateway/).
Items older than 30 days are deleted.

### Ranking

Each item's score comes from how recent it is and how its engagement compares with the median of its own subreddit or account.
A small subreddit's good post can compete with a big subreddit's average one.

On top of that, every source has a target share of the feed: RSS 40%, Reddit 35% and Twitter 25%, split again among the sources of each type.
A source that falls behind its share gets a limited bonus, so it surfaces without flooding the top of the page.

### Preference rules

Rules boost or bury items by category, keyword, title, source, concept or sentiment.
They feed the preference score, which is one of the sort orders.

### Neutral headlines

A model can rewrite an item's title without the emotional language, summarize it, and flag promotional filler.
It is built, but it is switched off for every source right now.

## Problems and fixes

### Slow sources were buried

In an earlier ranking the first tweet sat at position 62, because the recency rule cost a nine-hour-old tweet more than any engagement could earn back.
The first version with shares still let Reddit take 48 of the first 100 places, because it balanced source by source and never by type.
Since 6 December 2026 it does both.
On 16 December the first 100 items were 35 from RSS, 31 from Reddit, 22 from Twitter and 12 from sites without a feed.

### A table that grew on every refresh

Reddit comment metrics were inserted on every refresh instead of updated: 3.98 million rows for 2,800 comments.
Fixing that took the database from 1.5 GB to 120 MB.

### Slow scoring

Recalculating the scores went from 254 seconds and 1.6 GB of memory to about 7 seconds and 130 MB.

### Failures that looked like success

A failed Twitter fetch used to look like an empty timeline.
It now reports as a failure.

## Limits

- The same story from two sources shows up twice, because duplicates are only caught within one source.
- RSS descriptions sometimes show raw HTML in the card views.
- It is single-user, with no login, and only reachable on my own network.
- Fact-checking was in my original notes and was never built.
