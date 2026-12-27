let count = 0;

/**
 * Brightness of the next LED made, 0.84 to 1.04. LEDs from one batch never match exactly, so each lamp and
 * segment keeps its own level. Golden-ratio steps keep neighbors apart, and the same lamp gets the same level
 * on every load.
 */
export function ledBin(): number {
  count += 1;
  return 0.84 + 0.2 * ((count * 0.618034) % 1);
}
