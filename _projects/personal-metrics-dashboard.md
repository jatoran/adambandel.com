---
title: Personal Metrics Dashboard
summary: A self-hosted database and dashboard that merges my wearable, screen-time, habit, mood and location data into one row per day
started: 2025-11-30
updated: 2026-11-08
private: true
stack:
  - Python
  - DuckDB
  - Pandas
  - FastAPI
  - React
  - TypeScript
  - ECharts
  - scikit-learn
  - statsmodels
  - Docker
---

![The Sleep page with made-up data: averages over three months in cards, the sleep stages of each night, and the average split between them](/images/projects/personal-metrics-dashboard/sleep.png)

It pulls my health, screen-time and habit data into one DuckDB warehouse and looks for relationships between them.
It runs on my home server, and every source I still use syncs on its own.
The numbers in the picture are made up.

On 8 November 2026 the main table covered 4,822 days, from August 2013 to that day, in 207 columns.
The largest raw table held 30 million heart-rate readings.

## Why I built it

Health and productivity data is spread across dozens of apps and devices, each with its own export format.
Checking how sleep affects the next day's productivity, or how exercise affects mood over time, means a lot of manual data wrangling.

The first version, in November 2025, was a set of parser scripts with a Streamlit dashboard.
An audit in June 2026 found every stream in it out of date, heart rate by 655 days, because each one depended on a manual export.
I rebuilt it around automatic feeds and a page that shows which sources are stale.

## Where the data comes from

| Data | Source | How often |
|------|--------|-----------|
| Heart rate, sleep, activity | Fitbit tracker, through Google Health | Hourly |
| Sleep score, device temperature | Google Takeout | Monthly |
| Screen time | ActivityWatch on PC and phone | Nightly |
| Habits, calories, mood, workouts | [Habit Ledger](/projects/habit-ledger/) | Hourly |
| Location | GPSLogger on my phone | Hourly |
| Weight | Smart scale, through Health Connect | Nothing since August |
| Weather | Open-Meteo | Daily |
| Old history | RescueTime, App Usage, Daylio, KeepTrack, Google location history | Once, by hand |

## What it found

These come from a separate statistical analysis that tests the history with several methods.
It is not scheduled, and it was last run on 27 June 2026.

- More screen use one day goes with less sleep that night. It is the one relationship every method agreed on.
- The cost is concentrated in night-time screen use and in coding, gaming and AI tools. Video did not show it.
- Neighboring days are so alike that the data holds about an eighth as many independent observations as it has days. Several correlations that look significant on raw day counts do not survive that correction.
- Next-day forecasting is weak, and no series has a weekly cycle.
- All of it is correlational. A randomized late-night screen cutoff is the experiment that would test the first finding.

The dashboard also compares any two daily metrics at lags of up to 14 days, and scans every metric against one you pick, corrected for the hundreds of comparisons that makes.

## Problems and fixes

### When a day starts

A day runs from 5 AM to 5 AM local time, so screen use at 1 AM counts toward the evening before it.
The old version handled it three different ways, and because ActivityWatch stores UTC, about 14% of screen time was filed on the wrong day.
Every daily table now gets its day from one function.

### Overlapping sources

ActivityWatch and RescueTime both tracked my computer for a while, so one source wins per device per day.
The Android watcher also wrote the same event several times, which had inflated phone screen time for 2025 by about 26%.
Events are now trimmed so a device shows one window at a time.

### Re-runs that duplicated data

One full re-ingest took the ActivityWatch table from 6.8 million rows to 15 million.
The new parsers check for existing rows first, so running one again adds nothing.
The parsers for old exports still don't, so those are run by hand.

### A source that stalled quietly

After a phone switch, Habit Ledger stopped writing its log from 8 September to 3 October 2026 while the sync still reported everything was fine.
The freshness page missed it, because habits only went stale after 30 days.
A source logged every day now goes stale after 3.

### Workout notes in shorthand

I log workouts as things like `60-h-gym` or `3mi @12pace`.
A model turned all 1,012 old notes into structured sessions once, and a rule-based parser handles every new one.
On the 66 most recent notes the two agreed on every field checked.

## Limits

- It is single-user, with no login, and only reachable on my own network.
- Phone screen time before 15 August 2026 is roughly half of real use, because the old Android watcher missed some of it. There is also a gap from 10 September to 28 October 2026.
- GPS logging gives raw points only, so place visits and travel distance have been empty since June 2026. Location days still start at 5 AM UTC instead of local time.
- The sleep score and device temperature depend on a monthly export that ends around September 2027.
