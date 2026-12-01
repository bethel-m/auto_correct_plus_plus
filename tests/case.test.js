import { test, expect } from 'vitest';
import { applyCase, intendedUpper } from '../src/case.js';

test('applyCase', () => {
  expect(applyCase('joe', [true, false, false])).toBe('Joe');
  expect(applyCase('ant', [true, true, true])).toBe('ANT');
  expect(applyCase('ant', [false, false, false])).toBe('ant');
});

test('caps artifact cancels caps lock', () => {
  expect(intendedUpper({ code: 'KeyB', shift: false, caps: true }, 1)).toBe(false);
  expect(intendedUpper({ code: 'KeyJ', shift: true, caps: false }, 0)).toBe(true);
  expect(intendedUpper({ code: 'KeyB', shift: false, caps: true }, 0)).toBe(true);
});
