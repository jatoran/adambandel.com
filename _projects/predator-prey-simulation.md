---
title: Predator-Prey Neural Net Simulation
summary: A simulation of predators and prey whose behavior comes from small neural networks that evolve over generations
started: 2025-05-19
updated: 2025-05-21
stack:
  - Python
  - PyGame
  - ModernGL
  - NumPy
---

![Prey in blue, predators in red and scavengers in white among green plants, with the population counts in the corner](/images/projects/predator-prey-simulation/simulation.png)

Prey look for food and run from predators, and predators hunt to survive.
Every creature is driven by its own small neural network, and nothing is trained: the weights are part of its genome, so behavior is inherited, mutated and selected.

The world has generated terrain, weather that shifts between sun, rain, drought and cold snaps, and a day/night cycle.

## Why I built it

Artificial life simulations often rely on hand-coded behavior, which produces predictable outcomes.
I wanted to see whether survival strategies could come out of neural networks shaped by natural selection instead of training.

## What happens

- Prey evolve to move faster when there are a lot of predators.
- Predators evolve better perception when prey get harder to catch.
- Rain makes plants spawn 1.5 times as fast, and that abundance drives population cycles.

The networks are tiny, 4-5 inputs and 5 outputs, and evolution alone still gets them to strategies that work.

## How it works

- A prey's network takes in hunger, fear, light and the distance to food. It outputs how much to weigh food, fleeing, mating, walls and wandering.
- Offspring get the average of their parents' weights, with a 10% mutation rate.
- There are two renderers: PyGame, and OpenGL for larger populations.

## Problems and fixes

- Finding each creature's neighbors dropped frames past 200 entities. A spatial grid replaced checking every pair.
- Early runs ended in mass extinction. Stable cycles took a lot of tuning of energy costs, reproduction thresholds and perception.
- Telling when a population has drifted into something distinct means clustering the genomes. That runs in the background so it doesn't cause stutters.
