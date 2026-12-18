---
title: Music Analyzer
summary: Turns a song playing on a Windows PC, or an uploaded file, into a prompt for the AI music generator Suno
started: 2026-01-02
updated: 2026-06-20
stack:
  - Python
  - PyTorch
  - FastAPI
  - Transformers
  - librosa
  - Demucs
  - Chart.js
  - Gemini
  - DeepSeek
---

![The live page during a test tune, with tempo, key, chord, section and pitch at the top, and charts of tempo, key, chord and pitch over time below](/images/projects/music-analyzer/live.png)

Record a song from start to finish, or upload a file, and it writes a Suno v5 prompt: the Style field, the lyrics or a section-by-section arrangement, and a list of styles to avoid.
While a song plays, a browser page shows the live analysis, updated up to 10 times a second.

## Why I built it

A good prompt for a music generator has to describe a song's genre, instruments, tempo, key, production style and emotional arc.
Doing that by hand is tedious and often inaccurate.
The existing tools either did one thing, like beat detection, or only worked offline, and none of them analyzed all of this live and wrote the result as a prompt.

## How it works

1. Live analysis always runs AST, a model that recognizes sounds, and measures the spectrum. More can be switched on: CLAP for matching the sound to 306 plain-language labels, such as genres, CREPE for pitch, Demucs for separating the instruments, emotion2vec for mood, and beat and chord tracking.
2. When the recording stops, a pass over the whole file measures tempo, key, stem balance and loudness once.
3. Gemini 3 Flash listens to the audio and returns the genres, instruments, drums, vocals and structure. It gets the whole track up to 200 seconds, and otherwise the first 90 seconds plus a minute from the middle and a minute from the end.
4. Where the sources disagree, they are trusted in a fixed order: any guidance you gave before the analysis, then Gemini, then the measured numbers, then the local models. Each field records which source won.
5. DeepSeek V4 Pro writes the prompt in two calls, one for the style and one for the lyrics or arrangement.

DeepSeek gets a profile for every section instead of one set of tags for the track, so a nine-minute song comes out as about nine parts with their own dynamics and instruments.
One-click corrections, like "make it instrumental" or "no drums", run it again.
Gemini and DeepSeek are both called through my [Generative Gateway](/projects/generative-gateway/).

## Problems and fixes

### Local models getting it wrong

Demucs heard synth bass as drums, a lead synth read as singing, and CLAP called one track ambient electronic, trap, heavy metal, grunge and punk.
Gemini is much better at those calls, so since June 2026 the local models are a cross-check and drive the live page.

### Missed drums

Gemini still missed drums when the beat came in after an ambient intro.
The first excerpt it gets is now 90 seconds instead of 60, and its instructions ask where the beat enters.

### Short, generic lyrics

The first LLM version wrote the whole prompt in one 2,048-token call, and the lyrics ran out of room.
Splitting it into two calls, each with its own budget, fixed that.

### Recordings cut short

A nine-minute recording could come out about a minute long, because capture stopped whenever the browser tab disconnected.
Capture now runs on its own, separate from the tab.

### Running out of GPU memory

Five or more models at once don't fit.
Models load only when switched on, and the heavier ones run on every third or fifth frame.

## Limits

- No real tracks have been labeled for the test script yet, so its accuracy on real music has not been measured. The whole-file measurements were checked on synthetic audio, like a click track and a drone.
- Windows only, and the local models are set up for an NVIDIA GPU.
- Without my Generative Gateway running, a simpler rule-based builder writes the prompt, with no Gemini listening behind it.
- The audio kept from a recording is capped at about 12 minutes, and uploads at 50 MB.
- It is single-user and runs on localhost.
