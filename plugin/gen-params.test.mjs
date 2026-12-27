import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as patch from '../src/lib/protocol/patch.ts';
import { paramsHeader } from './gen-params.mjs';

test('Params.h is up to date: run plugin/gen-params.mjs if not', () => {
  const file = readFileSync(new URL('./src/Params.h', import.meta.url), 'utf8');
  expect(file.replaceAll('\r\n', '\n')).toBe(paramsHeader(patch));
});

/**
 * Each setting's id, highest value and named choices, in order. Songs find their automation by the id, and hold it as a
 * share of the range: a line that changes breaks songs. New settings go below, with the version AGENTS.md asks for.
 */
const IN_SONGS = `
dcoRange 2 16'|8'|4'
dcoSaw 1 Off|On
dcoPulse 1 Off|On
dcoEnvAmount 4095
dcoEnvSelect 1 ENV 1|ENV 2
dcoEnvPolarity 1 Normal|Inverted
dcoLfoAmount 4095
dcoLfoSelect 1 LFO 1|LFO 2
dcoBendAmount 4095
dcoBendLfoAmount 4095
pwmAmount 4095
pwmSource 4 Manual|LFO 1|LFO 2|ENV 1|ENV 2
pwmEnvPolarity 1 Normal|Inverted
subLevel 4095
noiseLevel 4095
hpf 3 0|1|2|3
vcfCutoff 4095
vcfResonance 4095
vcfEnvAmount 4095
vcfEnvSelect 1 ENV 1|ENV 2
vcfEnvPolarity 1 Normal|Inverted
vcfLfoAmount 4095
vcfLfoSelect 1 LFO 1|LFO 2
vcfLfoPolarity 1 Normal|Inverted
vcfKeyAmount 4095
vcfBendAmount 4095
vcaLevel 4095
vcaGate 1 ENV|Gate
vcaEnvSelect 1 ENV 1|ENV 2
vcaLfoAmount 4095
vcaLfoSelect 1 LFO 1|LFO 2
vcaLfoPolarity 1 Normal|Inverted
env1Attack 4095
env1Decay 4095
env1Sustain 4095
env1Release 4095
env2Attack 4095
env2Decay 4095
env2Sustain 4095
env2Release 4095
lfo1Wave 5 Sine|Triangle|Square|Saw|Reverse saw|Random
lfo1Rate 4095
lfo1Delay 4095
lfo1Mode 1 Normal|Plus
lfo1Sync 16 Free|2 notes|Dotted whole|Whole|Dotted 1/2|1/2|Dotted 1/4|1/4|Dotted 1/8|1/4 triplet|1/8|1/8 triplet|1/16|1/16 triplet|1/32|1/32 triplet|1/64 triplet
lfo2Wave 5 Sine|Triangle|Square|Saw|Reverse saw|Random
lfo2Rate 4095
lfo2Delay 4095
lfo2Mode 1 Normal|Plus
lfo2Sync 16 Free|2 notes|Dotted whole|Whole|Dotted 1/2|1/2|Dotted 1/4|1/4|Dotted 1/8|1/4 triplet|1/8|1/8 triplet|1/16|1/16 triplet|1/32|1/32 triplet|1/64 triplet
voiceMode 5 Poly 1|Poly 2|Unison legato|Unison staccato|Mono legato|Mono staccato
detune 4095
detuneScope 1 Unison only|All but mono
portamentoRate 4095
portamento 1 Off|On
chorus 2 Off|I|II
atDcoLfo 1 Off|On
atVcf 1 Off|On
atVca 1 Off|On
mwDcoLfo 1 Off|On
mwVcf 1 Off|On
mwVca 1 Off|On
dynamicsVcf 3 Off|30%|60%|100%
dynamicsVca 3 Off|30%|60%|100%
arpEnable 1 Off|On
seqEnable 1 Off|On
patternEnable 1 Off|On
hold 1 Off|On
arpOctaves 2 1 oct|2 oct|3 oct
arpMode 4 Up|Down|Up/down|Random|As played
arpClockDivide 12 1/2|1/4|1/8|1/8 half swing|1/8 full swing|1/8 triplet|1/16|1/16 half swing|1/16 full swing|1/16 triplet|1/32|1/32 triplet|1/64 triplet
patchTempo 255
loadSequence 8 None|1|2|3|4|5|6|7|8
loadPattern 8 None|1|2|3|4|5|6|7|8
seqClockDivide 12 1/2|1/4|1/8|1/8 half swing|1/8 full swing|1/8 triplet|1/16|1/16 half swing|1/16 full swing|1/16 triplet|1/32|1/32 triplet|1/64 triplet
seqKeyDownPlay 1 Off|On
seqAutoTranspose 1 Off|On
seqTransposeReset 1 Off|On
seqTranspose 36
`;

test('what automation in saved songs relies on stays as it is', () => {
  const now = patch.PATCH_PARAMS.map((p) => [p.id, patch.paramMax(p), p.options?.join('|')].filter((x) => x !== undefined).join(' '));
  expect(now).toEqual(IN_SONGS.trim().split('\n'));
});
