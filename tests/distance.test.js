import { test, expect } from 'vitest';
import { distance } from '../src/distance.js';

test('distance', () => {
  expect(distance('wrod', 'word')).toBe(1);
  expect(distance('ms,r', 'name')).toBe(4);
  expect(distance('Hello', 'hello')).toBe(0);
  expect(distance('', 'abc')).toBe(3);
});
