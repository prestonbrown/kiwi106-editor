# Kiwi-106 Editor

Free editor, sequencer, librarian and DAW plugin for the Kiwitechnics Kiwi-106 upgrade to the Roland Juno-106.
It also tests the synth's six voices and updates its firmware.

## Try it in your browser

- [Home page](https://prestonbrown.github.io/kiwi106-editor/)
- [Manual](https://prestonbrown.github.io/kiwi106-editor/manual/)
- [Tutorials](https://prestonbrown.github.io/kiwi106-editor/learn/)
- [Open the editor](https://prestonbrown.github.io/kiwi106-editor/app/)
- [Look around with the demo synth](https://prestonbrown.github.io/kiwi106-editor/app/?demo), no hardware needed

Use **Chrome or Edge**. Firefox is untested. Safari does not work.

**Unofficial. Not affiliated with or endorsed by Kiwitechnics or Roland.** Their names are used only to say what
the editor works with.

This is a beta. **Back up your synth first.**

The **Modern** view, the default, puts every setting on one page.

![The Modern view](docs/images/modern.png)

The front panel views look like the synth. Change views from the **View** menu at any time.

![The front panel view](docs/images/panel.png)

| Patch library | Diagnostics |
|---|---|
| ![Patch library](docs/images/library.png) | ![Diagnostics](docs/images/diagnostics.png) |

The pictures show the built-in demo synth.

## What you need

- A Juno-106 with the Kiwi-106 upgrade. Tested with firmware 2.04 and 2.07.
- A MIDI interface and two MIDI cables.
- Linux, Windows or macOS.

## Download

Get the file for your system from the [Releases](../../releases) page. The Windows build is
not signed, so Windows warns you the first time.

The beta has been used on Linux. The Windows and macOS builds have not been tested yet; reports are welcome.

### Windows

Download the file ending in `-setup.exe` and run it.

If "Windows protected your PC" appears, click **More info**, then **Run anyway**.

If Smart App Control is on (Windows 11), it can block unsigned apps with no way to allow one. Use the browser
version instead.

### macOS (Apple silicon and Intel)

1. Open the `.dmg` and drag the app into Applications.
2. Open the app. macOS asks once whether to open an app from the internet. Click **Open**.

### Linux

Built on Ubuntu 22.04; it needs a system at least that new.

- **AppImage:** make it executable (`chmod +x` and the file name) and run it. If it does not start, install FUSE 2
  (`libfuse2`, or `libfuse2t64` on newer Ubuntu).
- **Debian, Ubuntu, Pop!_OS:** `sudo apt install ./` and the `.deb` file name.
- **Fedora, openSUSE:** install the `.rpm` with `dnf` or `zypper`.

### VST3 and AU plugin

The same editor in your DAW, as a VST3 or, on a Mac, an AU. It sends the track's MIDI to the Kiwi-106, patch settings can
be automated, and the patch is saved with the project. Audio comes from the synth, not the plugin.

Get the file with `plugin` in its name from the [Releases](../../releases) page. Its `README.txt` says where to copy
the plugin. [How to use it](https://prestonbrown.github.io/kiwi106-editor/manual/#plugin).

Tested with a Kiwi-106 in Ableton Live 12 on a Mac. The Linux plugin has not been tried in a DAW, and the Windows
plugin not with a synth or a DAW.

### In a browser

Open <https://prestonbrown.github.io/kiwi106-editor/app/> in **Chrome or Edge** and allow MIDI access when asked.
Firefox also has Web MIDI and the editor accepts it, but we have not tested it. Safari does not work.

## Connect the synth

| From | To |
|---|---|
| Synth MIDI OUT | Interface MIDI IN |
| Interface MIDI OUT | Synth MIDI IN |

Start the editor and click **Connect**. Leave the ports on **Any** to try every pair.

If there is no reply, check that MIDI SysEx is on: Patch 1 (9) on the synth.

For Diagnostics (**View** menu, **Tools**), also run the synth's MONO output to an audio input of the computer.

To look around with no synth, click **Try the demo synth**.

## Back up your synth first

1. Open **Library** and click **BACK UP**.
2. Keep the `.syx` file somewhere safe.

The file holds the stored patches, patterns and sequences. **RESTORE** writes back the ones you choose.

Global settings are not included; note any you care about. After a backup, **SAVE SETTINGS .TXT** saves them as a
list you can read.

Storing a patch overwrites what is in that slot. It needs the synth's rear memory protect switch off; leave the
switch on until you mean to store.

## What works

- Editing patch parameters live.
- A VST3 and AU plugin with automation of every patch setting.
- The Modern view: every patch setting on one page, with typed values, undo, A/B, find and on-screen keys.
- Front panel views in Essential, Medium and Full layouts.
- Opening Juno-106 patch files: one patch into the edit buffer, or a bank into the library.
- Drawing sequences and patterns on a grid while they play, recording steps from the keys, and storing them.
- Changing settings such as cutoff and glide from step to step, with the editor connected.
- Opening sequences from MIDI files, and saving them.
- Storing a patch in another place.
- Editing global settings.
- Updating the synth's firmware, in the desktop app on Linux and Mac.
- Reading, storing, importing and exporting patches as `.syx` files.
- Opening the libraries of Vyzex Kiwi-106 (`.SQS`).
- Swapping and copying patches by drag or keys, with undo. Nothing is stored until you press **WRITE**.
- Finding patches by name in all 8 groups.
- Two groups side by side, or a `.syx` file beside one, to copy patches across.
- Loading a sequence file into the synth's edit buffer.
- Following a drum machine's MIDI clock.
- Backing up the synth to one file, and restoring patches, patterns and sequences from it.
- Diagnostics: a scope on the synth's audio, a test that finds silent or out-of-tune voices, and the calibration
  targets and trimmer numbers.
- A MIDI log. Diagnostics and the MIDI log are under **Tools** in the **View** menu.

## Known limits

- Beta: expect bugs, and keep your backup.
- Tested with one synth, on firmware 2.04 and 2.07.
- Backup and restore do not cover global settings.
- No automatic updates. Download new versions from the Releases page.
- The Windows build is not signed.
- The browser version is untested in Firefox and does not work in Safari.

## Report a problem

Open an [issue](../../issues) and fill in the bug report form. It asks for the firmware version, operating system
and MIDI interface.

## More

- [Notes on how the Kiwi-106 behaves](docs/kiwi-106-field-notes.md)
- [Building from source](docs/DEVELOPMENT.md)
- [Changelog](CHANGELOG.md)
- [Rules for AI tools and contributors](AGENTS.md). Much of this code is written with Claude Code, then tested on a real Kiwi-106.

## License

[GPL-3.0-or-later](LICENSE). Libraries built into the app are listed in
[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

Juno-106 and Kiwi-106 are names of their owners, Roland and Kiwitechnics.
