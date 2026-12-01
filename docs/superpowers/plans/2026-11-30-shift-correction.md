# Shift Correction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static web page where visitors type with their hands shifted on a QWERTY keyboard and see a script (not a model) correct it live, with every decision shown in a step log.

**Architecture:** Physical key presses (`event.code`) go into a key log. Each time the log changes, a pure pipeline re-runs over the whole log: split into words → generate candidates (literal, autocorrect, full-shift and one-hand decodes) → apply ordered rules → send only true ties to a lazily loaded masked language model. The UI renders the typed text, the corrected text and the step log from that result.

**Tech Stack:** Vite 5, plain JavaScript ES modules (no framework), Vitest + jsdom, `nspell` + `dictionary-en` (Hunspell), `@huggingface/transformers` (Transformers.js) with `Xenova/distilbert-base-uncased`. Hosted on GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-11-30-shift-correction-design.md`

All paths below are relative to `/Users/manasseh/Downloads/all_tasks/shift-correct/`.

## Global Constraints

- QWERTY only; horizontal shifts of exactly one key; no vertical shifts.
- Shift detection is a script. The context model is called **only** for ties (spec §4 anti-goals).
- An exact dictionary match from a shift decode beats a fuzzy autocorrect match.
- Literal and shift decodes are checked against **the same dictionary** the autocorrect library uses.
- Record `event.code`, never `event.key`, as the identity of a press.
- No API keys in front-end code. Static files only (GitHub Pages).
- Model files load from the Hugging Face CDN, never from the repo; the model is loaded lazily on the first tie.
- Caps Lock only has to work through its example button; live typing is best-effort.
- Earlier words may be revised as later words arrive; every revision appears in the step log with its reason.
- Direction naming used everywhere: `dir: 'right'` means **the hands moved right**, so the intended key is the typed key's **left** neighbour.

## Review Focus

1. **Capitals inside a shifted word** (`Joe` typed with hands shifted right, Shift held for `J`) must stay capitalised → test in Task 2 (`applyCase`) and Task 5.
2. **Real punctuation after a shifted word** (`jr;;p,` → `hello,`) must keep the comma → test in Task 3.
3. **Typing while the model is loading or scoring**: an older async result must never overwrite a newer one → test in Task 7.
4. **One-hand branching on long words** must not hang the page (cap at 256 branches) → test in Task 4.
5. **Keys outside the shift tables** (digits, Backquote, Backslash) pass through unchanged and never crash → test in Task 3.

---

## File Structure

```
shift-correct/
  index.html                      page shell: three panels + example buttons
  vite.config.js                  base './', vitest jsdom env
  package.json
  scripts/copy-dict.mjs           postinstall: copy dictionary-en files to public/dict/
  scripts/collisions.mjs          measurement: collisions and ties on the real dictionary
  public/dict/en.aff, en.dic      (generated, git-ignored)
  src/keyboard.js                 key tables, decode/encode, codeToChar, hands
  src/case.js                     intended-case computation incl. Caps Lock artifact
  src/words.js                    key log → words (separators, trailing punctuation)
  src/encode.js                   text → key presses (plain, shifted, one-hand); used by tests and examples
  src/dictionary.js               nspell wrapper: isWord, suggest
  src/distance.js                 Damerau–Levenshtein distance
  src/candidates.js               candidate generation per word (memoised)
  src/decide.js                   ordered rules, neighbour evidence, ties, revisions
  src/context.js                  masked-LM tie scorer (lazy)
  src/pipeline.js                 runs everything on a key log, guards stale async results
  src/capture.js                  keydown/keyup → key log; Backspace, Tab, Enter, lone Shift
  src/examples.js                 example key sequences built with encode helpers
  src/render.js                   panels + step log DOM rendering
  src/main.js                     wiring
  tests/*.test.js                 one test file per src module
  tests/helpers/dict.js           loads the dictionary from disk for Node tests
  .github/workflows/pages.yml     deploy to GitHub Pages
  README.md
```

### Shared types (used across tasks)

```js
// KeyPress: one physical key press
{ code: string, shift: boolean, caps: boolean }   // shift = Shift held; caps = getModifierState('CapsLock') at keydown

// Word: a run of presses between separators
{ index: number, presses: KeyPress[], trailing: KeyPress[], separatorAfter: 'space'|'newline'|null }

// Candidate
{ text: string, kind: 'literal'|'autocorrect'|'shift-full'|'shift-hand',
  dir?: 'left'|'right', hand?: 'left'|'right', distance?: number, changed: number, codes?: string[] }

// Decision
{ index: number, chosen: string, kind: Candidate['kind'], dir?: 'left'|'right',
  tie: string[] | null, pending: boolean, steps: string[] }
```

---

### Task 1: Project scaffold and keyboard model

**Files:**
- Create: `package.json`, `vite.config.js`, `.gitignore`, `scripts/copy-dict.mjs`, `src/keyboard.js`
- Test: `tests/keyboard.test.js`

**Interfaces:**
- Produces:
  - `ROWS: string[][]` — physical codes per row, left to right:
    - `['Tab','KeyQ','KeyW','KeyE','KeyR','KeyT','KeyY','KeyU','KeyI','KeyO','KeyP','BracketLeft','BracketRight','Backslash']`
    - `['CapsLock','KeyA','KeyS','KeyD','KeyF','KeyG','KeyH','KeyJ','KeyK','KeyL','Semicolon','Quote','Enter']`
    - `['ShiftLeft','KeyZ','KeyX','KeyC','KeyV','KeyB','KeyN','KeyM','Comma','Period','Slash','ShiftRight']`
  - `decodeKey(code: string, dir: 'left'|'right'): string|null` — intended code, or `null` if no neighbour / not in `ROWS`.
  - `encodeKey(code: string, dir: 'left'|'right'): string|null` — the key pressed when intending `code` with hands moved `dir` (inverse of `decodeKey`).
  - `codeToChar(code: string, upper: boolean): string|null` — `KeyA`→`a`/`A`, `Semicolon`→`;`/`:`, `Comma`→`,`/`<`, `Period`→`.`/`>`, `Slash`→`/`/`?`, `Quote`→`'`/`"`, `BracketLeft`→`[`/`{`, `BracketRight`→`]`/`}`, `Backslash`→`\`/`|`, `Digit0`–`Digit9`, `Minus`, `Equal`, `Backquote`; `null` for `Tab`, `CapsLock`, `ShiftLeft`, `ShiftRight`, `Enter`.
  - `KEY_SYMBOL: Record<string,string>` — display symbols `{Tab:'⇥', CapsLock:'⇪', ShiftLeft:'⇧', ShiftRight:'⇧', Enter:'↵'}`.
  - `handOf(code: string): 'left'|'right'|null` — left = `Backquote, Digit1–5, Tab, KeyQ–KeyT, CapsLock, KeyA–KeyG, ShiftLeft, KeyZ–KeyB`; right = every other code in `ROWS` and `Digit6–0, Minus, Equal`.

- [ ] **Step 1: Scaffold.** `git init`; `npm init -y`; install dev deps `vite@5 vitest@2 jsdom`, deps `nspell@2 dictionary-en@4 @huggingface/transformers@3`. `package.json` scripts: `dev`, `build`, `preview`, `test: vitest run`, `postinstall: node scripts/copy-dict.mjs`, `collisions: node scripts/collisions.mjs`. `vite.config.js`: `base: './'`, `test.environment: 'jsdom'`. `.gitignore`: `node_modules`, `dist`, `public/dict`.
- [ ] **Step 2: Implement `scripts/copy-dict.mjs`** — copy `node_modules/dictionary-en/index.aff` and `index.dic` to `public/dict/en.aff` and `public/dict/en.dic`. Run `npm install`; expect both files to exist.
- [ ] **Step 3: Write failing tests** in `tests/keyboard.test.js`:

```js
test('decode right shift', () => {
  // "jr;;p" typed with hands moved right is "hello"
  expect(['KeyJ','KeyR','Semicolon','Semicolon','KeyP'].map(c => decodeKey(c,'right')))
    .toEqual(['KeyH','KeyE','KeyL','KeyL','KeyO']);
});
test('decode left shift onto non-character keys', () => {
  expect(decodeKey('CapsLock','left')).toBe('KeyA');
  expect(decodeKey('Tab','left')).toBe('KeyQ');
  expect(decodeKey('ShiftLeft','left')).toBe('KeyZ');
});
test('decode right shift edge keys', () => {
  expect(decodeKey('Enter','right')).toBe('Quote');
  expect(decodeKey('ShiftRight','right')).toBe('Slash');
  expect(decodeKey('BracketLeft','right')).toBe('KeyP');
});
test('no neighbour gives null', () => {
  expect(decodeKey('Tab','right')).toBeNull();
  expect(decodeKey('Digit5','right')).toBeNull();
});
test('encode is the inverse of decode', () => {
  for (const row of ROWS) for (const c of row) for (const d of ['left','right']) {
    const e = encodeKey(c, d);
    if (e) expect(decodeKey(e, d)).toBe(c);
  }
});
test('codeToChar', () => {
  expect(codeToChar('KeyA', true)).toBe('A');
  expect(codeToChar('Semicolon', false)).toBe(';');
  expect(codeToChar('CapsLock', false)).toBeNull();
});
test('handOf', () => {
  expect(handOf('KeyT')).toBe('left');
  expect(handOf('KeyY')).toBe('right');
  expect(handOf('CapsLock')).toBe('left');
});
```

- [ ] **Step 4: Run** `npx vitest run tests/keyboard.test.js` — expect FAIL (module missing).
- [ ] **Step 5: Implement `src/keyboard.js`** with the tables above.
- [ ] **Step 6: Run** `npx vitest run tests/keyboard.test.js` — expect PASS.
- [ ] **Step 7: Commit** (include the existing `docs/`):

```bash
git add -A && git commit -m "feat: scaffold project and QWERTY shift tables"
```

---

### Task 2: Dictionary, distance, case, and the collision measurement

**Files:**
- Create: `src/dictionary.js`, `src/distance.js`, `src/case.js`, `scripts/collisions.mjs`, `tests/helpers/dict.js`, `docs/collisions.md`
- Test: `tests/dictionary.test.js`, `tests/distance.test.js`, `tests/case.test.js`

**Interfaces:**
- Consumes: `decodeKey`, `encodeKey`, `codeToChar`, `ROWS` (Task 1).
- Produces:
  - `createDictionary(aff: string, dic: string): { isWord(w: string): boolean, suggest(w: string): string[] }` — wraps `nspell`; `isWord` is case-insensitive for all-lowercase dictionary entries (`nspell.correct(w) || nspell.correct(w.toLowerCase())`).
  - `loadDictionary(): Promise<Dictionary>` — browser: fetches `${import.meta.env.BASE_URL}dict/en.aff` and `en.dic`.
  - `tests/helpers/dict.js`: `getTestDictionary(): Dictionary` — reads `public/dict/*` with `fs`, cached.
  - `distance(a: string, b: string): number` — Damerau–Levenshtein (optimal string alignment), case-insensitive.
  - `intendedUpper(press: KeyPress, artifactParity: 0|1): boolean` = `press.shift !== (press.caps !== (artifactParity === 1))`.
  - `applyCase(word: string, uppers: boolean[]): string` — all uppers true → UPPER; first true only → Capitalised; else lowercase.

- [ ] **Step 1: Write failing tests.**

```js
// dictionary.test.js
const d = getTestDictionary();
test('words', () => { expect(d.isWord('hello')).toBe(true); expect(d.isWord('Joe')).toBe(true); expect(d.isWord('jr;;p')).toBe(false); });
test('suggest returns a list', () => { expect(d.suggest('helo')).toContain('hello'); });
// distance.test.js
test('distance', () => { expect(distance('wrod','word')).toBe(1); expect(distance('ms,r','name')).toBe(4); expect(distance('Hello','hello')).toBe(0); });
// case.test.js
test('applyCase', () => {
  expect(applyCase('joe',[true,false,false])).toBe('Joe');
  expect(applyCase('ant',[true,true,true])).toBe('ANT');
  expect(applyCase('ant',[false,false,false])).toBe('ant');
});
test('caps artifact cancels caps lock', () => {
  expect(intendedUpper({code:'KeyB',shift:false,caps:true}, 1)).toBe(false);
  expect(intendedUpper({code:'KeyJ',shift:true,caps:false}, 0)).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/dictionary.test.js tests/distance.test.js tests/case.test.js` — expect FAIL.
- [ ] **Step 3: Implement** `src/dictionary.js`, `src/distance.js`, `src/case.js`, `tests/helpers/dict.js`.
- [ ] **Step 4: Run the same command** — expect PASS.
- [ ] **Step 5: Implement `scripts/collisions.mjs`** — load the dictionary from `public/dict`, take every dictionary stem made only of `KeyA–KeyZ` letters (expand nothing; use the `.dic` stems), and report:
  - count and % of words whose `encodeKey` shift (each direction) is another dictionary word;
  - every typed string whose right **and** left decodes are both dictionary words;
  - for each tie from spec §7 (`fir`, `fur`, `idr`, `iyr`, `viyr`, `tiy`, `id`), whether both readings survive this dictionary.
  Write the output to `docs/collisions.md`.
- [ ] **Step 6: Run** `npm run collisions` — expect `docs/collisions.md` written with the three sections. From it, pick **two** surviving common-word ties for the example buttons (Task 8) and note them at the top of `docs/collisions.md` under `## Chosen examples`. Preference order: `idr` (use/oft), `viyr` (cute/bout), `fir` (due/got/literal fir), `tiy` (rut/you).
- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat: dictionary, distance, case rules, collision report"
```

---

### Task 3: Key log → words

**Files:**
- Create: `src/words.js`, `src/encode.js`
- Test: `tests/words.test.js`, `tests/encode.test.js`

**Interfaces:**
- Consumes: `KeyPress`, `codeToChar`, `encodeKey`, `handOf` (Task 1).
- Produces:
  - `src/encode.js` (used by tests from here on and by the example buttons in Task 8):
    - `typeText(text: string): KeyPress[]` — plain typing; uppercase letters and shifted symbols (`!`, `?`, `:`) get `shift: true`; `' '` → `Space`, `'\n'` → `Enter`.
    - `encodeText(text: string, dir: 'left'|'right'): KeyPress[]` — every key replaced by `encodeKey(code, dir)`; spaces stay `Space`. A `CapsLock` press toggles `caps` on all following presses; the intended case is kept by setting `shift` so that `shift !== caps` equals the intended uppercase.
    - `encodeHand(text, hand: 'left'|'right', dir): KeyPress[]` — as `encodeText`, but only keys with `handOf(code) === hand` are moved.
    - `mixed(...parts: (string | [string, 'left'|'right'])[]): KeyPress[]` — words joined by `Space`; a tuple is encoded with `encodeText`.
    - Test: `encodeText('hello','right')` codes are `['KeyJ','KeyR','Semicolon','Semicolon','KeyP']`; `encodeText('ant','left')` codes are `['CapsLock','KeyB','KeyR']` with `caps` `[false,true,true]`.
  - `splitWords(log: KeyPress[]): Word[]` — separators: `Space` always; `Enter` is a separator **unless** the next press exists and is not `Space`/`Enter` (then it is part of the word, as a shifted `'`). `separatorAfter` is `'space'`, `'newline'` or `null` (last, unfinished word).
  - `PUNCT_CODES = ['Comma','Period','Semicolon','Quote','Slash','Digit1']` — a trailing run of these (Slash/Digit1 only when shifted: `?`, `!`) is copied into `Word.trailing`; `Word.presses` keeps the **full** run including the trailing presses (the decoder tries both).
  - `typedText(log: KeyPress[]): string` — what the first panel shows: `codeToChar(code, shift!==caps)` for character keys, `KEY_SYMBOL[code]` for others, `' '` for Space, `'\n'` for a separator Enter.
- Keys with no `codeToChar` and no `KEY_SYMBOL` (none expected after capture filtering) render as nothing.

- [ ] **Step 1: Write failing tests.**

```js
const p = (code, shift=false, caps=false) => ({ code, shift, caps });
test('splits on space, keeps punctuation inside words', () => {
  const w = splitWords(typeText('hello my ms,r is'));
  expect(w.map(x => x.presses.length)).toEqual([5,2,4,2]);
  expect(w[3].separatorAfter).toBeNull();
});
test('trailing real punctuation recorded', () => {
  const w = splitWords(typeText('jr;;p, ok'));
  expect(w[0].trailing.map(t => t.code)).toEqual(['Comma']);
});
test('Enter between words is a newline', () => {
  const w = splitWords([p('KeyH'),p('KeyI'),p('Enter'),p('KeyY'),p('KeyO')]);
  // Enter followed by a letter: part of the word, not a separator
  expect(w.length).toBe(1);
  const w2 = splitWords([p('KeyH'),p('KeyI'),p('Enter'),p('Enter'),p('KeyY')]);
  expect(w2[0].separatorAfter).toBe('newline');
});
test('typedText shows symbols for non-character keys', () => {
  expect(typedText([p('CapsLock'),p('KeyB',false,true),p('KeyR',false,true)])).toBe('⇪BR');
});
test('digits and unmapped keys pass through', () => {
  expect(typedText([p('Digit4'),p('Backquote')])).toBe('4`');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/words.test.js` — expect FAIL.
- [ ] **Step 3: Implement `src/words.js`.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: split key log into words"` (add the new files first).

---

### Task 4: Candidate generation

**Files:**
- Create: `src/candidates.js`
- Test: `tests/candidates.test.js`

**Interfaces:**
- Consumes: `decodeKey`, `codeToChar`, `handOf` (Task 1); `Dictionary`, `distance` (Task 2); `Word` (Task 3).
- Produces:
  - `candidatesFor(word: Word, dict: Dictionary): { literal: Candidate|null, autocorrect: Candidate[], shiftFull: Candidate[], shiftHand: Candidate[], usedTrailing: boolean }`
  - Memoised by the word's code+case signature (a `Map` inside the module; `clearCandidateCache()` exported for tests).

Rules this task pins:
- `literal` = the typed characters (lowercased for lookup) if `dict.isWord`, else `null`.
- `autocorrect` = `dict.suggest(literalText)` only when `literal` is null, top 5, each with `distance`; sorted by distance.
- `shiftFull`: decode every press with `decodeKey(code, dir)` for `dir` in `['right','left']`; any `null` drops that direction; keep if the decoded text is a dictionary word and differs from the literal. `changed` = number of positions that differ.
- `shiftHand`: modes `(hand, dir)` for hand in `left,right` × dir in `right,left`. Per press, options = `{decodeKey(code,dir)}` if that result has `handOf === hand`, plus `{code}` itself if `handOf(code) !== hand`. Expand the product, **stop at 256 branches**. Keep dictionary words with `changed >= 2` that differ from the literal and from every `shiftFull` text. Deduplicate by text.
- Trailing punctuation: run all of the above on the full presses first; only if `literal`, `shiftFull` and `shiftHand` are all empty **and** `word.trailing` is non-empty, re-run on the presses without the trailing run and set `usedTrailing: true`.

- [ ] **Step 1: Write failing tests** (use `getTestDictionary()`, and `word(text)` = `splitWords(typeText(text))[0]` with the Task 3 encoders):

```js
test('ms,r decodes right to name', () => {
  const c = candidatesFor(word('ms,r'), dict);
  expect(c.literal).toBeNull();
  expect(c.shiftFull.map(x => [x.text, x.dir])).toEqual([['name','right']]);
});
test('jr;;p decodes to hello', () => {
  expect(candidatesFor(word('jr;;p'), dict).shiftFull[0].text).toBe('hello');
});
test('caps lock word decodes to ant', () => {
  const w = { presses: [p('CapsLock'), p('KeyB',false,true), p('KeyR',false,true)], trailing: [] };
  expect(candidatesFor(w, dict).shiftFull.map(x => x.text)).toContain('ant');
});
test('trailing comma kept as real punctuation', () => {
  const c = candidatesFor(word('jr;;p,'), dict);
  expect(c.usedTrailing).toBe(true);
  expect(c.shiftFull[0].text).toBe('hello');
});
test('one-hand decode with a single changed letter is excluded', () => {
  const c = candidatesFor(word('hwllo'), dict);
  expect(c.shiftHand.every(x => x.changed >= 2)).toBe(true);
});
test('one-hand left-hand-moved-right word is found', () => {
  // "where" typed with only the left hand moved right is "ehrtr" (h is a right-hand key, unchanged)
  const c = candidatesFor(splitWords(encodeHand('where','left','right'))[0], dict);
  expect(c.shiftHand.map(x => x.text)).toContain('where');
});
test('branch cap keeps long words fast', () => {
  const t0 = performance.now();
  candidatesFor(word('tyghbtyghbtyghbtyghb'), dict);
  expect(performance.now() - t0).toBeLessThan(500);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/candidates.test.js` — expect FAIL.
- [ ] **Step 3: Implement `src/candidates.js`.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: candidate generation (literal, autocorrect, shift, one-hand)`.

---

### Task 5: Decision rules, neighbour evidence, revisions

**Files:**
- Create: `src/decide.js`
- Test: `tests/decide.test.js`

**Interfaces:**
- Consumes: `candidatesFor` result shape (Task 4); `applyCase`, `intendedUpper` (Task 2); `Word` (Task 3).
- Produces:
  - `decideAll(words: Word[], cands: CandidateSet[], previous?: Decision[]): Decision[]` — synchronous; ties get `tie: string[]`, `chosen` = best guess, `pending: true`.
  - `applyScores(decisions: Decision[], index: number, scores: {text: string, score: number}[], hasRightContext: boolean): Decision[]` — sets `chosen` to the top score, appends the score step, `pending = !hasRightContext`.

Rules (spec §6.4), evaluated in **two passes**: pass 1 with no neighbour evidence; pass 2 where a word has neighbour evidence if the previous or next word's pass-1 decision has kind `shift-full`/`shift-hand` (and that neighbour's `dir`).

Let `L` = literal, `SF` = shiftFull, `SH` = shiftHand, `A` = best autocorrect (lowest distance), `n` = neighbour evidence.

1. `L` real:
   - `SF` empty and (`SH` empty or not `n`) → **L**, step `no error`.
   - `n` and `SF` non-empty → SF entry matching the neighbour's `dir` if one exists, else the single SF entry, else **tie** over SF. Step `neighbour shifted <dir>`.
   - `n`, `SF` empty, `SH` non-empty → single SH entry, else tie over SH.
   - not `n`, `SF` non-empty → **tie** over `[L, ...SF]`.
2. `L` not real:
   - one SF entry: `A` with `distance <= 1` → **tie** `[SF, A]`; else **SF** (`exact shift match`).
   - two SF entries: `n` → the one matching neighbour `dir`; else **tie** over SF.
   - `SF` empty, `SH` non-empty: `A` with `distance <= 1` → **A** (one-hand never goes to the model against autocorrect — plan call); one SH → **SH**; several → tie over SH.
   - otherwise `A` if any (`autocorrect`), else the typed text unchanged (`no suggestion`).
3. Best guess for a pending tie: the first entry in the tie list as built above.
4. Case: for `literal`/`autocorrect`, output the typed case pattern; for shift kinds, compute `uppers` with `intendedUpper`, where `artifactParity` flips each time an earlier press in the log was a `CapsLock` decoded as `KeyA` in a chosen shift decode.
5. Revisions: if `previous[i]` exists, was not pending, and `previous[i].chosen !== chosen`, append step `revised: <old> → <new> (<reason>)`.
6. Step text follows the spec §5 log format: one header line `<typed> → …`, candidate lines with ✓/✗, and a `chosen → <word> (<reason>)` line.

- [ ] **Step 1: Write failing tests** (local helper `run(textOrLog, previous?)` = `decideAll(words, words.map(w => candidatesFor(w, dict)), previous)` on `splitWords(typeText(text))` or a given log; a string sentence gets a trailing space so every word is finished):

```js
test('example sentence', () => {
  const d = run('hello my ms,r is Joe');
  expect(d.map(x => x.chosen)).toEqual(['hello','my','name','is','Joe']);
  expect(d[2].steps.at(-1)).toMatch(/chosen → name \(exact shift match\)/);
});
test('shifted capital kept', () => {
  expect(run(encodeText('Joe','right')).at(0).chosen).toBe('Joe');
});
test('drift in and back out', () => {
  expect(run(mixed('the', ['quick','left'], ['brown','left'], 'fox')).map(x => x.chosen))
    .toEqual(['the','quick','brown','fox']);
});
test('literal vs shift with no neighbour is a pending tie', () => {
  const d = run('i fir');
  expect(d[1].tie).toEqual(expect.arrayContaining(['fir','due','got']));
  expect(d[1].pending).toBe(true);
});
test('neighbour evidence resolves a real-word collision', () => {
  // "view" is "bore" with hands moved left; neighbours shifted left
  const d = run(mixed(['the','left'], ['bore','left'], ['me','left']));
  expect(d[1].chosen).toBe('bore');
});
test('one-hand decode never overrides a real word alone', () => {
  expect(run('is it').at(0).chosen).toBe('is');
});
test('revision is logged', () => {
  const log = typeText('i fir it ');
  const prev = run(log).map((d, i) => i === 1 ? { ...d, chosen: 'due', pending: false } : d);
  const next = run(log, prev);   // run(log, previous) → decideAll(splitWords(log), cands, previous)
  expect(next[1].steps.some(s => s.startsWith('revised: due → fir'))).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/decide.test.js` — expect FAIL.
- [ ] **Step 3: Implement `src/decide.js`.**
- [ ] **Step 4: Run** — expect PASS. If `bore`/`view` or `fir` do not behave as expected because of the Hunspell word list, replace them with pairs from `docs/collisions.md` and note the swap in the commit message.
- [ ] **Step 5: Commit** `feat: decision rules, neighbour evidence, revisions`.

---

### Task 6: Context scorer (masked language model)

**Files:**
- Create: `src/context.js`
- Test: `tests/context.test.js` (unit, with an injected fake model); `tests/context.live.test.js` (skipped unless `LIVE_MODEL=1`)

**Interfaces:**
- Produces:
  - `createScorer({ load = defaultLoad, onStatus = () => {} } = {}): { score(left: string, candidates: string[], right: string): Promise<{text: string, score: number}[]> }`
  - `defaultLoad()` dynamically imports `@huggingface/transformers` and loads `AutoTokenizer` + `AutoModelForMaskedLM` for `Xenova/distilbert-base-uncased`, once; `onStatus('loading')` before, `onStatus('ready')` after.
  - Scoring algorithm: for each candidate, tokenize it to `k` tokens; build `left + ' ' + '[MASK]'×k + ' ' + right`; run the model; candidate log-score = mean over its `k` tokens of log-softmax at each mask position for that token id. Return scores softmax-normalised across candidates, sorted descending, rounded to 2 decimals.
  - Results cached by `left|candidates|right`.

- [ ] **Step 1: Write failing unit test** with a fake `load` returning a tokenizer/model stub whose logits favour `got`:

```js
test('returns normalised, sorted scores and loads once', async () => {
  const status = [];
  const s = createScorer({ load: fakeLoad({ favour: 'got' }), onStatus: x => status.push(x) });
  const r = await s.score('i', ['fir','due','got'], 'it');
  expect(r[0].text).toBe('got');
  expect(r.reduce((a,b) => a + b.score, 0)).toBeCloseTo(1, 1);
  await s.score('i', ['fir','due','got'], 'it');
  expect(status).toEqual(['loading','ready']);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/context.test.js` — expect FAIL.
- [ ] **Step 3: Implement `src/context.js`.**
- [ ] **Step 4: Run** — expect PASS. Then run `LIVE_MODEL=1 npx vitest run tests/context.live.test.js`, which asserts `score('i will', ['use','oft'], 'it')` ranks `use` first. Expect PASS (downloads the model once).
- [ ] **Step 5: Commit** `feat: lazy masked-LM tie scorer`.

---

### Task 7: Pipeline with stale-result guard

**Files:**
- Create: `src/pipeline.js`
- Test: `tests/pipeline.test.js`

**Interfaces:**
- Consumes: `splitWords` (3), `candidatesFor` (4), `decideAll`, `applyScores` (5), scorer (6).
- Produces:
  - `createPipeline({ dict, scorer, onUpdate: (result) => void }): { run(log: KeyPress[]): Promise<void> }`
  - `result = { typed: string, words: Word[], decisions: Decision[], tentative: string|null, modelStatus: 'idle'|'loading'|'ready' }`
  - `run` processes only finished words (`separatorAfter !== null`); the unfinished last word becomes `tentative` (its typed text). It calls `onUpdate` once synchronously with ties pending, then scores each tie (left context = chosen words before it, right context = chosen words after it, may be empty) and calls `onUpdate` again.
  - Each `run` increments a generation counter; async results from an older generation are dropped and never reach `onUpdate`.
  - `previous` decisions passed to `decideAll` are the last delivered decisions.

- [ ] **Step 1: Write failing tests.**

```js
test('sync update first, scored update second', async () => {
  const updates = [];
  const pl = createPipeline({ dict, scorer: fakeScorer({ got: 0.9 }), onUpdate: r => updates.push(r) });
  await pl.run(typeText('i fir it '));
  expect(updates[0].decisions[1].pending).toBe(true);
  expect(updates.at(-1).decisions[1].chosen).toBe('got');
});
test('stale async results are dropped', async () => {
  const updates = [];
  const slow = slowScorer(50);   // resolves after 50 ms
  const pl = createPipeline({ dict, scorer: slow, onUpdate: r => updates.push(r) });
  const a = pl.run(typeText('i fir '));
  const b = pl.run(typeText('i fir it is '));
  await Promise.all([a, b]);
  expect(updates.every(u => u.words.length === 4 || u === updates[0])).toBe(true);
});
test('unfinished word is tentative', async () => {
  const updates = [];
  const pl = createPipeline({ dict, scorer: fakeScorer({}), onUpdate: r => updates.push(r) });
  await pl.run(typeText('hello wor'));
  expect(updates.at(-1).tentative).toBe('wor');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/pipeline.test.js` — expect FAIL.
- [ ] **Step 3: Implement `src/pipeline.js`.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: pipeline with stale-result guard`.

---

### Task 8: Key capture, examples, rendering, page

**Files:**
- Create: `src/capture.js`, `src/examples.js`, `src/render.js`, `src/main.js`, `index.html`, `src/style.css`
- Test: `tests/capture.test.js`, `tests/examples.test.js`

**Interfaces:**
- Consumes: `createPipeline` (7), `loadDictionary` (2), `createScorer` (6), `encodeKey`, `handOf` (1).
- Produces:
  - `attachCapture(el: HTMLElement, onLog: (log: KeyPress[]) => void): { setLog(log: KeyPress[]): void, detach(): void }` — rules:
    - Ignore keydown with `metaKey`/`ctrlKey`/`altKey` (let the browser handle it).
    - `Backspace` pops the last press. Arrow keys, `Home`, `End`, `PageUp`, `PageDown`, `Escape`: `preventDefault`, ignored.
    - `Tab`, `Enter`, `CapsLock`, and every code in `ROWS`, `Space`, digits: `preventDefault`, push `{code, shift: e.shiftKey, caps: e.getModifierState('CapsLock')}`.
    - `ShiftLeft`/`ShiftRight`: remembered on keydown; pushed as a press **only** if its keyup arrives with no other keydown in between (a lone Shift = shifted `z` or `/`).
    - `paste`, `drop`, `cut` events: `preventDefault`. On `click`/`select`/`focus`, move the caret to the end.
  - `EXAMPLES: { id: string, label: string, log: KeyPress[] }[]`, built with helpers `encodeText(text, dir)` and `encodeHand(text, hand, dir)`. Encoding a letter with Caps Lock in the sequence must set `caps: true` on following presses, as a real keyboard would. Entries:
    1. `full` — "Hands moved right": `hello my name is Joe`, whole sentence right.
    2. `drift` — "Drift in and back": `the quick brown fox`, only `quick brown` left.
    3. `one-hand` — "One hand drifted": `where are you`, left hand moved right.
    4. `capslock` — "Caps Lock": `I saw an ant`, only `ant` moved left (`CapsLock, KeyB, KeyR`).
    5. `tie-1`, `tie-2` — the two ties chosen in `docs/collisions.md` (Task 2), each in a short sentence that gives the model context, e.g. `i will idr it` (use) / `so viyr` (cute).
    Every example ends with a Space so all words are finished.
  - `render(result, els)` — writes `typed` into the input field, the corrected text (chosen words + separators + punctuation; pending ties and the tentative word wrapped in `<span class="pending">`) into the corrected panel, and the step log (one block per word, `steps` lines, newest revision highlighted) into the steps panel; shows "loading context model…" while `modelStatus === 'loading'`; shows a Caps Lock notice when the last press has `caps: true`.
  - `index.html`: heading, one-paragraph "how it works" (script first, model only for ties), input `<textarea id="typed">`, `<div id="corrected">`, `<pre id="steps">`, example buttons row, a note that live typing needs a physical keyboard.

- [ ] **Step 1: Write failing tests.**

```js
// capture.test.js (jsdom)
test('records codes, handles backspace and lone shift', () => {
  const el = document.createElement('textarea'); let log;
  attachCapture(el, l => log = l);
  key(el, 'keydown', 'KeyJ'); key(el, 'keydown', 'KeyR'); key(el, 'keydown', 'Backspace');
  key(el, 'keydown', 'ShiftLeft'); key(el, 'keyup', 'ShiftLeft');
  expect(log.map(x => x.code)).toEqual(['KeyJ','ShiftLeft']);
});
test('shift used as modifier is not recorded', () => {
  const el = document.createElement('textarea'); let log;
  attachCapture(el, l => log = l);
  key(el, 'keydown', 'ShiftLeft'); key(el, 'keydown', 'KeyJ', { shiftKey: true }); key(el, 'keyup', 'ShiftLeft');
  expect(log).toEqual([{ code: 'KeyJ', shift: true, caps: false }]);
});
test('tab is prevented and recorded', () => {
  const el = document.createElement('textarea'); let log;
  attachCapture(el, l => log = l);
  const ev = key(el, 'keydown', 'Tab');
  expect(ev.defaultPrevented).toBe(true);
  expect(log.at(-1).code).toBe('Tab');
});
// examples.test.js — every example decodes to its intended sentence through the real pipeline
test.each(EXAMPLES.filter(e => !e.id.startsWith('tie')))('%s', async (ex) => {
  const r = await runPipeline(ex.log, fakeScorer({}));
  expect(correctedText(r)).toBe(ex.expected);
});
```

(`EXAMPLES` entries carry `expected: string` for this test; tie examples are checked in the live model test instead.)

- [ ] **Step 2: Run** `npx vitest run tests/capture.test.js tests/examples.test.js` — expect FAIL.
- [ ] **Step 3: Implement** `src/capture.js`, `src/examples.js`, `src/render.js`, `src/main.js`, `index.html`, `src/style.css`. Layout and visual design are the builder's call (spec §9); panels stack on narrow screens.
- [ ] **Step 4: Run** `npm test` — expect all PASS.
- [ ] **Step 5: Manual check.** `npm run dev`, open the page in Chrome and Safari on macOS:
  - type `jr;;p ,u ms,r od Kpr ` → corrected shows `hello my name is Joe`;
  - type a word normally, then shifted, then normally → only the shifted word is corrected;
  - press Tab mid-sentence → focus stays in the field;
  - click each example button → output and step log match the spec §5 formats; a tie example shows "loading context model…" then scores.
- [ ] **Step 6: Commit** `feat: key capture, examples, page`.

---

### Task 9: GitHub Pages deploy and README

**Files:**
- Create: `.github/workflows/pages.yml`, `README.md`

- [ ] **Step 1: Write `.github/workflows/pages.yml`** — on push to `main`: checkout, setup Node 20, `npm ci`, `npm test`, `npm run build`, upload `dist` with `actions/upload-pages-artifact@v3`, deploy with `actions/deploy-pages@v4`.
- [ ] **Step 2: Write `README.md`** — what it is (the thesis in two sentences), how shift decoding works (the key table idea), where the model is used (ties only), the numbers from `docs/collisions.md`, `npm install` / `npm run dev` / `npm test`, and "enable Pages → GitHub Actions in repo settings".
- [ ] **Step 3: Verify** `npm run build && npx vite preview` — open the preview URL; the page loads with relative asset paths and `dict/en.aff` is fetched successfully (Network tab, status 200).
- [ ] **Step 4: Commit** `chore: Pages deploy workflow and README`.

The GitHub repo itself is created and linked later by the user; no push happens in this plan.
