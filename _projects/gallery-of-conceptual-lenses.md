---
title: Gallery of Conceptual Lenses
summary: A brainstorming tool that picks perspectives relevant to a problem but as far apart from each other as possible
started: 2025-05-18
updated: 2025-11-26
stack:
  - Python
  - FastAPI
  - Svelte
  - OpenAI Embeddings
  - NumPy
  - scikit-learn
---

![A question about getting teenagers into a small-town library, and the eight lenses picked for it, each with how relevant and how different it is](/images/projects/gallery-of-conceptual-lenses/lenses.png)

You give it a problem, and it picks a set of lenses: disciplines, philosophies, reasoning modes, cognitive biases and so on, from a taxonomy of more than 1,000 concepts in 12 categories.
The chosen lenses go into a prompt template, so a model can work the problem from each of them.

Each lens has to be relevant to the problem, and together they have to be as far apart from each other as possible.
That's the reverse of semantic search, which returns whatever is closest.

## Why I built it

One day I spent a long time researching prompt engineering and latent space, and went down a side rabbit hole: how do you extend a model's horizon?

A prompt only activates the parts of a model that relate to it, and a lot of the latent space goes unused.
That's generally good, because it gives you something related to what you asked.
But if you want the model to be more creative, you want it searching through things as different from the prompt as possible.

## How it works

1. The problem is embedded with OpenAI's `text-embedding-3-large`. The taxonomy is embedded once and cached, so a new problem needs one embedding call.
2. Lenses that aren't relevant enough to the problem are dropped.
3. It starts from the lens most similar to the problem, then keeps adding whichever remaining one is farthest from its nearest already-chosen lens. Any two lenses have to be at least 0.15 cosine distance apart.

A 2D plot lays the picks out around the problem, and a bar chart shows how far each one is from its nearest neighbor.
It runs as a local web page, or from the command line.

## Problems and fixes

- Lenses can be combined across categories, and that multiplies fast. Random sampling caps the pool at 10,000 combinations by default, with every combination equally likely to make it in.
- A combination like "Game Theory × Deep Ecology" has no embedding of its own, so its vector is the average of its parts. To keep noisy ones from passing as relevant, the relevance threshold rises with each part beyond two.

## Limits

Working from lenses that far apart makes the model less focused.
But when I want it to think outside the box or take several approaches to something, I've found it a great tool for brainstorming.
