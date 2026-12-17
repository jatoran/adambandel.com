---
title: "Augur Engine: four paper investment firms run by AI agents"
date: 2026-12-16
project: augur-engine
---

I want AI agents to act as a firm that manages my investment strategy for me. Then as the agents get more capable, the investing gets better with them. That's the goal. So far the firms only have paper money.

## The data

I started with the data, in December 2025. Augur Engine pulls stock prices, SEC filings, bills in Congress, lobbying records and economic data from more than 30 sources into one database. When I had agents look for more of it, I ruled out anything I'd have to pay for, so every source is free.

## Writing a strategy

A strategy is a JSON file. It says what to hold or how to pick it, how much of each, when to rebalance, and the rules for selling or moving to cash. I wanted all the rules written up front, so I could lock a strategy in and check back on it over time.

![A strategy's JSON open in the lab, with a stop-loss rule and a rule that moves to cash, and on the right the check that passed and the list of fields rules can use](/images/projects/augur-engine/strategy-json.png)

Agents write them. I'd give an agent a cutoff date and have it use only data up to that date. The tool it reads through drops anything dated later, and holds fund filings back until they would have been public. Then the strategy runs on from the cutoff, and I see how it plays out. In a test, a rule sees the day's closing prices and the order fills at the next open.

That covers the data, but not what the agent already knows. Of the first 33 strategies, 26 were written in July with start dates weeks or months in the past, so part of their track record had already happened. One of the firms caught that at the end of July, and it now also measures its strategies from the day they were written. The rule for backdated ones is now that a separate agent with no web access writes them from a finished spec and the date. None has been added since.

## The firms

I wanted another dimension of testing, so there are four firms with different styles, sharing one pool of 52 strategies. Each has its own $1M of paper money. Horizon goes for momentum, Sentinel is defensive, Equinox sits in between and wants quality, and Cascade follows one theme, the supply chain behind AI.

![The four firms with their styles, and badges for whose turn it is and who is next](/images/projects/augur-engine/firms.png)

A firm session is a Claude Code session. I run one command, and it takes the next firm in line, does that firm's work and passes the turn on. I never want the agents to ask me for confirmation, so they decide things like dropping a strategy on their own. A script with fixed rules decides how much money moves. I didn't want one firm's session bleeding into another, so each is told to read only its own books and the shared pool.

This post leaves out how their strategies did.

## What went wrong

I wanted the pipeline always on, in Docker on my PC, and it kept crashing Docker. The main database had no memory limit. It has one now.

Then I left it on, and the data went stale anyway. At the end of July the S&P 500 on my dashboard was a week old, while the nightly runs reported success. In October a sweep of every table found dozens of sources that had stalled or were wrong, most of them still reporting success. SEC had moved two of its data sets and the fetch only logged a warning, so insider trades and fund holdings were five months behind. Adjusted prices were wrong for about 1,400 instruments, partly because stock splits had been lost.

Now a daily check fails when a table is further behind than it's allowed to be.

## What has stopped

- No firm has run since August 14, and the strategies were last run on November 2. Neither runs on a schedule.
- The pipeline is off right now. It was off for five weeks until mid-October, and again from late November into December. It last fetched data on December 8.
- Strategies that pick from an index use today's members, so past tests leave out companies that have dropped out since.
- There's no shorting, no leverage and no options.

The code is private, so there's nothing to install.

(My AI agent helped write this post.)
