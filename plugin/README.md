# The editor as a plugin (trial, not released)

A VST3 (and, on a Mac, an AU) that controls a real Kiwi-106 from a music program. It makes no sound of its own: it plays
the track's notes on the synth, lets the program automate every patch setting, and keeps the sound with the song.

## Build

    npm run build
    node plugin/gen-params.mjs > plugin/src/Params.h      # after a change to src/lib/protocol/patch.ts
    cmake -S plugin -B <build folder> -G Ninja -DCMAKE_BUILD_TYPE=Release
    cmake --build <build folder>

JUCE is downloaded by CMake. `-DFETCHCONTENT_SOURCE_DIR_JUCE=<folder>` uses a copy that is already there;
on Linux run `cmake -P <repository>/plugin/juce-linux.cmake` in it once.
On Windows, run this in a Visual Studio developer prompt, and get WebView2 first:
`nuget install Microsoft.Web.WebView2 -Version 1.0.3485.44 -OutputDirectory <folder>`, then add
`-DJUCE_WEBVIEW2_PACKAGE_LOCATION=<folder>` to the first `cmake` command. `.github/workflows/plugin-build.yml` does the same.
JUCE is used under the AGPLv3, which may be combined with this project's GPL.

## How it works

- `Engine`: opens the synth's MIDI ports itself, since a host may not pass SysEx, and owns the plugin's sound. One thread
  sends: notes first, then bends and controllers (latest value only), a newly opened sound, whatever the window sends, and
  changed settings, latest value only, when the cable is nearly free.
- `TrackQueue` and `HeldNotes`: the track's notes on their way out, and which ones sound. They are ended on bypass, stop,
  reset, rendering to a file, removal of the plugin and a change of ports, and after a pulled cable comes back.
- `Processor`: the host's side. Notes in, parameters, the saved state (the 128 bytes of the sound). Opening a song writes
  the synth's working memory, never its stored patches. A sound with damaged bytes is refused.
- `Editor` and `WindowFeed`: the web editor from `dist` in a window. Its MIDI goes through the engine
  (`src/lib/midi/plugin.ts`). Files are saved through a dialog, and links open in the browser.

### The plugin's sound

- It changes when the host opens a song or moves a setting, and when the window says that it shows another sound or that a
  person moved a setting. The synth's own sound is taken only while there is none yet.
- Dumps the window or another copy asked for change nothing: a backup reads many patches that are not the song's sound.
- A sound read from the synth is as old as the request. A setting the host has moved since keeps the host's value.
- Only a setting moved in the window is reported to the host as a move by hand, so it can be recorded. Hosts switch a
  setting's automation off for such a move, so other changes are made without reporting any. Values a host sends back late
  during a move are ignored.
- The window shows the plugin's sound when it opens, and a sound the host opens later. The Manual key reads the synth's.
- After a whole sound the engine reads it back, and sends it again when it differs. It waits with that until no note has
  played for a second, because arpeggiator notes in the middle of an answer can cut it short. With no answer twice in a row it
  stops asking and only sends. With two copies on one synth it does not check.
- With no sound known, only the track's notes, bends and controllers go out.

### Ports

- They are remembered for the computer, not in the song. A pair the window tries gets nothing but the question whether a
  Kiwi-106 is there. Once one has answered, the pair is the plugin's and is remembered; otherwise the old one comes back.
- The engine looks for its ports once a second, so a cable that is pulled and plugged in again reconnects by itself, with
  the window open or closed. What waited to be sent when it went is dropped.
- The synth is asked for its device ID after each connection.
- Notes keep the MIDI channel the host gives them. The window hears of each one as it leaves, to move its drawings.

## Install

A release will have one download a system, with the plugin, a README.txt and the license texts. Copy the plugin here, then
restart the music program.

| System | Folder |
|---|---|
| Linux | `~/.vst3` |
| Windows | `C:\Program Files\Common Files\VST3` |
| macOS, VST3 | `~/Library/Audio/Plug-Ins/VST3` |
| macOS, AU | `~/Library/Audio/Plug-Ins/Components` |

On Linux the window needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0`, on Fedora `webkit2gtk4.1`).

Your own build on a Mac: sign each bundle after copying it, or macOS does not list it: `codesign --force --deep -s - <bundle>`.
It holds Apple and Intel code, since Live 10 is an Intel program.

## Tests

`-DKIWI106_TRIAL_HOST=ON` builds `PluginTest` on Linux: the plugin without its window, against a made-up synth on virtual
MIDI ports. It takes about 20 seconds, exits with 1 when a case fails, and never touches your own ports or settings.
`PluginTest <case>` runs one. `-DKIWI106_SANITIZE=address` or `thread` builds it with that sanitizer; writing to a plugin that
is gone (`removed-under-dumps`) shows only with `address`. The window's side is in `src/lib/state.test.ts` and
`src/lib/midi/plugin.test.ts`.

## Testing with a real synth

`-DKIWI106_TRIAL_HOST=ON` also builds `TrialHost`, a small stand-in for a music program: see `test/TrialHost.cpp`.
Save the synth's working sound and sequence first, and put them back after.

| Check | How |
|---|---|
| Notes and automation | `TrialHost <plugin> sweep 20`, and `wire` to see what is sent |
| A song brings its sound back | `recall-save <file>`, change the sound, `recall-load <file>`. It must report 0 settings as moved by hand |
| Whole sounds during playing | `busy <file>`, then `read <file>`. The two files must match |
| The plugin follows the rules | pluginval at level 5, which moves every setting. On a Mac also `auval -v aumu Kw06 Kuip`, inside a login session |
| A real music program | A clip with short notes, then one held note with the cutoff automated. Record the synth and compare |

Results on 2026-12-27, firmware 2.04:

| | Linux, TrialHost | Mac, TrialHost | Mac, Ableton Live 12.4 Lite |
|---|---|---|---|
| VST3 | works | works | loads, window works |
| AU | | passes `auval` | loads; notes and cutoff automation work |
| Notes | works | works | works |
| Cutoff automation | works | works | works |
| Sound saved with the song | works | works | works, every byte the same |
| A setting moved in the window can be automated | not tried | not tried | works |
| Reconnects after a replug | not tried | not tried | works |

Live 10.1 Lite also loads the VST3 and shows its window. On Windows it builds, passes pluginval at level 5 and shows its window; no synth or music program has been tried there.

Timing on Linux, blocks of 256 at 48 kHz, cutoff moved in every block with eighth notes:

| | |
|---|---|
| Settings sent | 184 a second (one a block), longest gap 20 ms |
| Notes leaving the plugin | within 7 ms, half within 1.2 ms |
| Notes heard, nothing moving | within 6.7 ms of the usual delay, half within 1.3 ms |
| Notes heard during the sweep | within 6.0 ms, half within 2.0 ms |
| Cutoff in the synth afterwards | exactly the last value sent |

## Known problems

- **Do not read from the synth while the track plays.** The synth's arpeggiator puts its notes into the middle of its
  answers. After that, one USB MIDI interface (552d:4348) cut every reply to three bytes (`F0 00 21`) until it was
  unplugged; others have not been tried. Playing still works then, but the window cannot connect. The plugin asks for
  nothing by itself during notes. Opening the window, Connect, Manual, and reading or backing up the library do.
- **No settings are sent until the sound is known**, from the synth or from a song. Several settings share a byte, so one
  cannot be sent without the rest. With only the cable to the synth connected, a new song plays notes and nothing else.
- Choosing ports needs both cables, as a Kiwi-106 has to answer. After that the one to the synth is enough for notes and songs.
- **Two copies on one synth.** Each keeps its own sound for its song, but the synth has the one sent last, and the window says
  so. The plugin and the editor, or copies in two programs, do not know of each other. On Windows the second cannot open the port.
- Settings moved on the synth's own panel are not followed. Press Manual in the window to take them over before saving the song.
- A VST3 host may show old values for its own knobs after a patch is loaded in the window, until the song is opened again.
- Patterns and sequences are not saved with the song.
- On Linux the window needs a window manager.
