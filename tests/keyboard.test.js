import { test, expect } from 'vitest';
import { ROWS, decodeKey, encodeKey, codeToChar, handOf } from '../src/keyboard.js';

test('decode right shift', () => {
  // "jr;;p" typed with hands moved right is "hello"
  expect(['KeyJ', 'KeyR', 'Semicolon', 'Semicolon', 'KeyP'].map(c => decodeKey(c, 'right')))
    .toEqual(['KeyH', 'KeyE', 'KeyL', 'KeyL', 'KeyO']);
});

test('decode left shift onto non-character keys', () => {
  expect(decodeKey('CapsLock', 'left')).toBe('KeyA');
  expect(decodeKey('Tab', 'left')).toBe('KeyQ');
  expect(decodeKey('ShiftLeft', 'left')).toBe('KeyZ');
});

test('decode right shift edge keys', () => {
  expect(decodeKey('Enter', 'right')).toBe('Quote');
  expect(decodeKey('ShiftRight', 'right')).toBe('Slash');
  expect(decodeKey('BracketLeft', 'right')).toBe('KeyP');
});

test('no neighbour gives null', () => {
  expect(decodeKey('Tab', 'right')).toBeNull();
  expect(decodeKey('Backquote', 'right')).toBeNull();
  expect(decodeKey('Equal', 'left')).toBeNull();
  // The number row is on the grid: a shifted "!" (Shift+1) is typed as Shift+2.
  expect(decodeKey('Digit2', 'right')).toBe('Digit1');
});

test('encode is the inverse of decode', () => {
  for (const row of ROWS) for (const c of row) for (const d of ['left', 'right']) {
    const e = encodeKey(c, d);
    if (e) expect(decodeKey(e, d)).toBe(c);
  }
});

test('codeToChar', () => {
  expect(codeToChar('KeyA', true)).toBe('A');
  expect(codeToChar('Semicolon', false)).toBe(';');
  expect(codeToChar('Slash', true)).toBe('?');
  expect(codeToChar('Digit1', true)).toBe('!');
  expect(codeToChar('CapsLock', false)).toBeNull();
});

test('handOf', () => {
  expect(handOf('KeyT')).toBe('left');
  expect(handOf('KeyY')).toBe('right');
  expect(handOf('CapsLock')).toBe('left');
  expect(handOf('Enter')).toBe('right');
});
