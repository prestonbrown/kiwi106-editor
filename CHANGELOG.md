# Changelog

This project follows the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) layout.

## [Unreleased]

## [0.4.0-beta.1] - 2026-12-29

- The desktop app updates the synth's firmware on Linux and Mac: **UPDATE FIRMWARE** in Diagnostics checks the files and walks you through it.
- Diagnostics shows the firmware, boot loader and build of the synth, and the state of the connection.
- Global has a **REAR KNOB** key: it hands the tuning back to the knob on the synth.
- The Library opens patches from Vyzex Kiwi-106 libraries (`.SQS`), with **IMPORT FILE** or beside a group with **OPEN FILE**.
- Library and Global fit tablets: bigger keys and text, and all 64 patches of a group on one page.
- Fixed: on a touch screen, scrolling the Library with a finger could swap two patches.

## [0.3.1-beta.1] - 2026-12-29

- Imported Juno-106 patches sound much closer to the original: envelopes, filter, LFO and pulse width are matched to recordings of a Juno-106.
- Imported Juno-106 patches with a very wide filter sweep, such as Helicopter, send the mod wheel to the filter. Push it up for the full sweep.
- The [manual](https://prestonbrown.github.io/kiwi106-editor/manual/#firmware) shows how to update the synth's firmware, step by step.
- The desktop app passes a drum machine's clock on to the Kiwi more evenly.
- Fixed: with firmware 2.07, the editor did not notice that memory protect was on, and a backup left out the list of global settings.
- Fixed: storing a patch that has its sequencer on could change which sequence it loads.
- Fixed: storing a patch, or reading or writing in the Library, could wipe a sequence being edited on the synth.

## [0.3.0-beta.2] - 2026-12-27

- Library: choose several patches and drag them to swap or copy. Nothing is stored until you press **Write**, and **Undo** steps back.
- Library: find a patch by name in all 8 groups.
- Library: two groups side by side, or an opened `.syx` file beside one, to copy patches across.
- Library: an import can be added while other changes wait. The editor warns before closing with changes not on the synth.
- Patch numbers read as group, then bank and patch as on the synth: 2-35.
- Fixed: accented letters in names lose the accent, not the letter: "Café" is stored as "Cafe".
- Fixed: saved settings that cannot be read no longer stop the page or the connection.
- Fixed: settings that change from step to step keep changing after a reconnect, without opening the Sequence page again.
- Fixed: with many settings changing on every step, the last ones could reach the synth after their step had begun.

## [0.3.0-beta.1] - 2026-12-27

- The editor as a VST3 and AU plugin: play the Kiwi-106 from a track, automate its settings, and keep the sound with the song. The Windows plugin has not been tested with a synth yet.
- The Modern view has a new look on all its pages, with lit keys, glowing faders and an LED display. The envelope and LFO drawings move as you play.
- Fixed: "The synth did not answer" stayed on screen after starting the demo synth.
- Fixed: many quick changes in a row could make the synth play notes nobody pressed.

## [0.2.0-beta.1] - 2026-12-27

- A Sequence page: draw sequences on a grid while they play, record steps from the keys, set levels for MIDI OUT, and store them in any slot.
- Settings such as cutoff, glide and envelope times can change from step to step. These changes play from the editor; the synth cannot store them.
- Patterns can be edited, named and stored.
- **Write** can store in another place: press it, choose the number or the keys, and press it again.
- Sequences can be opened from and saved to MIDI files.
- Envelope 2 and LFO 2 have their own sliders in the Full and Medium views, so you can work on both without changing pages.
- A [manual](https://prestonbrown.github.io/kiwi106-editor/manual/), and seven more [tutorials](https://prestonbrown.github.io/kiwi106-editor/learn/): two pads, two bass lines, and three made with the Sequence page.
- Fixed in the tutorials: a rest in the octave bass download, and the advice on glide. Higher values glide more slowly.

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
