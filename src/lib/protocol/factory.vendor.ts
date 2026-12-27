// Checks against Kiwitechnics' factory patch file. Run with `npm run test:vendor`; `npm test` does not
// include this file, since the factory file is not part of the repo.

import { describe, expect, it } from 'vitest';
import { refFile } from '../../test/vendor';
import { getParam, getPatchName, PATCH_PARAM_BY_ID, PATCH_PARAMS, PATCH_SIZE, paramMax } from './patch';
import { buildMessage, Cmd, parseMessage, splitSysex } from './sysex';
import { buildSyx, parseSyx } from './syxfile';

const original = refFile('K106 All Groups.syx');
const factory = splitSysex(original);

describe('factory patch dump', () => {
  it('holds 512 patch dumps that re-encode byte for byte', () => {
    expect(factory).toHaveLength(512);
    for (const raw of factory) {
      const m = parseMessage(raw)!;
      expect(m.cmd).toBe(Cmd.Patch);
      expect(m.data).toHaveLength(2 + PATCH_SIZE);
      expect([...buildMessage(m.deviceId, m.cmd, m.data)]).toEqual([...raw]);
    }
  });

  it('is reproduced byte for byte by the .syx reader and writer', () => {
    const parsed = parseSyx(original);
    expect(parsed.skipped).toBe(0);
    expect(parsed.patches.map((p) => p.index)).toEqual([...Array(512).keys()]);
    expect([...buildSyx(parsed.patches as { index: number; data: Uint8Array }[])]).toEqual([...original]);
  });

  it('decodes the first patch as the factory Brass sound', () => {
    const p = parseMessage(factory[0])!.data.subarray(2);
    expect(getPatchName(p)).toBe('Brass');
    const get = (id: string) => getParam(p, PATCH_PARAM_BY_ID.get(id)!);
    expect(get('dcoSaw')).toBe(1);
    expect(get('dcoPulse')).toBe(0);
    expect(get('dcoRange')).toBe(0);
    expect(get('dcoBendAmount')).toBe(4095);
  });

  it('decodes every factory value inside its parameter range', () => {
    for (const raw of factory) {
      const p = parseMessage(raw)!.data.subarray(2);
      for (const def of PATCH_PARAMS) expect(getParam(p, def), `${getPatchName(p)} ${def.id}`).toBeLessThanOrEqual(paramMax(def));
    }
  });
});
