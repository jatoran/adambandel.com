---
title: Search Gateway
summary: A self-hosted API for web search and reading pages through many providers, with fallbacks, caching and cost tracking
started: 2025-11-07
updated: 2026-12-16
github: https://github.com/jatoran/search-gateway
stack:
  - Python
  - FastAPI
  - SQLite
  - Playwright
  - Next.js
---

![The dashboard: requests by provider over the last week, and the latest requests with their app, query, time and cost](/images/projects/search-gateway/screenshot-1.png)

An application sends it a query or a URL.
The gateway picks a provider, falls back to another when that one fails, caches the answer, and records what the call cost.

It reaches 26 outside services, among them Brave, Tavily, DuckDuckGo, arXiv, GitHub, Reddit, YouTube and Wikipedia.
The keys for all of them live in the gateway, so an application only needs its address and a client name.
My [News Aggregator](/projects/news-aggregator/) gets its Reddit posts and article text through it.

## Why I built it

An application that searches the web, reads articles and looks up papers ends up integrating several providers, each with its own authentication, response format, rate limits and pricing.
The same retry and caching code gets written again each time, and the spending is spread across several dashboards.

## How it works

### Fallbacks

Each kind of search has an ordered list of providers, and the first one with results answers.
A provider that keeps failing is skipped for a while, and one that has used up its monthly quota is skipped until it resets.
Every response shows which providers were tried and what each one answered.

### Reading pages

The gateway fetches a page itself first, and opens a headless browser when the page needs JavaScript or the plain fetch fails.
Paid readers come last, and a client can turn them off.
PDFs, Word and Excel files are read as text too.
A blocked page or a 404 comes back marked as that, never as if it were the article.

### Cost tracking

Prices and quotas sit in one YAML file.
The gateway estimates each call's cost from it, keeps the history per application, and stops an application that has reached its daily budget.

### Background jobs

Large batches of pages run as background jobs.
The workers are shared, so one app's thousand pages don't hold up another app's two.

## Running it

```
git clone https://github.com/jatoran/search-gateway
cd search-gateway
docker compose up -d --build
```

The API answers on port 7083 and the dashboard on port 4000.
With no API keys at all it searches through DuckDuckGo, reads pages, and reaches Reddit, GitHub, arXiv, Wikipedia and a few others.

## Limits

- It is meant for a private network. A client name that isn't listed is let in without a key.
- Providers change their formats without notice, and the sources read from public web pages break the most.
- DuckDuckGo, Reddit and X are read from their public pages, so check their terms before relying on them.
- Answering questions about a page with a language model, and reading scanned PDFs, need a separate LLM gateway that isn't included.
- It runs as a single process on SQLite.

MIT licensed.
