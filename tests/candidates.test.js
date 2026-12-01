import { test, expect, beforeEach } from 'vitest';
import { candidatesFor, clearCandidateCache } from '../src/candidates.js';
import { splitWords } from '../src/words.js';
import { typeText, encodeText, encodeHand } from '../src/encode.js';
import { getTestDictionary } from './helpers/dict.js';

const dict = getTestDictionary();
const word = text => splitWords(typeof text === 'string' ? typeText(text) : text)[0];
const p = (code, shift = false, caps = false) => ({ code, shift, caps });

beforeEach(() => clearCandidateCache());

test('ms,r decodes right to name', () => {
  const c = candidatesFor(word('ms,r'), dict);
  expect(c.literal).toBeNull();
  expect(c.shiftFull.map(x => [x.text, x.dir])).toEqual([['name', 'right']]);
});

test('jr;;p decodes to hello', () => {
  expect(candidatesFor(word('jr;;p'), dict).shiftFull[0].text).toBe('hello');
});

test('real word is literal', () => {
  const c = candidatesFor(word('hello'), dict);
  expect(c.literal.text).toBe('hello');
  expect(c.autocorrect).toEqual([]);
});

test('shifted capital is still found', () => {
  expect(candidatesFor(word(encodeText('Joe', 'right')), dict).shiftFull[0].text).toBe('joe');
});

test('caps lock word decodes to ant', () => {
  const w = { presses: [p('CapsLock', false, true), p('KeyB', false, true), p('KeyR', false, true)], trailing: [] };
  const c = candidatesFor(w, dict);
  expect(c.shiftFull.map(x => x.text)).toContain('ant');
  expect(c.shiftFull.find(x => x.text === 'ant').codes).toEqual(['KeyA', 'KeyN', 'KeyT']);
});

test('trailing comma kept as real punctuation', () => {
  const c = candidatesFor(word('jr;;p,'), dict);
  expect(c.usedTrailing).toBe(true);
  expect(c.shiftFull[0].text).toBe('hello');
});

test('autocorrect suggestions carry distance', () => {
  const c = candidatesFor(word('helo'), dict);
  expect(c.autocorrect[0]).toMatchObject({ text: 'hello', kind: 'autocorrect', distance: 1 });
});

test('one-hand decode with a single changed letter is excluded', () => {
  const c = candidatesFor(word('hwllo'), dict);
  expect(c.shiftHand.every(x => x.changed >= 2)).toBe(true);
  expect(c.shiftHand.map(x => x.text)).not.toContain('hello');
});

test('one-hand left-hand-moved-right word is found', () => {
  // "where" typed with only the left hand moved right is "ehrtr" (h is a right-hand key, unchanged)
  const c = candidatesFor(word(encodeHand('where', 'left', 'right')), dict);
  expect(c.shiftHand.find(x => x.text === 'where')).toMatchObject({ hand: 'left', dir: 'right' });
});

test('branch cap keeps long words fast', () => {
  const t0 = performance.now();
  candidatesFor(word('tyghbtyghbtyghbtyghb'), dict);
  expect(performance.now() - t0).toBeLessThan(500);
});

test('attempts record failed decodes for the step log', () => {
  const c = candidatesFor(word('ms,r'), dict);
  expect(c.attempts).toEqual([
    { dir: 'right', text: 'name', real: true },
    { dir: 'left', text: ',d.t', real: false },
  ]);
});

test('one-letter shift readings are weak (they need neighbour evidence)', () => {
  expect(candidatesFor(word('o'), dict).shiftFull.every(x => x.weak)).toBe(true);
});

test('a lone caps lock still decodes to "a"', () => {
  const c = candidatesFor({ presses: [p('CapsLock', false, true)], trailing: [] }, dict);
  expect(c.shiftFull.map(x => x.text)).toEqual(['a']);
});
