---
title: Galaxy Sim
summary: A space strategy simulation that plays itself, with ten AI factions colonizing, researching, fighting and making alliances
started: 2025-05-19
updated: 2026-01-05
stack:
  - Python
  - Pygame
---

![Star systems and fleets in their factions' colors, with the ten factions ranked by strength on the right](/images/projects/galaxy-sim/galaxy.png)

There is no player.
Ten factions compete in real time for a procedurally generated spiral galaxy, and everything that happens comes from their own decisions.

## Why I built it

Traditional 4X strategy games (explore, expand, exploit, exterminate) use scripted AI, and it gets predictable after a few playthroughs.
I wanted to find out whether splitting a faction's decisions across specialized modules would produce something unpredictable enough to be worth watching.

## How it works

- Each faction has five AI modules: empire, military, economy, research and diplomacy. Each one proposes actions in its own area.
- An orchestrator drops what the faction can't afford, resolves conflicts between proposals, and sets the order they run in.
- Factions differ in personality (aggressiveness, defensiveness, desire to expand), in their economies, and in the research paths they prefer.
- Ships, structures, technologies and factions are defined in JSON, which made balancing much faster.

Factions form alliances against whichever one is dominant, switch to wiping out rivals once they have an overwhelming advantage, and change where they expand based on threats at their borders.

## Problems and fixes

- The modules proposed conflicting actions, like the economic AI building farms while the military AI needed ships. Higher-priority actions now reserve their resources first.
- Early combat was deterministic and boring. Now scouts raise destroyer damage, a much larger force deals bonus damage, and battles run over several rounds.
- Checking the distance between every fleet and every system stuttered as the galaxy grew. A sector-based spatial index fixed it.
