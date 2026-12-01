import { test, expect } from 'vitest';
import { decideAll, applyScores } from '../src/decide.js';
import { candidatesFor } from '../src/candidates.js';
import { splitWords } from '../src/words.js';
import { typeText, encodeText, mixed } from '../src/encode.js';
import { getTestDictionary } from './helpers/dict.js';

const dict = getTestDictionary();
const space = typeText(' ');

// run(textOrLog, previous?) — a string sentence gets a trailing space so every word is finished
function run(input, previous) {
  const log = typeof input === 'string' ? typeText(`${input} `) : input;
  const words = splitWords(log);
  return decideAll(words, words.map(w => candidatesFor(w, dict)), previous);
}

test('example sentence', () => {
  const d = run(typeText('hello ,u ms,r od Kpr '));
  expect(d.map(x => x.chosen)).toEqual(['hello', 'my', 'name', 'is', 'Joe']);
  expect(d[2].steps.at(-1)).toMatch(/chosen → name \(exact shift match\)/);
  expect(d[2].steps).toContain('  shift left  → ",d.t" ✗');
  expect(d[0].steps).toEqual(['hello → no error']);
});

test('shifted capital kept', () => {
  expect(run([...encodeText('Joe', 'right'), ...space])[0].chosen).toBe('Joe');
});

test('drift in and back out', () => {
  const d = run([...mixed('the', ['quick', 'left'], ['brown', 'left'], 'fox'), ...space]);
  expect(d.map(x => x.chosen)).toEqual(['the', 'quick', 'brown', 'fox']);
});

test('caps lock artifact is undone for the rest of the text', () => {
  const d = run([...mixed('i', 'saw', 'an', ['ant', 'left'], 'it'), ...space]);
  expect(d.map(x => x.chosen)).toEqual(['i', 'saw', 'an', 'ant', 'it']);
});

test('literal vs shift with no neighbour is a pending tie', () => {
  const d = run('i fir');
  expect(d[1].tie).toEqual(['fir', 'due', 'got']);
  expect(d[1].pending).toBe(true);
  expect(d[1].chosen).toBe('fir');
});

test('left vs right decode is a tie', () => {
  const d = run('i will idr it');
  expect(d[2].tie).toEqual(['use', 'oft']);
});

test('neighbour evidence resolves a real-word collision', () => {
  // "view" is "bore" typed with hands moved left; its neighbours are moved left too
  const d = run([...mixed(['the', 'left'], ['bore', 'left'], ['them', 'left']), ...space]);
  expect(d.map(x => x.chosen)).toEqual(['the', 'bore', 'them']);
  expect(d[1].steps.at(-1)).toMatch(/neighbour shifted left/);
});

test('one-hand decode never overrides a real word alone', () => {
  expect(run('is it')[0].chosen).toBe('is');
});

test('exact shift beats a 2+ edit autocorrect', () => {
  const d = run('jr;;p');
  expect(d[0]).toMatchObject({ chosen: 'hello', kind: 'shift-full', dir: 'right', pending: false });
});

test('exact shift beats a 1-edit autocorrect', () => {
  // Hunspell suggests "raw" (1 edit) for "rgw", but "rgw" is "the" with hands moved left
  expect(run('rgw')[0]).toMatchObject({ chosen: 'the', pending: false });
});

test('neighbour shifted the other way keeps the literal word', () => {
  // "it" typed after a left-shifted word: "ur" is only a right-shift reading
  const d = run([...mixed(['saw', 'left'], 'it'), ...space]);
  expect(d[1].chosen).toBe('it');
});

test('real trailing punctuation is kept after a shifted word', () => {
  const d = run('jr;;p,');
  expect(d[0].chosen).toBe('hello');
  expect(d[0].suffix).toBe(',');
});

test('revision is logged when later words change an earlier one', () => {
  const first = run(typeText('view ')).map(d => ({ ...d, chosen: 'view', pending: false }));
  const next = run([...typeText('view '), ...encodeText('them', 'left'), ...space], first);
  expect(next[0].chosen).toBe('bore');
  expect(next[0].steps).toContain('  revised: view → bore (neighbour shifted left)');
});

test('an unchanged tie keeps its scored answer', () => {
  const scored = applyScores(run('i fir it'), 1, [{ text: 'got', score: 0.9 }, { text: 'due', score: 0.06 }, { text: 'fir', score: 0.04 }], true);
  expect(scored[1]).toMatchObject({ chosen: 'got', pending: false });
  const again = run('i fir it', scored);
  expect(again[1].chosen).toBe('got');
  expect(again[1].steps.some(s => s.includes('revised'))).toBe(false);
});

test('applyScores logs scores and revision', () => {
  const scored = applyScores(run('i fir it'), 1, [{ text: 'got', score: 0.9 }, { text: 'due', score: 0.1 }], true);
  expect(scored[1].steps).toContain('  scores: got 0.90 · due 0.10');
  const rescored = applyScores(scored, 1, [{ text: 'due', score: 0.8 }, { text: 'got', score: 0.2 }], true);
  expect(rescored[1].chosen).toBe('due');
  expect(rescored[1].steps).toContain('  revised: got → due (context)');
});

test('applyScores without right context stays pending', () => {
  const d = applyScores(run('i fir'), 1, [{ text: 'got', score: 0.7 }, { text: 'fir', score: 0.3 }], false);
  expect(d[1]).toMatchObject({ chosen: 'got', pending: true });
});
