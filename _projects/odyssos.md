---
title: Odyssos
summary: A browser incremental game where you train, explore and fight tournaments, then reset for permanent bonuses
updated: 2026-11-06
demo: https://odyssos.io
demo_label: Play
stack:
  - JavaScript
  - Parcel
  - break_eternity.js
  - lz-string
  - node:test
---

![The Force training screen: five exercises with their levels, what the next level costs and adds, and autobuy switched on for each](/images/projects/odyssos/training.png)

You train in four realms (Force, Wisdom, Energy and Divine), conquer zones across a series of worlds, climb a ladder of tournament fighters, and collect artifacts, all to raise one number: your power level.
A rebirth resets your run for a permanent multiplier, and there are three tiers of it, each resetting more than the last.
Automation, which you earn along the way, takes over the buying, the zones, the tournament and, under conditions you set, the rebirths themselves.

It is at version 0.9.4, still marked beta.
The same build is on itch.io and Game Jolt, and galaxy.click and IncrementalDB list it.

![The exploration screen: the Jungle Village map with its cleared zones, and the nine regions of World 1 with how much of each is done](/images/projects/odyssos/exploration.png)

## Why I built it

I hate being overwhelmed by a thousand menus and options when I start a game, and I believe most players do too.
The plan from the start was a game that unfolds gradually, so a lot of the work went into the interface and the tutorial opening up a piece at a time.

I had also never released a game, and I wanted this one published and in front of as many people as I could.

## Reception

It took the better part of a year, and I released it in March 2024.
Reviews were mixed, and the negative ones were almost all about balancing.
The praise was for the gameplay, and players logged a lot of hours: by November 2026 galaxy.click alone counted about 18,000 plays and 16,000 hours.

Version 0.9.0, in October 2026, was the first update since July 2024.
It included a full balancing pass, added the second and third rebirth tiers and the Divine realm, and gave Worlds 4 to 13 real costs.
Four patches followed within eight days, working through player reports going back to March 2024.

## Problems and fixes

### Runaway numbers

In the 2024 build, multipliers jumped hundreds of orders of magnitude in seconds and then stalled in World 2, and the engine silently threw away every multiplier above 1e30.
Version 0.9.0 removed that cap and rebuilt production so each order of magnitude takes a little longer to reach than the last.

### Offline progress

Idle gains have to account for autobuying, unlocks and compounding production.
The catch-up runs the same code as live play, in long steps while little changes and short ones while income climbs.
Eight hours offline on a late save used to take 276 seconds to process; it now takes 7.5.

### Old saves have to keep loading

Saves from the 2024 build still load, and a save it can't read is backed up instead of overwritten.
Only what can't be recomputed is saved, which made saves about 55% smaller.

### One upgrade, many targets

An upgrade can affect one training, a whole realm, or every feature of a kind, and the order matters.
Each feature keeps the modifiers that target it in a list sorted by priority.

### Measuring pacing

A bot plays the real game by fixed rules, and it clears all 1,310 zones in about 24 simulated hours.
It plays worse than an engaged player: one finished 0.9.0 in 9 hours.

## Limits

- It still needs balancing. The last upgrade track of the third rebirth tier runs on placeholder numbers.
- The late game comes down to timing rebirths with everything automated. That is the sharpest recent complaint, and the 0.9 fixes moved the galaxy.click rating only from 3.1 to 3.2.
- The content ends partway through World 13, and whether to finish the rest is undecided.
- Saves live only in the browser. Clearing the site's data loses the game unless you exported a save first.
