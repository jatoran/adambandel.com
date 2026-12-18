---
title: Gallery of Conceptual Lenses
summary: A brainstorming tool that picks perspectives relevant to a problem but as far apart from each other as possible
started: 2025-05-18
updated: 2026-11-26
stack:
  - Python
  - FastAPI
  - Svelte
  - OpenAI Embeddings
  - NumPy
  - scikit-learn
---

![A question about getting teenagers into a small-town library, and the eight lenses picked for it, each with how relevant and how different it is](/images/projects/gallery-of-conceptual-lenses/lenses.png)

You give it a problem, and it picks a set of lenses: disciplines, philosophies, reasoning modes, cognitive biases and so on, from a taxonomy of about 1,600 concepts in 12 categories.
A model then works the problem from each lens on its own, and a second one combines the answers.

Each lens has to be relevant to the problem, and together they have to be as far apart from each other as possible.
That's the reverse of semantic search, which returns whatever is closest.

## Why I built it

One day I spent a long time researching prompt engineering and latent space, and went down a side rabbit hole: how do you extend a model's horizon?

A prompt only activates the parts of a model that relate to it, and a lot of the latent space goes unused.
That's generally good, because it gives you something related to what you asked.
But if you want the model to be more creative, you want it searching through things as different from the prompt as possible.

## How it works

1. The problem is embedded with OpenAI's `text-embedding-3-large`, along with eight questions about it, such as who it affects and what caused it. The taxonomy is embedded once and cached.
2. Concepts that aren't relevant enough to any of those are dropped, and a lens built from the rest has to be relevant to the problem itself.
3. It starts from the lens most similar to the problem, then keeps adding the one with the best score. The score weighs relevance to the problem, distance from the lenses already chosen, and how much of the taxonomy it adds that they don't cover.
4. It swaps lenses for as long as that improves the whole set.
5. The finished set is checked again: lenses too close together, too many of one kind, or too little of the taxonomy covered. A set that fails doesn't go to the models.

A mode sets the weights: balanced, exploratory, or decision-ready, which favors relevance.
A 2D plot lays the picks out around the problem, and a bar chart shows how far each one is from its nearest neighbor.
It runs as a local web page.

A command-line version, added in November 2026, needs no server and can also take the ideas you already have.
It picks lenses away from those, gives each lens to a cheap model, and ranks the answers by how far they land from what you started with and from each other.

## Problems and fixes

- Lenses can be combined across categories, and that multiplies fast. Random sampling caps the pool at 10,000 combinations by default, and more relevant concepts are picked more often.
- A combination has no embedding of its own, so it is first scored on the average of its parts. The average may not mean what the combination does, so the best 200 are embedded as a phrase, like "deep ecology applied through urban ecology", and scored again.

## Limits

Working from lenses that far apart makes the model less focused.
But when I want it to think outside the box or take several approaches to something, I've found it a great tool for brainstorming.
