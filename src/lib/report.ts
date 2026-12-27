// The text a user copies into a bug report. Nothing is sent anywhere.

export interface ReportFacts {
  version: string;
  userAgent: string;
  error: string;
  inputs: string[];
  outputs: string[];
  chosenInput: string;
  chosenOutput: string;
  synth: string;
  log: { at: number; dir: 'in' | 'out' | 'note'; text: string }[];
}

export const REPORT_MESSAGES = 50;

export function reportText(f: ReportFacts): string {
  const messages = f.log.filter((e) => e.dir !== 'note').slice(-REPORT_MESSAGES);
  const list = (names: string[]) => (names.length ? names.join(', ') : 'none');
  return [
    `Kiwi-106 Editor ${f.version}`,
    `System: ${f.userAgent}`,
    `Synth: ${f.synth || 'not connected'}`,
    `MIDI inputs: ${list(f.inputs)}`,
    `MIDI outputs: ${list(f.outputs)}`,
    `Chosen: in ${f.chosenInput || 'any'}, out ${f.chosenOutput || 'any'}`,
    '',
    'Error:',
    f.error,
    '',
    `Last ${messages.length} MIDI messages:`,
    ...messages.map((e) => `${(e.at / 1000).toFixed(3)} ${e.dir === 'in' ? 'in ' : 'out'} ${e.text}`),
  ].join('\n');
}
