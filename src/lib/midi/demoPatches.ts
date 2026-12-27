import { newPatch, PATCH_PARAM_BY_ID, setParam } from '../protocol/patch';

/** The sounds in the demo synth's first three slots: the same three as demos/synthwave-*.syx. */
const SOUNDS: [name: string, values: Record<string, number>][] = [
  [
    'Synthwave Pad',
    {
      dcoSaw: 1, dcoPulse: 1, pwmAmount: 2400, pwmSource: 2, lfo2Wave: 1, lfo2Rate: 700, subLevel: 700, hpf: 2,
      vcfCutoff: 1700, vcfResonance: 400, vcfKeyAmount: 1500,
      env1Sustain: 4095, env2Attack: 900, env2Sustain: 4095, env2Release: 1700, vcaEnvSelect: 1,
      detune: 300, detuneScope: 1, chorus: 2, vcaLevel: 2300, seqTranspose: 12,
    },
  ],
  [
    'Synthwave Lead',
    {
      dcoSaw: 1, dcoPulse: 1, pwmAmount: 1700, pwmSource: 2, subLevel: 1200, dcoLfoAmount: 420, dcoBendAmount: 4095,
      hpf: 1, vcfCutoff: 2300, vcfResonance: 800, vcfEnvAmount: 1000, vcfKeyAmount: 2000,
      env1Decay: 2300, env1Sustain: 1700, env1Release: 1100,
      env2Decay: 2600, env2Sustain: 3500, env2Release: 1300, vcaEnvSelect: 1,
      lfo1Wave: 1, lfo1Rate: 2150, lfo1Delay: 2300, lfo2Wave: 1, lfo2Rate: 500,
      voiceMode: 2, detune: 500, portamento: 1, portamentoRate: 420, chorus: 1, vcaLevel: 2600, seqTranspose: 12,
    },
  ],
  [
    'Synthwave Bass',
    {
      dcoSaw: 1, dcoPulse: 1, pwmAmount: 900, subLevel: 3000, vcfCutoff: 1200, vcfResonance: 900, vcfEnvAmount: 1900,
      vcfKeyAmount: 1500, env1Decay: 1500, env1Sustain: 300, env1Release: 500,
      env2Decay: 2400, env2Sustain: 2600, env2Release: 300, vcaEnvSelect: 1, voiceMode: 3, vcaLevel: 2000, seqTranspose: 12,
    },
  ],
];

export const demoPatches = (): Uint8Array[] =>
  SOUNDS.map(([name, values]) => {
    const patch = newPatch(name);
    for (const [id, value] of Object.entries(values)) setParam(patch, PATCH_PARAM_BY_ID.get(id)!, value);
    return patch;
  });
