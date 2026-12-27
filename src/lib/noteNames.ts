export const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

/** Middle C, note 60, is C4. */
export const noteName = (n: number): string => NOTE_NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
export const isBlackKey = (n: number): boolean => NOTE_NAMES[n % 12].length > 1;
