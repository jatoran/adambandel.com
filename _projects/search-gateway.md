---
title: Search Gateway
summary: A self-hosted API for web search and reading pages through many providers, with fallbacks, caching and cost tracking
status: Active
date: 2025-11-07
started: 2025-11-07
updated: 2026-12-16
github: https://github.com/jatoran/search-gateway
type: api
stack:
  - Python
  - FastAPI
  - SQLite
  - Playwright
  - Next.js
tags:
  - developer-tools
  - ai
  - data
  - automation
architecture:
  auth: API key per client
  database: SQLite
  api: REST
  realtime: none
  background: in-process job workers
  cache: SQLite
  search: none
---

## Overview

Search Gateway is a self-hosted HTTP API that puts web search, page extraction and specialized content sources behind one set of endpoints.
An application sends it a query or a URL.
The gateway picks a provider, falls back to another when that one fails, caches the answer, and records what the call cost.

It reaches 26 outside services, among them Brave, Tavily, DuckDuckGo, arXiv, GitHub, Reddit, YouTube and Wikipedia.
The keys for all of them live in the gateway, so an application only needs its address and a client name.
My News Aggregator gets its Reddit posts and article text through it.

## Screenshots

![The dashboard: requests by provider over the last week, and the latest requests with their app, query, time and cost](/images/projects/search-gateway/screenshot-1.png)

![The interactive API documentation the gateway serves](/images/projects/search-gateway/screenshot-2.png)

## Problem

An application that searches the web, reads articles and looks up papers ends up integrating several providers.
Each has its own authentication, response format, rate limits and pricing.
Every integration repeats the same retry and caching code, nothing takes over when one provider fails, and the spending is spread across several dashboards.

## Approach

### Fallbacks

Each kind of search has an ordered list of providers, and the first one with results answers.
A provider that keeps failing is skipped for a while by a circuit breaker, and one whose monthly quota is used up is skipped until it resets.
Every response carries a `routing` list that shows which providers were tried and what each one answered.

### Reading pages

The gateway fetches a page itself first, and opens a headless browser when the page needs JavaScript or the plain fetch fails.
Paid readers come last, and a client can turn them off.
PDFs, Word and Excel files are read as text too.
A blocked page or a 404 comes back marked as that, never as if it were the article.

### Cost tracking

Prices and quotas sit in one YAML file, per provider and per plan.
The gateway estimates each call's cost from it, keeps the history per application, and stops an application that has reached its daily budget.

### Background jobs

Large batches of pages run as background jobs.
The workers are shared between applications, so one app's thousand pages don't hold up another app's two.

## Outcomes

With no API keys at all it searches through DuckDuckGo, reads pages, and reaches Reddit, GitHub, arXiv, Wikipedia and a few others.
Keys add the rest.

Providers change their formats and limits without notice, and the sources read from public web pages break the most.
The fallbacks are what keep the applications working when that happens.

## Running it

```
git clone https://github.com/jatoran/search-gateway
cd search-gateway
docker compose up -d --build
```

The API answers on port 7083 and the dashboard on port 4000.

## Limits

It is meant for a private network.
A client listed with a key has to send it, but a client name that isn't listed is let in without one.

It runs as a single process on SQLite.
Answering questions about a page with a language model, and reading scanned PDFs, need a separate LLM gateway that isn't included.
DuckDuckGo, Reddit and X are read from their public pages, so check their terms before relying on them.

MIT licensed.
