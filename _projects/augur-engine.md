---
title: Augur Engine
summary: A pipeline that collects market, SEC, government and economic data, and a lab where LLM agents write, backtest and paper-trade strategies on it
started: 2025-12-02
updated: 2026-12-16
private: true
stack:
  - Python
  - Dagster
  - ClickHouse
  - PostgreSQL
  - Polars
  - FastAPI
  - SQLite
  - Docker
---

![A strategy's JSON open in the lab, with a stop-loss rule and a rule that moves to cash, and on the right the check that passed and the list of fields rules can use](/images/projects/augur-engine/strategy-json.png)

Augur Engine pulls data from more than 30 sources, none of them paid, into one ClickHouse database.
LLM agents write investment strategies against that data, backtest them, and paper-trade them forward on newer data.
Four paper firms, each with its own $1M paper book and allocation rules, decide which strategies to fund.

It runs on my PC under Docker Desktop, and it is not always on.
It was off for five weeks before 18 October 2026 and again from 21 November to 7 December, and it last fetched data on 8 December.

## The data pipeline

- A daily fetch runs at 5 AM Central and caches the raw responses on disk. Separate jobs load that cache, so a fresh install can load without a single API call.
- Each run loads only new data.
- Every table is defined once in code, and its schema, loading config and checks are generated from that definition.
- PostgreSQL holds the reference data, such as instruments, organizations and people, and resolves symbols for every job.
- A web dashboard and a read-only SQL endpoint sit on top.

| Category | Sources |
|----------|-----------|
| Market data | Stooq, yFinance, Polygon (Massive), CBOE, FINRA |
| ETF holdings | SPDR, iShares, Invesco, Schwab, First Trust, VanEck, Global X, Pacer |
| SEC filings | 13F holdings, Form 4 insider, N-PORT funds, FTD, XBRL fundamentals, Exhibit 21 subsidiaries |
| Macro | FRED, Treasury, BLS, EIA, World Bank, BIS, ECB, CFTC, NFIB |
| Government | Congress.gov, Senate LDA, USAspending |
| Reference | GLEIF (LEI), Fama-French factors, Nasdaq listings, Wikipedia index constituents |

## The strategy lab

A strategy is a JSON document: a list of tickers or a screen that re-picks names at each rebalance, target weights, a schedule, and rules like "sell a position that is down 13%" or "move half to cash when the VIX is above 25".
The lab checks the JSON before it runs.

Backtests step through the calendar a day at a time.
They read every signal as of that day's close and fill orders at the next day's open, so a strategy cannot trade on data it would not have had.
Every run reports return, drawdown, beta, alpha and up and down capture against a benchmark.

A strategy with no end date is a paper trade, and each re-run extends it to the newest day of data.
The shared pool holds 52 strategies, almost all written by agents.

## The four firms

The firms draw on that one pool with different styles:

- Horizon Capital: aggressive momentum
- Sentinel Asset Management: defensive risk parity
- Equinox Partners: a quality blend that penalizes drawdowns
- Cascade Capital: a thematic book built around bottlenecks in the AI supply chain

Each firm session is a Claude Code session that is told to read only its own firm's books.
The agent makes the judgment calls, like retiring a strategy.
A deterministic allocator decides how much paper money moves and logs every trade.

The books start on 6 July 2026, and the firms ran 25 sessions from 9 July through 14 August.

## Problems and fixes

### Rate limits across workers

Parallel runs call the same APIs, and an in-memory rate limiter fails as soon as there is more than one worker.
The limiter is now shared through PostgreSQL.
Yahoo Finance sets the pace at 2,000 requests an hour, so a backlog after an outage takes days.

### 13F holdings 100 times too low

A filing can list several sub-managers for the same security, and ClickHouse collapsed them into one row because the table's key wasn't unique.
Large managers like BlackRock came out 100 times too low.
Adding SEC's own row identifier to the key fixed it.

### One filer, several stocks

A CIK identifies a filer, not a stock, and 2,057 CIKs map to more than one instrument.
Until August 2026 the fundamentals table kept whichever row came back last, so NextEra's filing history landed on a preferred series and 896 companies' common shares showed no SEC data.
Each filer now has one flagged primary listing, and the tables that join on CIK raise an error instead of guessing.

### Sources that stall while reporting success

A sweep in October 2026 found dozens of sources stalled or wrong while their runs succeeded.
SEC had moved the Form 4 and 13F data sets, the old URLs returned 404s, and the fetch only logged a warning, so both sat five months behind.
A daily watchdog now fails when any of 125 tables falls behind its expected lag.

### Agents that already know the future

Reading data as of a past date stops a backtest from seeing the future, but not an agent that already knows what happened since.
Of the first 33 strategies, 26 were written in July 2026 with start dates weeks or months earlier.
Since 10 July, a strategy with a past start date has to be written by a separate subagent that gets only a locked spec and the cutoff date, with no web access.
None has been added since, so the rule has not been used yet.

### News tone that predicted nothing

GDELT, a global news feed, came out of the pipeline on 8 November 2026.
It took about a third of the stack's disk, and its daily tone showed no relationship with same-day, 1-, 5- or 21-day returns over 182 days.

## Limits

- The firm sessions are started by hand and have not run since 14 August 2026. The last paper-trade re-run was 2 November, with prices through 30 October.
- Keeping the firms apart is a rule their sessions follow, not a sandbox.
- With no paid source, forward estimates are only as good as Yahoo's.
- 13F holdings arrive about 45 days after each quarter, so they can confirm a move but not lead it.
- Screens pick from today's index membership, not the membership on the backtest date, so those backtests carry survivorship bias.
- The lab cannot short, use leverage or trade options. A hedge has to be a long position in an inverse ETF.
