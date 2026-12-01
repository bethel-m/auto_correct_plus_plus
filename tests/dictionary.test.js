import { test, expect } from 'vitest';
import { getTestDictionary } from './helpers/dict.js';

const d = getTestDictionary();

test('words', () => {
  expect(d.isWord('hello')).toBe(true);
  expect(d.isWord('Hello')).toBe(true);
  expect(d.isWord('Joe')).toBe(true);
  expect(d.isWord('jr;;p')).toBe(false);
});

test('suggest returns a list', () => {
  expect(d.suggest('helo')).toContain('hello');
});
