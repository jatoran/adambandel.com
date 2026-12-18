---
title: InboxIt
summary: An Android app that emails notes, links and files to your own Gmail from a home screen widget or the share menu
started: 2024-01-26
updated: 2026-12-18
github: https://github.com/jatoran/inboxit
stack:
  - Kotlin
  - Android SDK
  - Gmail API
  - Google Sign-In
  - JavaMail
---

![The Add Note widget on a home screen, the note it opens with the keyboard up, and InboxIt in Android's share menu](/images/projects/inboxit/inboxit.png)

The widget opens a text box with the keyboard already up, and one more tap sends the note to your inbox.
A link, a photo or any other file shared to InboxIt from another app is emailed too, without opening a screen.

It's free and open source.
There is no app to download: you build it from the [GitHub repo](https://github.com/jatoran/inboxit) and connect it to your own Google Cloud project.

It was called InstaNote until November 2026.

## Why I built it

Writing something down on a phone usually means unlocking it, finding the app, waiting for it to load, tapping new note, and then typing.
By step three the thought is frequently gone.
Widget to keyboard is one step.

My inbox is already where things get processed, so there's no second place to remember to check.
I use it every day to send myself notes.

## How it works

- The app sends the email itself through the Gmail API, from your address to your address.
- It asks for one permission on the mailbox, `gmail.send`, so it can send email and cannot read any.
- Notes aren't kept on the phone. The copy in the inbox is the only one.

## Setting it up

You need a computer, a phone with Android 7.0 or newer, and a free Google Cloud project.
Google ties the permission to send mail to the key an app was signed with, so everyone who builds InboxIt needs a project of their own.
Google has a Personal mode for this, which takes one form, and then the Gmail API has to be turned on.
The [README](https://github.com/jatoran/inboxit#setup) has every step.

## Problems and fixes

- A send that failed closed the note and lost it. The note now stays on the screen until it has gone out.
- A file picked in a note was never attached. Android throws away the result of anything opened from a `singleInstance` screen, so the choice never came back. The note screen is `singleTask` now.
- Sharing something while a note was open brought the note back up and sent nothing. The share now goes out and the note is kept.

## Limits

- There's no Play Store version and no ready-made APK.
- Attachments can be 25 MB in total, which is Gmail's own limit.
- Nothing is queued. Without a connection a note stays on the screen, and a share has to be done again.
- Sign-in uses Google's older library for Android, which Google no longer supports.
