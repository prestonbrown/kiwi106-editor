# Working on Kiwi-106 Editor

Rules and tips for this project, for AI coding tools and for people. Much of the code here is written with
Claude Code, working from these notes. A person decides what goes in, and tests it on a real Kiwi-106.

The project is an editor for the Kiwitechnics Kiwi-106, an upgraded Roland Juno-106. It uses Svelte 5 and TypeScript,
Web MIDI in the browser, and Tauri for the desktop app.

## Read first

| For | Read |
|---|---|
| Anything that sends MIDI | `docs/kiwi-106-field-notes.md`. It has what the manual leaves out or gets wrong |
| Building and releasing | `docs/DEVELOPMENT.md` |
| The VST3 and AU plugin | `plugin/README.md` |
| What changed | `CHANGELOG.md`. Add a line under Unreleased for anything a user will notice |

## Protect the synth

People keep years of sounds in these machines. A careless message can lose them.

- Send global settings one at a time (`$10`). Sending the whole block (`$02`) scrambles the tempo and levels.
- Test with the edit buffers. Never write stored memory or flash firmware unless the owner asked for that exact step.
- Before a test on hardware, save the sound, sequence, pattern and globals. Put them back after, and compare.
- The synth does not answer writes. Read the slot back to know that it took one: `verifiedWrite`.
- Reading a stored slot also loads it over the edit buffer. Put unsaved work back afterwards.
- If you have no Kiwi-106, say so. Do not call something tested on hardware when it ran on the virtual one.

## Where things go

- `src/lib/protocol/`: bytes to values and back. No MIDI ports and no UI. SysEx offsets belong here only.
- `src/lib/midi/`: ports, `KiwiClient` (one request at a time), backup and restore, and the virtual synth.
- `src/lib/state.svelte.ts`: the connection, the sound on screen, and who may use the synth when. Keep other jobs out of it:
  `clockFollower.svelte.ts`, `liveNotes.ts` and `log.svelte.ts` get what they need from it through a small interface.
- `src/lib/seq/`: sequences and patterns. `notes.ts`, `playhead.ts` and `gridDrag.ts` are pure logic. `SequenceDoc` and
  `PatternDoc` know what the synth has and what is unsaved. `stepPlayer` sends each step's settings, `stepRecorder` takes
  keys. `editor.svelte.ts` ties them together, with undo.
- `src/lib/ui/panel/`: controls drawn like the hardware. `ui/modern/`: the Modern view. `ui/sequence/`: the Sequence page.
- `src-tauri/`: the desktop app and its MIDI ports. It relays a drum machine's clock itself (`relay.rs`). That and the browser's relay
  (`src/lib/midi/clock.ts`) must behave alike: both run the cases in `clock-cases.json`.
- `plugin/`: the VST3 and AU, in C++ with JUCE. It shows the same built editor in its window.

## Code

- One rule lives in one function. Decisions go in plain functions or small classes, not in components. Look for
  a helper before writing one: `Confirm`, `saveFile`, `patchValues`, `HeldKeys`, `WriteKey`.
- Every message the editor sends also works on `VirtualKiwi`, so the demo and the tests behave like the synth.
- Comments say what the code does now, and why. History belongs in commit messages.
- Two files may not differ only in capitals: Windows and Mac take `SlotKeys.svelte` and `slotKeys.svelte.ts` for the same import.
- CSS classes start with the name of their component. Colors and layers come from the variables in `app.css`.
- American spelling.

## Plugin

- Notes go first. Nothing may hold them up, and nothing in `processBlock` may wait.
- Report a setting to the host as moved only when a person moved it. Anything else switches the user's automation off.
- Opening a song may change the synth's working memory only.
- `plugin/src/Params.h` is generated. After a change to the patch settings, run `plugin/gen-params.mjs`. Never rename a
  setting's id or change its range or choices: songs find their automation by them. `plugin/gen-params.test.mjs` fails if one does.
- A setting added after the first release gets a higher version in its `ParameterID` (`Setting` in `Processor.cpp`) than those
  before it. AU hosts find settings by their order without it.
- `Engine` owns the plugin's sound. The window tells it of a sound or a move with an event of its own; dumps passing by change
  nothing. `PluginTest` checks this and the notes: see `plugin/README.md`.

## Tests

- `npm test` and `npm run check` must pass.
- The tests may be at most 35% of the size of the app. `npm test` fails above that, here and on GitHub. Do not raise the limit:
  cut or merge the tests that matter least.
- Test what hurts when it breaks: lost or overwritten sounds, wrong bytes to the synth, files that cannot be read back, stuck
  notes, a song that opens with the wrong sound.
- Do not test looks, animation, wording, layout, timing nobody would notice, or the demo synth for its own sake.
- A fix gets no test by default. Add one if it covers something from the list above or a bug that came back, and prefer a
  change to a test that exists. A refactor adds none.
- Look at a changed page at 1600, 1024 and 390 pixels wide. Try mouse, touch and keyboard.
- Mute the browser in automated tests.

## Look and words

- The panel views look like the real instrument: square buttons, red bars, its real colors. No Roland or Kiwitechnics logos.
- The Modern view shows every setting on one page, with exact numbers.
- Text is short and plain, for musicians. Say what a control does. Leave out internals and sales talk.
- In a tutorial, show the real control moving. Do not draw a stand-in.
- If the synth cannot store something, the page says so.

## Release

The steps are in `docs/DEVELOPMENT.md`, under Releasing. Release only when the owner asks.

- The tag must match the version in `src-tauri/tauri.conf.json`, and `CHANGELOG.md` must have a section for it. The workflow stops if not.
- Never move or reuse a tag that has been pushed. Fix the problem and raise the version.
- A release stays a draft until someone has checked its files.

## Send a change

Keep it to one topic, say how you tested it and on which firmware, and mention if AI wrote it. That is welcome here.
