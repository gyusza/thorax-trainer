# Ski Machine Monitor

Browser training app for the NRTHRN Strong / Nordic Strong / Thorax Trainer ski machine. Live at https://ski.gyula.dk.
This folder is an addition to a fork of jhelweg-lab/thorax-trainer, whose own files are unchanged.
No build step and no dependencies. Tested with a simulated machine only, not yet with a real one.

## Use

Chrome or Edge on a computer or Android, or the Bluefy app on iPhone/iPad (Safari has no Web Bluetooth).
Close the official app first, since the machine accepts one connection. Pull the handles to wake it, then press Connect.

- **Train**: free session, time goal, distance goal, recommendations.
- **Workouts**: 13 built-in workouts, search and filters, saved workouts, and an interval builder.
- **Plans**: three training plans with calendar export, and monthly challenges.
- **Activity**: history, power and heart-rate charts, records, levels, trophies. Exports TCX (Strava) and CSV.
- **Settings**: threshold power, sounds, Spotify, backup, connection log.

Everything is stored in the browser. Nothing is sent anywhere except to Spotify, if you connect it.

## Workout text format

The builder has a form and a text view. Text can hold several workouts, each starting with `#`.

    # Threshold 4 x 4
    level: Intermediate
    focus: Threshold
    playlist: https://open.spotify.com/playlist/...
    5:00 Warm up | 50-60% | M3
    4x [
      4:00 Hard | 180-200W | 45spm | M6 | song: Title – Artist https://open.spotify.com/track/... @0:30
      2:00 Easy | <120W | <150bpm
    ]

Lengths: `4:00`, `45s`, `3min`, `500m`, `2km`, `open`. Targets: `180-200W`, `95-105%` of threshold, `45spm` or `F45`,
`150-160bpm`, `M6` (resistance, shown only). Ranges can be `<120` or `>200`. Repeats can also be written on one line:
`3x [1:00 Hard M7 F45, 0:30 Rest]`.

## Spotify

Needs Premium and your own free Client ID (steps are in Settings). The redirect URI is `https://ski.gyula.dk/`.
The app remote-controls Spotify on your phone or another device. An interval with a song starts that song;
other intervals continue the playlist where it left off. Spotify's own generated mixes can't be read by apps.

## Polar

A Polar watch with heart rate sharing can send live heart rate to this app while it records its own session (not yet tried).
Polar's AccessLink API (v3 and v4) is read-only and Polar Flow has no session import, so distance has to be typed into
Flow. Each finished session has a button that copies it.

## Protocol

Found by jhelweg-lab, https://github.com/jhelweg-lab/thorax-trainer. The code in this folder is written separately.

| What | UUID |
|---|---|
| Service | `902958ce-5516-459d-91a3-40e0e73ac884` |
| Flywheel speed, notify, uint16 little-endian, about every 60 ms | starts with `512387b1` |
| Machine name, read, text | starts with `12ef73c5` |

The machine sends only flywheel speed. Stroke rate, watts, speed and distance are calculated here with that project's
calibration constants, so they are estimates. The app never writes to the machine.

## Develop

`node test.mjs` tests the calculations, text format, interval engine and records.
`python3 serve.py 8000 .` serves the folder at http://127.0.0.1:8000.
