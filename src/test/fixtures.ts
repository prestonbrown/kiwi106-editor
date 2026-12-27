/** Kiwi-106 stored-patch dumps written out by hand, so that no test needs a file from anyone else. */

const PATCHES = 512;
const PATCH_BYTES = 128;
const NAME_BYTES = 20;

/**
 * A full bank file as a synth or Kiwitechnics' tools lay it out: 512 `$06` dumps in memory order, each
 * `F0 00 21 16 60 03 <device> 06 <bank> <patch> <128 bytes> F7`. The names are readable and the rest of
 * each patch is arbitrary 7-bit data, the same on every run.
 */
export function bankFile(): Uint8Array {
  const out: number[] = [];
  let seed = 106;
  for (let i = 0; i < PATCHES; i++) {
    const name = `Patch ${i + 1}`.padEnd(NAME_BYTES, ' ');
    const data = Array.from({ length: PATCH_BYTES }, (_, b) => {
      if (b < NAME_BYTES) return name.charCodeAt(b);
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return (seed >> 16) & 0x7f;
    });
    out.push(0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x00, 0x06, i >> 7, i & 0x7f, ...data, 0xf7);
  }
  return Uint8Array.from(out);
}
