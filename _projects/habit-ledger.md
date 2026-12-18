---
title: Habit Ledger
summary: An Android app for logging habits and activities from home screen widgets, stored on the phone and exported as JSON
started: 2025-08-14
updated: 2025-08-28
stack:
  - Kotlin
  - Jetpack Compose
  - Room (SQLite)
  - WorkManager
  - Glance AppWidget
---

![Six tracker widgets on a home screen, the list of trackers in the app, and the history of the Reading tracker, with example entries](/images/projects/habit-ledger/phone.png)

It tracks anything from daily water intake and exercise to mood, weight and custom events.
There are five tracker types: quantity, counter, event, note and choice.
Each tracker can have its own home screen widget, and reminders run on a schedule.

It isn't on the Play Store; it's a personal APK.

## Why I built it

I've been part of the quantified self movement for over a decade, and I love tracking information about myself.
ActivityWatch tracks my computer history, Fitbit tracks sleep, and the rest I track by hand: habits, exercise, and events like reading or meditation.

For a very long time I used KeepTrack for that, and its JSON, CSV and text exports are horribly formatted.
I need clean data I can put into my [metrics dashboard](/projects/personal-metrics-dashboard/) and parse over time, tens of thousands of data points.
I also needed a very easy form of entry.

## How it works

- The counter widget has two halves, minus on the left and plus on the right, so a meal or an activity is logged in seconds without opening the app.
- Everything is stored on the phone.
- Data exports to JSON, and an incremental backup mirrors it to NDJSON.
- A reminder can skip itself if the thing was already logged that day.

## Problems and fixes

- An entry can be backdated or dated in the future, and a future reset would break a counter's total. Future times are cut back to now.
- Travel or daylight saving could move an entry to a different day. Each entry stores its time zone offset when it is created, so it stays on the day it was logged.
