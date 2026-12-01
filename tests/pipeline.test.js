import { test, expect } from 'vitest';
import { createPipeline } from '../src/pipeline.js';
import { typeText, encodeText } from '../src/encode.js';
import { getTestDictionary } from './helpers/dict.js';
import { fakeScorer, slowScorer } from './helpers/scorers.js';

const dict = getTestDictionary();

function collect(scorer) {
  const updates = [];
  const pl = createPipeline({ dict, scorer, onUpdate: r => updates.push(r) });
  return { pl, updates };
}

test('sync update first, scored update second', async () => {
  const { pl, updates } = collect(fakeScorer({ got: 0.9 }));
  await pl.run(typeText('i fir it '));
  expect(updates[0].decisions[1].pending).toBe(true);
  expect(updates.at(-1).decisions[1]).toMatchObject({ chosen: 'got', pending: false });
});

test('scorer gets left and right context', async () => {
  const calls = [];
  const { pl } = collect({ score: async (l, c, r) => { calls.push([l, c, r]); return c.map(text => ({ text, score: 0.5 })); } });
  await pl.run(typeText('i will idr it '));
  expect(calls).toEqual([['i will', ['use', 'oft'], 'it']]);
});

test('stale async results are dropped', async () => {
  const { pl, updates } = collect(slowScorer(50));
  const a = pl.run(typeText('i fir '));
  const b = pl.run(typeText('i fir it is '));
  await Promise.all([a, b]);
  expect(updates.slice(1).every(u => u.words.length === 4)).toBe(true);
});

test('unfinished word is tentative', async () => {
  const { pl, updates } = collect(fakeScorer({}));
  await pl.run(typeText('hello wor'));
  expect(updates.at(-1).tentative).toBe('wor');
  expect(updates.at(-1).decisions.map(d => d.chosen)).toEqual(['hello']);
});

test('right-shifted contraction keeps its apostrophe', async () => {
  const { pl, updates } = collect(fakeScorer({}));
  await pl.run([...encodeText("it's", 'right'), ...typeText(' ')]);
  expect(updates.at(-1).decisions.map(d => d.chosen)).toEqual(["it's"]);
});

test('normal newline after a word still splits', async () => {
  const { pl, updates } = collect(fakeScorer({}));
  await pl.run(typeText('hello\nworld '));
  expect(updates.at(-1).decisions.map(d => d.chosen)).toEqual(['hello', 'world']);
});
