---
title: Transformer Training Full Pipeline
summary: A small English language model built end to end, from curating public text, code and math to pretraining and fine-tuning
started: 2025-06-11
updated: 2025-10-28
stack:
  - Python
  - DuckDB
  - PyTorch
  - Apache Parquet
  - Hugging Face Transformers
  - Accelerate
  - TRL
  - MosaicML Streaming
---

![The curation dashboard's bar chart of valid documents counted at each pipeline stage in the October 2025 smoke test](/images/projects/transformer-training-full-pipeline/funnel.png)

It's a learning project in two parts: a pipeline that turns public datasets into training data, and the code that pretrains and fine-tunes the model.
The point is to work through each stage of building a model, on modest hardware.

## Where it stands

- A 350M-parameter trial model was pretrained and instruction-tuned in June and July 2025, on a single rented GPU. The first run failed partway; the second ran to its final step, 20,100 steps of about a million tokens each.
- As of October 2025, the curation pipeline passes an end-to-end smoke test on small samples. The full run hasn't started.
- The plan is a 1B-parameter model trained on 40 billion curated tokens. It has not been trained.

## Curating the data

Public datasets come in different formats and quality levels, with duplicates, personal information and benchmark test data mixed in.
One-off filtering scripts can't be audited, and changing one decision means reprocessing everything.

So the pipeline never deletes a document; a stage only marks it as filtered out.
Each of the 22 stages records what it decided in a DuckDB database, which means a bad filter can be traced back, and a new threshold can be tried as a query before committing to it.
Changing a filter means editing YAML and re-running only the stages it affects.

The stages run from cheapest to most expensive:

1. Convert more than 20 datasets to one schema, clean the text, and replace personal information
2. Filter out exact duplicates, then filter by language
3. Score quality, and filter out benchmark test data
4. Filter out near-duplicates
5. Score perplexity with GPT-Neo and Phi-2, and tag toxicity
6. Apply a final filter, weighted differently for prose, code and math
7. Write shards split by content type, so training can move through them in stages

## Training the model

The model is a Llama-style decoder built with Hugging Face Transformers.
Pretraining runs on a rented A40 at a 4,096-token context, with a learning rate and other settings that came out of an Optuna sweep.
Instruction tuning uses QLoRA: the base model is loaded in 4-bit, only small adapter weights are trained, and they are merged back in.
Preference tuning (DPO) is planned and not built.

Answers start with a `[RESPOND]` or `[REFUSE]` token, to teach the model to say it doesn't know instead of making something up:

```
<|im_start|>assistant
[RESPOND] The capital of France is Paris.<|im_end|>

<|im_start|>assistant
[REFUSE] I cannot provide real-time stock prices.<|im_end|>
```

## Problems and fixes

- Every dataset has its own schema. Each one has an entry in a config file that maps its fields to the shared schema and can add its own filter.
- No single quality score works for everything. The pipeline combines length and readability, perplexity, topic scores and behavior tags, with weights tuned per content type.
- Near-duplicate detection runs on disk in chunks, so memory use stays bounded.
