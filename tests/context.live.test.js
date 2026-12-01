// @vitest-environment node
import { test, expect } from 'vitest';
import { createScorer } from '../src/context.js';

test.runIf(process.env.LIVE_MODEL === '1')('real model picks "use" in "i will ___ it"', async () => {
  const s = createScorer();
  const r = await s.score('i will', ['use', 'oft'], 'it');
  console.log(r);
  expect(r[0].text).toBe('use');
}, 300_000);

test.runIf(process.env.LIVE_MODEL === '1')('real model picks "cute" in "the puppy is so ___"', async () => {
  const r = await createScorer().score('the puppy is so', ['cute', 'bout'], '');
  console.log(r);
  expect(r[0].text).toBe('cute');
}, 300_000);

test.runIf(process.env.LIVE_MODEL === '1')('real model picks "got" in "i ___ it"', async () => {
  const r = await createScorer().score('i', ['fir', 'due', 'got'], 'it');
  console.log(r);
  expect(r[0].text).toBe('got');
}, 300_000);
