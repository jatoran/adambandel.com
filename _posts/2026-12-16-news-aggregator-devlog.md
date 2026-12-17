---
title: "News Aggregator: my own news feed, and what it took to rank it"
date: 2026-12-16
project: news-aggregator
---

I wanted my own news feed, so I'm not controlled by other platforms' algorithms.

My notes from December 2024 list what it was for. De-sensationalize the news by reading the content and writing alternative, unbiased titles and descriptions. Remove what I don't want to see. Combine duplicates and prefer the original source. Put what I do want first. One line from them: "really want to be able to filter out nonsense from various feeds."

It runs on my home server and merges Reddit, RSS, Twitter and some sites that have no feed into one list. The rewriting, the first thing in those notes, is switched off.

## The ranking

What I want at the top is the best content: recent, with the really big posts staying up longer, and without the large subreddits drowning the small ones.

In May the top of the feed was garbage, mostly new Reddit posts with a score of 1. There was a penalty meant to catch those, and it had never fired once, because it checked for fewer than zero comments. Now each post is measured against the median of its own subreddit, so a good post in a small one can compete with an average post in a huge one.

By August I never saw any of the Twitter accounts I follow. The first tweet was at position 62, and five accounts weren't in the top 200 at all. Tweets lost so much score with age that after nine hours no amount of likes could earn it back. The rule that was supposed to stop one kind of source taking over looked for long runs of the same kind, and Reddit and RSS were alternating perfectly, so that one never fired either.

I wanted it balanced by source: if one rarely posts, it should still rank high, so nothing gets drowned by recency. So now each kind of source has a share of the feed, split between the sources of that kind. A source that falls behind its share gets pushed up, and following one more account only takes room from the other accounts.

In December I was still looking at my same old sources. Reddit had 48 of the first 100 places, against a target of 35%. The shares were only enforced source by source. A handful of subreddits were each an item or two over, and nearly 200 RSS feeds were each a fraction of an item behind, too little to pull any of them up. Now the share is enforced for the whole kind as well.

On December 16 the first 100 items were 35 from RSS, 31 from Reddit, 22 from Twitter and 12 from sites without a feed. The first tweet was third.

## Reddit and Twitter

Both are a constant pain. I had a Twitter scraper of my own in here and killed it because it was so inconsistent. The free service I read it through after that died too. There were no tweets from September 1 until December 6, when they came back through a new reader in my [Search Gateway](/projects/search-gateway/).

For a while the app didn't notice. Failed fetches came back as successes, and a dead provider looked exactly like accounts that had stopped posting. Both count as failures now.

So I added a lot of RSS, to depend on those two less. On September 1 the app followed 3 RSS feeds. Now it's more than 200.

## The rewriting

It's built. For each item it asks a model for a neutral title with the emotional language and hyperbole taken out, a short factual summary, and a flag for promotional filler, the "10 best things to buy today" kind.

On September 1 it turned out that every call was failing, because the API key had hit its spending limit. I don't really care about the rewriting, so I had it turned off for every source instead of raising the limit. The feed has the original headlines.

## What's missing

- The same story from two sources shows up twice. It only catches duplicates within one source.
- Some RSS descriptions show raw HTML in the list.
- Fact-checking was in the notes too, and I never built it.

The code is private, so there's nothing to install.

(My AI agent helped write this post.)
