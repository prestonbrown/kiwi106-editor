import { expect, test } from 'vitest';
import { initialView } from './view';

test('a new user gets the Modern view', () => {
  expect(initialView(null, null)).toBe('modern');
  expect(initialView(null, 'nonsense')).toBe('modern');
});

test('a returning user keeps the view chosen, unless the address asks for another', () => {
  expect(initialView(null, 'full')).toBe('full');
  expect(initialView(null, 'essential')).toBe('essential');
  expect(initialView('medium', 'full')).toBe('medium');
  expect(initialView('nonsense', 'full')).toBe('full');
});
