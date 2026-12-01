// Regressions from the final review: each test reproduces a reviewer finding.
import { test, expect } from 'vitest';
import { createPipeline } from '../src/pipeline.js';
import { correctedText } from '../src/render.js';
import { createScorer } from '../src/context.js';
import { typeText, encodeText, mixed } from '../src/encode.js';
import { getTestDictionary } from './helpers/dict.js';
import { fakeScorer } from './helpers/scorers.js';
import { fakeLoad } from './helpers/fake-model.js';

const dict = getTestDictionary();
const p = (code, shift = false, caps = false) => ({ code, shift, caps });
const space = log => [...log, p('Space', false, log.at(-1)?.caps ?? false)];

async function correct(log, scorer = fakeScorer({})) {
  let result;
  await createPipeline({ dict, scorer, onUpdate: r => { result = r; } }).run(space(log));
  return { text: correctedText(result), result };
}

test('C1: shifted punctuation is decoded and kept', async () => {
  expect((await correct(encodeText('Hello, my name is Joe.', 'right'))).text).toBe('Hello, my name is Joe.');
  expect((await correct(encodeText('Hello, my name is Joe.', 'left'))).text).toBe('Hello, my name is Joe.');
  expect((await correct(encodeText('hello.', 'right'))).text).toBe('hello.');
});

test('I1: mid-word capitals survive a shift', async () => {
  expect((await correct(encodeText('iPhone', 'right'))).text).toBe('iPhone');
});

test("I2: right-shifted contractions keep the apostrophe", async () => {
  expect((await correct(encodeText("I'm here", 'right'))).text).toBe("I'm here");
  expect((await correct(encodeText("I'll go", 'right'))).text).toBe("I'll go");
  expect((await correct(encodeText("it's, fine", 'right'))).text).toBe("it's, fine");
});

test('I3: digits and symbol keys are never autocorrected', async () => {
  for (const t of ['42', '2024', '1,000', '100%', '3pm', '#1', 'e-mail', 'x=y', '~']) {
    expect((await correct(typeText(t))).text).toBe(t);
  }
});

test('I4: leading quotes and brackets are kept, case comes from letters', async () => {
  expect((await correct(typeText('"hello"'))).text).toBe('"hello"');
  expect((await correct(typeText('(helo)'))).text).toBe('(hello)');
});

test('I5: deliberate Caps Lock typing stays as typed', async () => {
  const nasa = [p('CapsLock', false, true), ...['KeyN', 'KeyA', 'KeyS', 'KeyA'].map(c => p(c, false, true)), p('CapsLock', false, false)];
  expect((await correct(nasa)).text).toBe('NASA');
  const lone = [p('CapsLock', false, true), p('Space', false, true), ...['KeyN', 'KeyA', 'KeyS', 'KeyA'].map(c => p(c, false, true))];
  expect((await correct(lone)).text).toBe('NASA');
});

test('I6: a failing model does not hang the pipeline, and the next call retries', async () => {
  const failing = { score: async () => { throw new Error('offline'); } };
  const updates = [];
  const pl = createPipeline({ dict, scorer: failing, onUpdate: r => updates.push(r) });
  await expect(pl.run(typeText('i will idr it '))).resolves.toBeUndefined();
  expect(updates.at(-1).modelStatus).toBe('error');
  expect(updates.at(-1).decisions[2].chosen).toBe('use');

  let calls = 0;
  const flaky = async () => { calls++; if (calls === 1) throw new Error('offline'); return fakeLoad({ favour: 'use' })(); };
  const s = createScorer({ load: flaky });
  await expect(s.score('i will', ['use', 'oft'], 'it')).rejects.toThrow('offline');
  expect((await s.score('i will', ['use', 'oft'], 'it'))[0].text).toBe('use');
});

test('I6: tie context is limited to nearby words', async () => {
  const calls = [];
  const scorer = { score: async (l, c, r) => { calls.push([l, r]); return c.map(text => ({ text, score: 0.5 })); } };
  const long = 'one two three four five six seven eight nine ten i will idr it and then some more words follow here today';
  await correct(typeText(long), scorer);
  const [l, r] = calls[0];
  expect(l.split(' ').length).toBeLessThanOrEqual(8);
  expect(r.split(' ').length).toBeLessThanOrEqual(8);
});

test('I7: revision lines that no longer hold are dropped', async () => {
  const updates = [];
  const pl = createPipeline({ dict, scorer: fakeScorer({ view: 0.9 }), onUpdate: r => updates.push(r) });
  const bore = encodeText('bore', 'left');
  const them = encodeText('them', 'left');
  for (let i = 0; i < 3; i++) {
    await pl.run([...bore, p('Space'), ...them, p('Space')]);
    await pl.run([...bore, p('Space')]);
  }
  await pl.run([...bore, p('Space'), ...them, p('Space')]);
  const d = updates.at(-1).decisions[0];
  expect(d.chosen).toBe('bore');
  expect(d.steps.filter(s => s.includes('revised') && !s.includes('→ bore'))).toEqual([]);
});

test('I8: a word the dictionary only lists in capitals is still a word', async () => {
  expect(dict.isWord('ok')).toBe(true);
  expect((await correct(typeText('it is ok'), fakeScorer({ ok: 0.9 }))).text).toBe('it is ok');
});

test('I9: "I" in a right-shifted sentence is corrected by its neighbours', async () => {
  expect((await correct(encodeText('I am here', 'right'))).text).toBe('I am here');
});

test('a Caps Lock slip that did not toggle Caps Lock leaves the case alone', async () => {
  // macOS can ignore a quick tap: the press arrives but Caps Lock stays off
  const log = encodeText('I saw an ant today', 'left').map(x => ({ ...x, caps: false }));
  expect((await correct(log)).text).toBe('I saw an ant today');
});
