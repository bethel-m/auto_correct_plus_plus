import { test, expect } from 'vitest';
import { splitWords, typedText } from '../src/words.js';
import { typeText } from '../src/encode.js';

const p = (code, shift = false, caps = false) => ({ code, shift, caps });

test('splits on space, keeps punctuation inside words', () => {
  const w = splitWords(typeText('hello my ms,r is'));
  expect(w.map(x => x.presses.length)).toEqual([5, 2, 4, 2]);
  expect(w.map(x => x.separatorAfter)).toEqual(['space', 'space', 'space', null]);
  expect(w.map(x => x.start)).toEqual([0, 6, 9, 14]);
});

test('trailing real punctuation recorded', () => {
  const w = splitWords(typeText('jr;;p, ok'));
  expect(w[0].trailing.map(t => t.code)).toEqual(['Comma']);
  expect(w[0].presses.length).toBe(6);
});

test('shifted slash counts as trailing punctuation, plain slash does not', () => {
  expect(splitWords(typeText('why? '))[0].trailing.length).toBe(1);
  expect(splitWords([p('KeyA'), p('Slash')])[0].trailing.length).toBe(0);
});

test('Enter is a newline by default', () => {
  const w = splitWords([p('KeyH'), p('KeyI'), p('Enter'), p('KeyY'), p('KeyO')]);
  expect(w.length).toBe(2);
  expect(w[0].separatorAfter).toBe('newline');
});

test('Enter joins a word when joinEnter says so', () => {
  const w = splitWords([p('KeyO'), p('KeyY'), p('Enter'), p('KeyD')], { joinEnter: () => true });
  expect(w.length).toBe(1);
  expect(w[0].presses.map(x => x.code)).toEqual(['KeyO', 'KeyY', 'Enter', 'KeyD']);
});

test('typedText shows symbols for non-character keys', () => {
  expect(typedText([p('CapsLock', false, true), p('KeyB', false, true), p('KeyR', false, true)])).toBe('⇪BR');
  expect(typedText(typeText('hi\nyo'))).toBe('hi\nyo');
});

test('digits and unmapped keys pass through', () => {
  expect(typedText([p('Digit4'), p('Backquote')])).toBe('4`');
  expect(splitWords([p('Digit4'), p('Backquote')])[0].presses.length).toBe(2);
});
