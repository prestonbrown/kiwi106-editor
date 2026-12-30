import { describe, expect, it } from 'vitest';
import { readFirmware } from './firmware';

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const HEADER = [0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x61, 0x00, 0x00];
const DATA = ':020000020000FC';
const END = ':00000001FF';
const file = (lines: string[], header = HEADER) => Uint8Array.from([...header, ...ascii(lines.join('\r\n') + '\r\n'), 0xf7]);
const good = file([DATA, END]);

describe('a firmware file', () => {
  it('is taken when whole, with the version its name gives', () => {
    expect(readFirmware(good, 'K106_Prog_v207_Build1.SYX')).toMatchObject({ kind: 'program', version: '2.07', bytes: good });
    expect(readFirmware(good, 'K106_Boot_v203.SYX').version).toBeNull();
  });

  it("gets the maker's number back that the Vyzex copies blank", () => {
    const vyzex = file([DATA, END], [0xf0, 0x7f, 0x7f, 0x7f, ...HEADER.slice(4)]);
    expect(readFirmware(vyzex, 'a.syx').bytes).toEqual(good);
  });

  it.each([
    ['a flipped digit', file([':020000020001FC', END]), /damaged \(line 1\)/],
    ['no end line', file([DATA]), /cut off/],
    ['the end missing', good.slice(0, -6), /cut off/],
    ['another header', file([DATA, END], [0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x04, 0x00, 0x00]), /not a Kiwi-106 firmware/],
    ['two messages', Uint8Array.from([...good, ...good]), /damaged/],
  ])('is refused with %s', (_, bytes, why) => {
    expect(() => readFirmware(bytes, 'a.syx')).toThrow(why);
  });
});
