// Regressions for the bugs found while writing docs/codebase-guide.md.
import { test, expect } from 'vitest';
import { createPipeline } from '../src/pipeline.js';
import { correctedText } from '../src/render.js';
import { candidatesFor } from '../src/candidates.js';
import { attachCapture } from '../src/capture.js';
import { typeText, encodeText } from '../src/encode.js';
import { getTestDictionary } from './helpers/dict.js';
import { fakeScorer } from './helpers/scorers.js';

const dict = getTestDictionary();
const space = log => [...log, { code: 'Space', shift: false, caps: log.at(-1)?.caps ?? false }];
const word = presses => ({ presses, leading: [], trailing: [] });

// A scorer that fails the test if it is ever asked.
const forbidden = { score: async (l, c) => { throw new Error(`model asked about ${c.join('/')}`); } };

async function correct(log, scorer = fakeScorer({})) {
  let result;
  await createPipeline({ dict, scorer, onUpdate: r => { result = r; } }).run(space(log));
  return { text: correctedText(result), result };
}

test('G1: a correctly typed "ok" is not turned into "pl"', async () => {
  const { text, result } = await correct(typeText('ok fine'), fakeScorer({ pl: 0.9, ok: 0.1 }));
  expect(text).toBe('ok fine');
  expect(result.decisions[0].tie).toBeNull();
});

test('G2: common words typed correctly never go to the model', async () => {
  const { text, result } = await correct(typeText('of course we go in for it and he is up by two or no well'), forbidden);
  expect(result.modelStatus).not.toBe('error');
  expect(result.decisions.every(d => !d.tie)).toBe(true);
  expect(text).toBe('of course we go in for it and he is up by two or no well');
});

test('G2: an uncommon real word still ties with its shift reading', async () => {
  const { result } = await correct(typeText('i fir it'));
  expect(result.decisions[1].tie).toEqual(['fir', 'due', 'got']);
});

test('G3: "well" typed correctly has no "er;;" reading', () => {
  const c = candidatesFor(word(typeText('well')), dict);
  expect(c.shiftFull.map(x => x.text)).not.toContain('er');
});

test('G3: a right-shifted semicolon is still decoded and kept', async () => {
  expect((await correct(encodeText('wait; then go', 'right'))).text).toBe('wait; then go');
});

test('G4: right Shift pressed while left Shift is held is recorded as a shifted key', () => {
  const el = document.createElement('textarea');
  document.body.append(el);
  let log = [];
  attachCapture(el, l => { log = l; });
  const key = (type, code) => el.dispatchEvent(new KeyboardEvent(type, { code, shiftKey: true, bubbles: true, cancelable: true }));
  key('keydown', 'ShiftLeft');
  key('keydown', 'ShiftRight');
  key('keyup', 'ShiftRight');
  key('keyup', 'ShiftLeft');
  expect(log).toEqual([{ code: 'ShiftRight', shift: true, caps: false }]);
});

test('G4: a right-shifted "?" typed live is decoded', async () => {
  const log = encodeText('what is that?', 'right');
  expect(log.at(-1)).toMatchObject({ code: 'ShiftRight', shift: true });
  expect((await correct(log)).text).toBe('what is that?');
});

test('G5: a shifted "!" lands on the number row and is decoded', async () => {
  const right = encodeText('hello there!', 'right');
  expect(right.at(-1)).toMatchObject({ code: 'Digit2', shift: true });
  expect((await correct(right)).text).toBe('hello there!');
  expect((await correct(encodeText('hello there!', 'left'))).text).toBe('hello there!');
});

test('G5: numbers are still left as typed', async () => {
  expect((await correct(typeText('in 2024 we'), forbidden)).text).toBe('in 2024 we');
});

test('G6: "teh" is autocorrected to "the"', () => {
  expect(candidatesFor(word(typeText('teh')), dict).autocorrect[0].text).toBe('the');
});
