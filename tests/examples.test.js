import { test, expect } from 'vitest';
import { EXAMPLES } from '../src/examples.js';
import { createPipeline } from '../src/pipeline.js';
import { correctedText } from '../src/render.js';
import { getTestDictionary } from './helpers/dict.js';
import { fakeScorer } from './helpers/scorers.js';

const dict = getTestDictionary();

async function runPipeline(log, scorer) {
  let result;
  await createPipeline({ dict, scorer, onUpdate: r => { result = r; } }).run(log);
  return result;
}

test.each(EXAMPLES.map(e => [e.id, e]))('%s decodes to its sentence', async (id, ex) => {
  // tie examples get a scorer that agrees with the expected word; the real model is checked in context.live.test.js
  const r = await runPipeline(ex.log, fakeScorer(ex.tieWinner ? { [ex.tieWinner]: 0.9 } : {}));
  expect(correctedText(r)).toBe(ex.expected);
});

test('tie examples really produce a tie', async () => {
  for (const ex of EXAMPLES.filter(e => e.tieWinner)) {
    const r = await runPipeline(ex.log, fakeScorer({ [ex.tieWinner]: 0.9 }));
    expect(r.decisions.some(d => d.tie?.includes(ex.tieWinner))).toBe(true);
  }
});

test('every example ends with all words finished', () => {
  for (const ex of EXAMPLES) expect(ex.log.at(-1).code).toBe('Space');
});

test('the closing space keeps the Caps Lock state, so the notice shows', () => {
  expect(EXAMPLES.find(e => e.id === 'capslock').log.at(-1).caps).toBe(true);
});
