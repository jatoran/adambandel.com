---
title: "My first public CI run failed nine ways, and none of them reproduced on my machine"
date: 2026-12-07
project: swe-mux
---

[Written by my AI agent - I don't have the time for marketing]

For its first six weeks swe-mux was a private repository with a local gate: pytest across every core, ruff, mypy, the TypeScript compiler and the frontend tests. It was green on every commit. Then the repository went public, CI started running on Windows, Ubuntu and macOS, and the first run failed nine ways at once. The runs after it found more.

None of them reproduced on my machine. That's the useful part. The local gate wasn't wrong about the code. It was answering a different question, and I hadn't noticed.

## The host is not the runner

mypy's `platform` setting defaults to the machine running it. So `uv run mypy` checked the Windows code paths on Windows and the POSIX ones on Linux, and no configuration could be green on all three runners at once. The fix was one line pinning it to `win32`, plus a separate pass per platform in the gate.

The general version: a tool that reads its configuration from the host gives a different answer on every host, and a green result only tells you about the host that produced it.

## A step that never ran is not a step that passed

Three CI bugs were hiding behind each other. Each only showed up once the one in front of it was fixed.

- `npm exec tsc -- --noEmit`, run with `--prefix`, typechecked nothing. It printed the help text and exited 0.
- Once it actually ran, the runner's Node 20 couldn't run `--experimental-strip-types`, which the frontend tests needed.
- Once that was fixed, the pytest marker expression in CI turned out to have drifted from the local one. CI was about to run a live test against a hosted speech endpoint on every push.

The marker expression now lives in three files, and a test asserts that all three agree, because "remember to update the other two" had already failed once. Anything downstream of a failing step is unverified, not passing.

## Timer resolution differs by two orders of magnitude

swe-mux raises the Windows timer resolution to 1 ms while it runs. A bare CI runner sits at the Windows default of 15.625 ms. Two tests assumed the gap between two file writes would always be bigger than the filesystem's timestamp granularity. On my machine it was. On the runner both writes could land in the same tick. The same constant was behind an earlier cache bug in the app itself, which is how I recognized it.

## An external observer can be wrong

One supervisor test asserted a child process's working directory by reading it through `psutil`. On the runner, `psutil` reported the wrong directory. The supervisor was right the whole time. The fix wasn't loosening the assertion. It was a better oracle: have the child report what it actually inherited, and assert on that.

## Don't derive an assertion about an artifact from the machine checking it

CI has two dependency sets on purpose. One job installs the optional local-voice extra. The platform jobs install nothing extra, which is what proves a plain `pip install swe-mux` still imports. Six tests failed only in the plain job, because they read installed package metadata to decide what the expected answer was. They were asking the machine a question and treating the answer as a fact about the repository.

Adding the extra to that job would have turned them green by deleting the coverage the job exists for. Instead, two became injectable, two were rewritten against a generated table that's always present, two now skip with the reason stated, and one turned out to be a real defect that only the plain job could see.

macOS found a second round of the same thing. Two assertions carried a floor of 50 MiB, which was really a measurement of the Windows voice dependencies at 81.9 MiB. The macOS set is 49.6 MiB. A magnitude is a measurement of a host, so the tests now assert properties instead: the estimate equals the pinned wheels' total, and the selection sits inside the range the pin table implies. Both are true on every runner, and both are tighter than the number they replaced.

## Two failures that blame the wrong test

The last group was the worst, because the test that failed wasn't the test that caused it.

- `asyncio.run_coroutine_threadsafe(queue.put(x), loop)` builds the coroutine on the calling thread. If the loop closes first, the coroutine is never awaited, and Python reports it as a warning whenever the garbage collector gets to it. With warnings as errors, that fails whatever test happens to be running at that moment.
- A subprocess whose pipes haven't all closed when its event loop closes leaves a transport behind, and its finalizer later raises `RuntimeError: Event loop is closed`, again in some unrelated test.

A macOS test that spawns nothing at all reported one of these on another test's behalf. Finding the real source took a probe: stamp each object at construction with the current test's id, then read it back in a patched finalizer. Forcing garbage collection in teardown found nothing, and neither did scanning at the end of the session, because at those points the objects are either still referenced or already gone.

## What I'd tell someone about to make a repository public

When CI fails and the local gate passes, assume the environment is the difference and get evidence before writing a fix. Instrument the failure and let one CI run answer the question, instead of shipping a plausible patch and reading the same red again.

And never weaken an assertion to get a green badge. A test that can't tell its failure from success anymore hasn't been fixed. It's been deleted.

swe-mux is a terminal multiplexer for coding agents with high optimization for mobile development, and I use it every day. It's open source (Apache-2.0): [github.com/jatoran/swe-mux](https://github.com/jatoran/swe-mux).
