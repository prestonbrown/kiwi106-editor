# Kiwi-106 field notes

What a Kiwitechnics Kiwi-106 actually does, beyond or against its manual.
Measured on one synth, firmware 2.04, over MIDI, by reading settings back and by recording the MONO output.
One synth is one synth: treat numbers as typical, not guaranteed. Entries marked *unsure* need a second look.

## SysEx

Messages are `F0 00 21 16 60 03 <device id> <command> <data> F7`.

| Topic | What happens |
|---|---|
| Edit buffer, pattern and sequence dumps | Data starts after leading null bytes: 2 for a patch, 1 for a pattern or sequence |
| Globals (`$01`) | 32 bytes, not the 48 the manual lists |
| Sequence dump | 1,659 bytes, not 1,800 |
| Pattern dump | 29 bytes |
| Slot byte of a stored pattern or sequence (`$07`, `$09`) | 0-7 for slots 1-8 |
| Writing both edit buffers back | Restores them exactly |
| Writing the whole globals block (`$02`) | **Don't.** It scrambled the tempo, pattern control and wheel levels. Write one setting at a time with `$10` |
| Tempo, one setting at a time (`$0e` offset `$61`, `$10` offset `$11`) | Works, and is not in the manual: send both nibbles together, high then low |
| Reading a stored patch, pattern or sequence | Also loads it into the edit buffer, so put back what was there |

- **A reply can be whole and still wrong.** Once in about 3,500 stored patches read, a dump of the right length held six
  wrong values; reading the slot again gave the right ones. There is no checksum, so for anything that matters read
  twice and compare.
- With the arpeggiator running, the synth puts its note messages inside its own SysEx replies. Take them out before reading one.
- Leave a pause after each SysEx message. Settings sent back to back at the cable's full rate lose bytes, and the synth plays
  what is left of them as notes, which then stay down. Pauses of 0.4 ms lost some every time, 0.8 ms in one run of two,
  1.5 ms and more none. The editor and the plugin leave 4 ms. Measured through one USB cable (USB ID 552d:4348).
- Do not ask the synth for anything while its arpeggiator plays. The answer can come in cut short, and that USB cable then cut
  every later answer after `F0 00 21` until it was unplugged. Whether other interfaces do the same is not known.
- Whole patches survive heavy traffic: 320 were sent right behind up to 48 note messages, 12 settings or both. The 318 that could
  be read back were all intact.
- Replies that all stop after `F0 00 21` come from a stuck USB MIDI interface or synth. Unplugging the interface's USB
  cable cleared it each time. Seen with one interface (USB ID 552d:4348).

### Edit buffers and the patch's slot numbers

The pattern and sequence edit buffers **do not follow** the slot the patch names. Changing the slot with a single setting,
or loading a whole patch that names another slot (or none), leaves both edit buffers as they were. So the name in an edit
buffer says nothing about the chosen slot. The same holds while a sequence plays, and what plays is always the edit
buffer, whichever slot the patch names. Recalling a stored patch that names no slot leaves them alone too. *Unsure*: not
tried with a stored patch that names one.

The second of the two bytes before a patch edit buffer's data is the patch last called up: bank in the high nibble, number
in the low one, both from 0 (`$54` is bank 6, patch 5). It does not tell the group, and the synth ignores what is written
there. Leave it out when comparing two dumps.

### Settings that need a whole patch

Arp on, sequencer on, pattern on and hold (offset `$60`) are stored when sent singly with `$0e`, and read back correctly,
but the synth goes on playing as before. Send the whole edit buffer (`$04`) and they take effect.
Everything else tested takes effect at once when sent singly.

## Tempo

The manual says 0-255 covers 5-300 BPM. The steps are not even. Read from the synth's own MIDI clock at 18 settings:

- 0 to 215: BPM = value + 5
- 215 to 255: 2 BPM a step, reaching 300

It runs about 0.3% slow at the settings in the middle.

## Arpeggiator and MIDI clock

- With the clock source on MIDI (global `$0a` = 1), the arpeggiator follows the tempo exactly.
- **It does not know where the beat is.** It counts ticks on its own. Start, Stop + Start, song position, and switching
  the clock source away and back all fail to reset that count.
- Loading a sound while the clock runs makes it miss about one tick, so the arpeggio slips off the beat.
- When you press the keys makes no difference to where the notes land.
- Each arp note is sent on MIDI OUT as it plays. That makes a cure possible: compare those notes with the beat and
  hold back ticks until they line up. With this, notes land 8-12 ms after the drum machine's tick, and recover within
  two notes of a sound load.
- A patch tempo does not override the MIDI clock.
- As Played starts with the first key pressed and keeps that order.
- With more than one octave, a chord that holds both ends of an octave plays that note twice in a row.
- Full swing: 184 and 90 ms at 110 BPM, two to one.
- Unison works with the arp and the sequencer.
- Random is truly random: no repeating cycle in 200 notes over three octaves.
- Hold keeps the arpeggio going after the keys are released, and a new chord replaces the old one.

## Sequencer

- Loading a sound while a sequence plays waits until the sequence loops.
- Transpose (`$65`) only works while auto-transpose is on.
- The dump's length byte (after the null byte and the 20-byte name) counts from zero: 76 steps is 75. One too many
  adds a silent step to every loop.
- Each step is 13 bytes: six notes, a tie byte, six levels.
- **A rest is note 0 with the tie bit set** (first voice: note 0, tie byte `$20`). The note before it ends at that step,
  and all-zero steps after it stay silent. An all-zero step on its own is not a rest: the note before it sounds on until
  the next note. Note 127 also works as a rest. A note with level 0 still sounds. It works the same in all six places, and
  every empty place can be written this way without extra messages.
- **The level stored with a note does not change the Kiwi's own sound.** Level 1 and level 127 are equally loud and
  bright, with velocity to filter or volume at 3. The level goes out on MIDI OUT as the note's velocity.
- **It can follow a key.** With auto-transpose on, key-down play off and transpose reset off, tapping a key moves the
  whole sequence by that key minus C4 and it keeps its place. With key-down play on, each press restarts it.
- A transpose loaded with the patch is not used until a key is tapped.
- The tapped key sounds as well, over the sequence. With velocity to volume at 3, a tap at velocity 1 moves the sequence
  silently. Tap about 20 ms before the bar so the first note already plays in the new key.
- Notes on MIDI OUT are the stored ones, not transposed.
- **It can be edited while it plays.** One step sent with `$16` (step number, then the 13 bytes) is heard the next time
  that step comes round. Twenty steps 50 ms apart, or a whole sequence sent with `$14`, leave the timing alone
  (notes 125-148 ms apart at a 136 ms step). A new sequence takes over within about four steps and keeps its place.
- The first data byte of `$16` is the step number, with no null byte before it.
- **Settings can change per note from a computer.** The sequence stores notes, ties and levels only. Each step's note goes
  out on MIDI as it plays, so a computer can send a setting (`$0e`) about 60 ms before the next step. Glide on two chosen
  notes, a higher cutoff on steps 5-8 and a shorter ENV 2 decay on steps 5-8 all worked at a 273 ms step. At a 125 ms step,
  four settings a step leave the timing alone (122-129 ms), and a cutoff change starts and ends on the right step.
- A setting put back as soon as its note starts has no effect. Leave it until shortly before the next note.
- Tied steps send no note on MIDI OUT. A tie to a different note changes the pitch. Ties do not limit the glide: with the
  rate above zero every note glides.
- Every step moves on to the next voice, whichever of the six note slots it is in.

## Pattern

- The pattern runs on the arp's clock with the arp switched off.
- Pattern level at 4095 with the VCA as target closes the sound completely on steps that are off.
- With the VCF as target, the pattern lowers the cutoff by a limited amount. At level 4095, a cutoff of 1200 or 1500 chops
  clearly (about 20 dB above 1.2 kHz), 1800 about 10 dB, and 2750 not at all.
- Level, target and clock are global settings: a patch does not carry them.

## Portamento

- The on/off switch (`$56`) does nothing over MIDI. The synth glides whenever the rate is above zero.
- Rate 0 is off. Higher values glide more slowly. Time for an octave: 0.06 s at 150, 0.09 s at 300, 0.17 s at 500,
  0.3 s at 900, 0.8 s at 1500, about 2 s at 2300. At 3200 and up it takes many seconds, so in normal playing the pitch
  hardly moves. The speed is steady in semitones a second, so a small step takes less time than an octave.
- To measure it, wait until the glide before has finished. A slow glide that never got away sounds like no glide.
- For a faster slide, use the pitch envelope: see *Sound design notes*.

## LFOs

- **LFO 2 in Plus mode stops**, and holds its lowest value, unless it is synced to the clock. A synced LFO 2 set to Plus
  still swings both ways. LFO 1's Plus mode works. Looks like a firmware fault.
- **LFO 2's tempo sync ignores the note you pick.** Set to 1/4, 1/8 or 1/16 it always runs at a dotted quarter (820 ms at
  110 BPM, 400 ms at 215). LFO 1's sync, the arp and sequencer rates and LFO 2's own rate make no difference. LFO 1 syncs
  correctly, so give LFO 1 the part that has to be in time. *Unsure*: not tried on 2.07.
- Free-running rate: 1500 is about 3.6 Hz, 2500 is 6.2 Hz, 3500 is 15 Hz.
- The rate moves in steps: 1950 is 4.69 Hz, 2050 to 2140 is 5.09 Hz, 2230 to 2310 is 5.56 Hz.
- DCO LFO amount 215 is a vibrato of about 14 cents each way (sine).

## Voices

- Every note moves on to the next voice, in every key mode. Mode changes, all notes off and patch loads don't reset the count.
- The mono modes play voice 1 only.
- To test one voice: find a known one, then play five very short notes between test notes.

## Bender and pedals

- Bender depth 4095 is one octave each way, and 2048 is just under half that.
- The bender's LFO depth (`$1b`) does not respond to pitch bend or the mod wheel over MIDI. *Unsure*: it probably belongs
  to pushing the lever itself.

## Tuning

- With fine tune override (global `$19`) at 0, tuning follows the rear knob. Moving the knob cancels an override.
- On an old, noisy knob that happens by itself: overrides of 80 and 100 fell back to 0 after 3 and 7 seconds. Tune with the
  knob, and expect the override to be useless until the knob is cleaned.
- A filter that closes fast makes a short note read up to 50 cents flat. Tune on a long note with the filter open.

## Measuring a synth like this

- Only one program can hold a raw ALSA MIDI port. If the synth seems not to answer, check that your own script let go of it.
- Record with a large buffer. Compare the recording's length with the clock: lost audio shifts every later note.
- Reading a setting back proves it was stored, not that the synth uses it. Listen.
- Time overlapping plucks by when the pitch changes. Loudness peaks give false hits.

## Sound design notes

- A short dry pluck: envelope 2 decay 5, sustain 220, release 700; envelope 1 decay 120. About 14 dB down in 50 ms.
- A pluck with a ring: envelope 2 decay 50, sustain 850, release 1000 (0-4095). The note falls about 7 dB in 80 ms, then
  fades slowly.
- A tick with a ring, one patch: envelope 1 (filter) decay 10, sustain 0, release 0; envelope 2 (volume) decay 350,
  sustain 0, release 350; cutoff 1350, filter envelope amount 1300. The brightness closes in about 20 ms and the
  fundamental rings on under it. Filter decay 2 closes in 10 ms but takes the ring with it.
- A hard mallet strike for fast 16ths: pulse only, width 213, noise 364, sub 98; cutoff 1632, resonance 562, filter
  envelope amount 1622, tracking 0; envelope 1 decay 9, sustain 56; envelope 2 decay 38, sustain 1824, release 1500;
  HPF 1. The noise is part of the hit: it passes only while the filter is open.
- Saw and pulse are only on or off. Sub and noise have levels, and the pulse width can be set.
- Keyboard tracking sets how the ring changes with pitch. With the settings above, 40 ms after the attack E3 / B5
  are down 4 / 13 dB at tracking 2000, 5 / 30 dB at 1200 and 5 / 38 dB at 0.
- VCA dynamics at 3 does not silence a note at velocity 1. Low E at velocity 1 was still
  clearly audible next to full-velocity notes (roughly 8 dB down, compared across different keys).
- To step past voices silently, set VCA level and envelope 2 release to 0, play the notes, then set both back.
- Pulse width 2628 is one eighth of a cycle: every eighth overtone disappears. Above about 2842 the pulse goes silent.
- DCO envelope amount: 1000 is about 6 semitones, 2000 an octave, 4000 two octaves. With envelope 1 at sustain 0, a
  decay of 2.6 per semitone makes a slide of about 27 ms per octave.
- Several takes with vibrato sound much wider than one take with an effect, because each has its own LFO phase.
- HPF 3 with VCF cutoff 2400 gives a pad about 18 dB more above 8 kHz than HPF 2 with cutoff 2000.
- To step past one voice while others are sounding: set velocity to VCA to 3 (100%). Velocity 127 plays at full level and
  velocity 1 is silent, so a velocity 1 note uses up a turn. Use a different key each time.
- Striking the same key twice can reuse its voice, so counting notes to predict the next voice fails there.
