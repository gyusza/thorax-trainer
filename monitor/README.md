# Ski Machine Monitor

Basic browser app for the NRTHRN Strong / Nordic Strong / Thorax Trainer ski machine.
This folder is an addition to a fork of jhelweg-lab/thorax-trainer, whose own files are unchanged.
Everything is in `index.html`: no build step, no dependencies, nothing leaves the browser.

Status: tested with a simulated machine only, not yet with a real one.

## Try it

1. Open https://ski.gyula.dk in Chrome or Edge (computer or Android), or in the Bluefy app on iPhone/iPad.
   Safari has no Web Bluetooth. On a computer you can also run `python3 -m http.server 8000` in this folder
   and open http://localhost:8000.
2. Close the official app. The machine accepts one connection at a time.
3. Pull the handles a few times to wake the machine, press Connect and pick `NSTR…` or `Thorex…`.
4. Not listed? Tick "List every Bluetooth device" under Connection details.

If it connects but the numbers look wrong, download the recording and keep the connection details text.

## Protocol

Found by jhelweg-lab, https://github.com/jhelweg-lab/thorax-trainer. The code in this folder is written separately.

| What | UUID |
|---|---|
| Service | `902958ce-5516-459d-91a3-40e0e73ac884` |
| Flywheel speed, notify, uint16 little-endian, about every 60 ms | starts with `512387b1` |
| Machine name, read, text | starts with `12ef73c5` |

The machine sends only flywheel speed. Stroke rate, watts, speed and distance are calculated here, using
that project's calibration constants, so watts and distance are estimates and may differ from the official app.
The app never writes to the machine.

## Test

`node test.mjs` checks the calculations against a simulated flywheel with known watts.
