import { test, expect } from 'vitest';
import { typeText, encodeText, encodeHand, mixed } from '../src/encode.js';

const codes = presses => presses.map(p => p.code);

test('typeText maps characters to keys', () => {
  expect(codes(typeText('Hi, you!'))).toEqual(['KeyH', 'KeyI', 'Comma', 'Space', 'KeyY', 'KeyO', 'KeyU', 'Digit1']);
  expect(typeText('Hi')[0].shift).toBe(true);
  expect(typeText('!')[0].shift).toBe(true);
});

test('encodeText hands moved right', () => {
  expect(codes(encodeText('hello', 'right'))).toEqual(['KeyJ', 'KeyR', 'Semicolon', 'Semicolon', 'KeyP']);
});

test('encodeText caps lock toggles following presses', () => {
  const p = encodeText('ant', 'left');
  expect(codes(p)).toEqual(['CapsLock', 'KeyB', 'KeyR']);
  expect(p.map(x => x.caps)).toEqual([true, true, true]);
  // the person does not notice Caps Lock, so they never hold Shift
  expect(p.every(x => x.shift === false)).toBe(true);
});

test('encodeHand moves only one hand', () => {
  expect(codes(encodeHand('where', 'left', 'right'))).toEqual(['KeyE', 'KeyH', 'KeyR', 'KeyT', 'KeyR']);
});

test('mixed joins words with spaces', () => {
  expect(codes(mixed('a', ['hello', 'right']))).toEqual(['KeyA', 'Space', 'KeyJ', 'KeyR', 'Semicolon', 'Semicolon', 'KeyP']);
});
