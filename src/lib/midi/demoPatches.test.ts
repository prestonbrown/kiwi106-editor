import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseSyx } from '../protocol/syxfile';
import { demoPatches } from './demoPatches';

it.each(['pad', 'lead', 'bass'].map((n, i) => [n, i] as const))('the demo synth holds the published %s', (name, i) => {
  const file = new Uint8Array(readFileSync(new URL(`../../../demos/synthwave-${name}.syx`, import.meta.url)));
  expect(demoPatches()[i]).toEqual(parseSyx(file).patches[0].data);
});
