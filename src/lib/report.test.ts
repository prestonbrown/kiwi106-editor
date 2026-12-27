import { expect, test } from 'vitest';
import { REPORT_MESSAGES, type ReportFacts, reportText } from './report';

const facts: ReportFacts = {
  version: '1.2.3',
  userAgent: 'TestBrowser on TestOS',
  error: 'Error: boom',
  inputs: ['UM-ONE', 'Keystep'],
  outputs: [],
  chosenInput: 'UM-ONE',
  chosenOutput: '',
  synth: '',
  log: [],
};

test('names the version, the system, the ports and the error', () => {
  const text = reportText(facts);
  for (const part of ['1.2.3', 'TestBrowser on TestOS', 'Error: boom', 'MIDI inputs: UM-ONE, Keystep', 'MIDI outputs: none', 'in UM-ONE, out any', 'not connected']) {
    expect(text).toContain(part);
  }
});

test('keeps the latest MIDI messages and leaves the notes out', () => {
  const log: ReportFacts['log'] = [];
  for (let i = 0; i < REPORT_MESSAGES + 5; i++) log.push({ at: i, dir: i % 2 ? 'in' : 'out', text: `msg${i};` });
  log.push({ at: 99, dir: 'note', text: 'a note' });
  const text = reportText({ ...facts, log });
  expect(text.match(/msg\d+;/g)).toHaveLength(REPORT_MESSAGES);
  expect(text).not.toContain('msg4;');
  expect(text).toContain('msg5;');
  expect(text).toContain(`msg${REPORT_MESSAGES + 4};`);
  expect(text).not.toContain('a note');
});
