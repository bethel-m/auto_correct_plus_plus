import { test, expect } from 'vitest';
import { createScorer } from '../src/context.js';
import { fakeLoad } from './helpers/fake-model.js';

test('returns normalised, sorted scores and loads once', async () => {
  const status = [];
  const s = createScorer({ load: fakeLoad({ favour: 'got' }), onStatus: x => status.push(x) });
  const r = await s.score('i', ['fir', 'due', 'got'], 'it');
  expect(r[0].text).toBe('got');
  expect(r.map(x => x.text).sort()).toEqual(['due', 'fir', 'got']);
  expect(r.reduce((a, b) => a + b.score, 0)).toBeCloseTo(1, 1);
  await s.score('i', ['fir', 'due', 'got'], 'it');
  expect(status).toEqual(['loading', 'ready']);
});

test('concurrent first calls share one load', async () => {
  let loads = 0;
  const base = fakeLoad({ favour: 'use' });
  const s = createScorer({ load: async () => { loads++; return base(); } });
  await Promise.all([s.score('i will', ['use', 'oft'], 'it'), s.score('so', ['cute', 'bout'], '')]);
  expect(loads).toBe(1);
});
