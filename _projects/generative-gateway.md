---
title: Generative Gateway
summary: A self-hosted server that puts one API in front of the models on OpenRouter, from chat to video, and logs what each request cost
started: 2025-11-07
updated: 2026-12-16
github: https://github.com/jatoran/generative-gateway
stack:
  - Python
  - FastAPI
  - TypeScript
  - Next.js
  - SQLite
  - OpenRouter
  - OpenTelemetry
  - Docker
---

![The dashboard's chart of daily cost by model, filled with example data](/images/projects/generative-gateway/dashboard.png)

My apps and coding agents call the gateway instead of a model provider, so switching models is a change to the model name, not to how the app makes the call.
Every request is logged with its tokens, its latency and the cost OpenRouter reported for it.
[Music Analyzer](/projects/music-analyzer/) and [Personal Media Feed](/projects/personal-media-feed/) both run through it.

It starts in a mock mode that needs no key, so you can try the chat API before connecting it to OpenRouter.

## What it does

- One API for chat (with images, PDFs or audio as input), embeddings, reranking, speech, transcription, images, video and structured decisions
- An OpenAI-compatible route for tools that only take a base URL, a key and a model name
- Streaming, tool calling, web search, structured output and saved sessions
- One `thinking` setting for every model. DeepSeek, Claude and Gemini each configure reasoning differently, and the gateway translates.
- Daily budgets and rate limits per project
- Retries, fallback models and a circuit breaker per model
- Optional hedged requests: if the first call is slow, an identical second one starts, and whichever finishes first wins
- A dashboard with cost by model, project or API key, and the balance of each OpenRouter account
- Prometheus metrics, structured JSON logs and optional OpenTelemetry traces

## Problems and fixes

Several of the fixes have been to the cost accounting, and those bugs logged a wrong number instead of failing loudly.

### Logged costs were too low

The parser read a cost field that does not exist, so it always fell back to an estimate from a price table.
One model name can be served by several providers at very different prices, so the estimate was wrong.
The gateway now records the cost OpenRouter returns with each response, and estimates only when none comes back.

### Missing models

OpenRouter's default listing only has text models, so every image, embedding, speech and video model was missing from the catalog, and calls to them were logged at zero cost.
The sync now asks for every output type.

### Paid for, then lost

A reasoning model that spent its whole output budget thinking sent back no answer, which crashed the gateway after the call was paid for.
That reply now comes back flagged as truncated, so the caller can retry with a bigger budget.

### Budgets checked too late

The daily budget was only checked after a call, so a project over its budget kept paying for calls that came back as errors.
The gateway now refuses the request before sending it.

## Limits

- It belongs on your own machine or a private network. The admin and usage routes have no authentication, and the server accepts requests from any web page open in a browser that can reach it.
- OpenRouter is the only upstream, and SQLite is the only database.
- The call that crosses a daily budget is still paid for, because its cost is known only once it finishes.
- Sessions replay text only, not generated images or attachments.
- The OpenAI-compatible route skips retries, budgets and the circuit breaker, because it forwards requests as they are.
- The dashboard shows times in US Central time.

MIT licensed.
