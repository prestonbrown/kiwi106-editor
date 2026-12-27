# Changelog

This project follows the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) layout.

## [Unreleased]

- Envelope 2 and LFO 2 have their own sliders in the Full and Medium views, so you can work on both without changing pages.

## [0.1.0-beta.2] - 2026-12-26

- The Mac app is signed and checked by Apple, so it opens without the security warning.

## [0.1.0-beta.1] - 2026-12-26

First public beta. Unofficial, and not affiliated with Kiwitechnics or Roland.

### Editing

- Finds the Kiwi-106 on any MIDI port pair, and finds it again when a cable or interface returns.
- Every patch setting changes the sound on the synth as you move it.
- Global settings.
- Follows a drum machine's MIDI clock.
- A demo mode with a virtual synth, for looking around with nothing connected.

### Library

- Read, store, import and export patches as `.syx` files.
- Backup of patches, patterns and sequences to one file, with restore. Global settings can be saved as a text list.
- Open Juno-106 patch files: one patch into the edit buffer, or a bank into the library.
- Load a sequence file into the synth's edit buffer.

### Synth panel

- A Modern view, the default, with every setting on one flat page: typed values, undo, A/B, setting search, curves
  you can drag, and on-screen keys that play chords by touch.
- Front panel views in Essential, Medium and Full layouts, with a playable keyboard.
- Optional Aged and Jupiter looks for the panel.

### Sequences and patterns

- Pattern and sequence names read from the synth and shown in the editor.

### Diagnostics

- A scope on the synth's audio output.
- A test that finds silent or out-of-tune voices.
- Calibration targets and trimmer numbers.
- A MIDI log.
- Diagnostics and the MIDI log are under Tools in the View menu.

### In the browser

- The same editor runs in Chrome or Edge, with nothing to install.

### Desktop app

- Linux, Windows and macOS apps with their own MIDI, so no browser is needed. The builds are unsigned.
