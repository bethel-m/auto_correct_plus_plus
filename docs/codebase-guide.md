# auto correct ++ — codebase guide

This is the developer's guide to the whole project: what every file does, the reasoning behind
every rule, and every edge case we know about, including the ones that are still broken. If you
change the code, this is the document to update.

All step logs quoted here are real output of the current code (`main`, December 2026), produced
by running the pipeline in Node. Where a tie is involved, the scores come from the real
DistilBERT model unless the text says otherwise.

---

## Contents

1. [What the project is](#1-what-the-project-is)
2. [Repository map](#2-repository-map)
3. [Running, testing, building, deploying](#3-running-testing-building-deploying)
4. [Architecture in one picture](#4-architecture-in-one-picture)
5. [The data model](#5-the-data-model)
6. [Module by module](#6-module-by-module)
7. [The decision rules, in order](#7-the-decision-rules-in-order)
8. [Worked traces](#8-worked-traces)
9. [Case and Caps Lock in depth](#9-case-and-caps-lock-in-depth)
10. [Punctuation in depth](#10-punctuation-in-depth)
11. [The context model in depth](#11-the-context-model-in-depth)
12. [Revisions and pending words](#12-revisions-and-pending-words)
13. [Testing](#13-testing)
14. [The collision report](#14-the-collision-report)
15. [Decision log](#15-decision-log)
16. [Known bugs and limitations](#16-known-bugs-and-limitations)
17. [Extending the project](#17-extending-the-project)
18. [Glossary](#18-glossary)

---

## 1. What the project is

A web page with three panels:

- **Your text**: a text field that records physical key presses.
- **Corrected**: the text after correction, updated on every key press.
- **Steps**: for each finished word, every reading that was tried and why one was chosen.

The headline feature is **shift correction**. If your hands sit one key to the right of home row
and you type "hello", the keyboard produces `jr;;p`. The page turns `jr;;p` back into "hello".

**The thesis.** People assume this needs machine learning. It does not. A keyboard is a fixed
grid, so a one-key shift is a fixed mapping, and reversing it is a table lookup. The
project uses a model for exactly one job: choosing between two readings that the script finds
equally valid (for example, `idr` is "use" if your hands moved right and "oft" if they moved
left). Everything else is plain rules, and every rule is visible in the step log.

Normal autocorrect (misspellings like `teh`) is also there, from an existing library (Hunspell
via `nspell`), because a user expects it. It is deliberately the weaker signal: an exact shift
decode beats any fuzzy autocorrect suggestion.

**Scope.** QWERTY only. One-key horizontal shifts only (left or right, not up or down). Both
hands moved, or one hand moved. Live typing needs a physical keyboard; phones get example
buttons.

---

## 2. Repository map

```
shift-correct/                    (local folder name; the project is "auto correct ++")
├── index.html                    page skeleton: three panels, examples row, footer
├── src/
│   ├── main.js                   wiring: load dictionary, create scorer + pipeline, attach capture
│   ├── capture.js                keyboard events → key log (owns every edit to the text field)
│   ├── keyboard.js               QWERTY grid, decode/encode one key, key → character, hand of a key
│   ├── words.js                  key log → words; leading/trailing punctuation; typed text
│   ├── case.js                   upper/lower case rules (Shift, Caps Lock, Caps Lock "slips")
│   ├── dictionary.js             Hunspell wrapper: isWord, isWordStrict, suggest
│   ├── distance.js               Damerau–Levenshtein (OSA) edit distance
│   ├── candidates.js             every reading of one word (literal, autocorrect, shifts)
│   ├── common-words.js           149 most frequent English words (kept as typed unless a neighbour shifted)
│   ├── decide.js                 rules that choose a reading; case; step log; revisions
│   ├── context.js                the only model: DistilBERT masked-LM tie scorer
│   ├── pipeline.js               runs everything on each key-log change; async tie scoring
│   ├── render.js                 draws the three panels
│   ├── encode.js                 text → key presses (for tests and example buttons)
│   ├── examples.js               the seven example buttons
│   └── style.css                 light/dark theme, responsive layout
├── scripts/
│   ├── copy-dict.mjs             postinstall: copy dictionary-en into public/dict/
│   └── collisions.mjs            npm run collisions → docs/collisions.md
├── tests/                        Vitest suites (see §13), helpers/ with fake dictionary loaders and models
├── docs/
│   ├── codebase-guide.md         this file
│   ├── collisions.md             generated collision report (plus one hand-written section)
│   └── superpowers/              the original design spec and implementation plan
├── .github/workflows/pages.yml   CI: install, test, build, deploy to GitHub Pages
├── vite.config.js                base './', target es2022, jsdom test environment
└── package.json
```

`public/dict/` is **generated** (by `postinstall`) and git-ignored. So are `node_modules/` and
`dist/`.

---

## 3. Running, testing, building, deploying

```bash
npm install        # also runs postinstall → public/dict/en.aff, en.dic
npm run dev        # Vite dev server
npm test           # vitest run (99 tests; 3 live-model tests skipped)
npm run build      # → dist/
npm run collisions # regenerate docs/collisions.md
```

```bash
LIVE_MODEL=1 npx vitest run tests/context.live.test.js
```

That last command runs the real DistilBERT model in Node (downloads about 70 MB once).

**Why `postinstall` copies the dictionary.** `nspell` needs the raw `.aff`/`.dic` text. The
`dictionary-en` package exposes them as files inside `node_modules`, which the browser cannot
fetch. Copying them into `public/` makes Vite serve them as static files at
`<base>/dict/en.aff`. `copy-dict.mjs` exits quietly if `node_modules/dictionary-en` does not exist
yet (some installers run `postinstall` before dependencies land).

**Why `base: './'`.** GitHub Pages serves the site under `/<repo-name>/`. A relative base makes
the built asset URLs work at any path, without hard-coding the repo name. `loadDictionary()`
uses `import.meta.env.BASE_URL` for the same reason.

**Why `target: 'es2022'`.** `main.js` uses top-level `await` (it waits for the dictionary before
enabling the text field). Vite's default target rejects that. Cost: browsers older than about
2021 are not supported.

**CI and deploy** (`.github/workflows/pages.yml`). On push to `main` (or manual dispatch):
`npm ci` → `npm test` → `npm run build` → upload `dist/` → deploy with `actions/deploy-pages`.
`concurrency: pages` with `cancel-in-progress` means a newer push cancels an older deploy.

**CI edge case: the CUDA download.** `@huggingface/transformers` depends on `onnxruntime-node`,
whose install script tries to download CUDA GPU binaries on Linux x64. That download returned a
404 and broke `npm ci` on GitHub's runner. The site runs the model in the browser (via
`onnxruntime-web`), so the workflow sets `ONNXRUNTIME_NODE_INSTALL_CUDA: skip` on the `npm ci`
step. macOS never tries the download, which is why it only showed up in CI.

To deploy for the first time: repository Settings → Pages → Source = **GitHub Actions**.

---

## 4. Architecture in one picture

```mermaid
flowchart TD
  K[keydown / keyup] -->|capture.js| L[key log: Press array]
  L -->|pipeline.run| S[splitWords: words + leading/trailing punctuation]
  S --> C[candidatesFor each word: literal, autocorrect, shift-full, shift-hand]
  C --> D[decideAll: rules + neighbour evidence + case + step log]
  D -->|sync| R[render: three panels]
  D -->|ties only| M[context.js: DistilBERT scores]
  M -->|applyScores, if still the newest run| R
```

Key properties:

- **The key log is the single source of truth.** The text field only *displays*
  `typedText(log)`. Every edit (typing, Backspace, example buttons, Clear) changes the log, and
  the whole pipeline re-runs from scratch on the full log.
- **Re-running everything is cheap** because `candidatesFor` is cached per word signature, and
  the rules are linear in the number of words.
- **Synchronous first, async second.** The script's answer renders immediately. Ties render
  with a best guess marked *pending*, then update when the model answers.
- **Newest run wins.** A generation counter drops model answers that arrive after a newer key
  press started a new run.

---

## 5. The data model

### Press

```js
{ code: 'KeyJ', shift: false, caps: false }
```

- `code` is `KeyboardEvent.code`, the *physical* key, independent of layout and modifiers. This
  is the core design choice: a shifted hand can land on Tab, Caps Lock, Shift or Enter, and those
  keys produce no character. With `event.key` they would be invisible; with `event.code` they
  are just more positions on the grid.
- `shift` is whether Shift was held (`event.shiftKey`).
- `caps` is the Caps Lock state when the key was pressed (`getModifierState('CapsLock')`).

### Word (from `splitWords`)

```js
{ index, start, presses, leading, trailing, separatorAfter }
```

- `presses`: every press of the word, including leading and trailing punctuation.
- `leading`: a prefix of `presses` that looks like opening punctuation (`'`, `"`, `(`).
- `trailing`: a suffix that looks like closing punctuation (`,` `.` `;` `'` `"` `?` `!` `)`).
- `separatorAfter`: `'space'`, `'newline'`, or `null` for the word still being typed.

`leading`/`trailing` are only *hints*. Candidates first try the whole word, because `;` `,` `.`
`/` `'` are exactly what letters become when shifted (see §10).

### Candidates (from `candidatesFor`)

```js
{
  typed,          // the word's characters as typed (null if a press has no character, e.g. Tab)
  literal,        // { text, kind: 'literal', weak } if the typed word is in the dictionary
  autocorrect,    // up to 5 Hunspell suggestions with edit distance, nearest first
  shiftFull,      // both hands moved: up to one per direction
  shiftHand,      // one hand moved: any number
  attempts,       // what each full-shift direction decoded to (for the step log), even failures
  fixed,          // true if the word contains a digit or symbol key: never corrected
  usedTrailing,   // true if the readings were generated for the core without punctuation
  core,           // [start, end) of the presses the readings cover
}
```

A shift candidate carries `dir` (`'right'` or `'left'`: the way the hands moved), `codes` (the
intended key codes), `changed` (how many keys differ from the typed ones), and for full shifts
`suffix` (decoded punctuation peeled off the end), `capsA` (a Caps Lock press decoded to "a"),
and `weak` (a one-key reading). One-hand candidates carry `hand`.

### Decision (from `decideAll`)

```js
{ index, typed, presses, separatorAfter, cands, chosenCand, kind, dir, hand,
  tie, tieCands, pending, reason, scoreLine, revisions, chosen, prefix, suffix, steps }
```

`chosen` is the final cased text. `prefix` + `chosen` + `suffix` is what appears in the Corrected
panel. `steps` is the step log for the word.

### Pipeline result (passed to `render`)

```js
{ typed, words, tentative, decisions, modelStatus, capsOn }
```

`tentative` is the raw text of the word still being typed (no separator yet). `modelStatus` is
`'idle' | 'loading' | 'ready' | 'error'`.

---

## 6. Module by module

### 6.1 `keyboard.js`: the grid

```js
ROWS = [
  [Backquote, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, Minus, Equal],
  [Tab, Q, W, E, R, T, Y, U, I, O, P, BracketLeft, BracketRight, Backslash],
  [CapsLock, A, S, D, F, G, H, J, K, L, Semicolon, Quote, Enter],
  [ShiftLeft, Z, X, C, V, B, N, M, Comma, Period, Slash, ShiftRight],
]
```

- `decodeKey(code, dir)`: the key you *meant* if your hands moved `dir`. Hands moved right →
  you meant the key to the **left** of what you hit (`STEP.right = -1`). Returns `null` off the
  end of a row or for a key not on the grid.
- `encodeKey(code, dir)`: the inverse, the key you *hit* if you meant `code`.
- `codeToChar(code, upper)`: the character a key produces. Letters use `upper`. Symbol keys use
  a `[plain, shifted]` pair. Returns `null` for keys with no character (Tab, Caps Lock, Shift,
  Enter).
- `KEY_SYMBOL`: how non-character keys are shown in the text field (`⇥ ⇪ ⇧ ↵`).
- `handOf(code)`: `'left'` or `'right'` by standard touch-typing assignment; `null` off the grid.

**Decisions and edge cases**

- **Four rows, including the number row.** The number row is on the grid so that shifted
  sentence punctuation on it decodes: `!` (Shift+1) typed with hands moved right is `@`
  (Shift+2), and with hands moved left is `~` (Shift+Backquote). Digits themselves are still
  never corrected: a word with an *unshifted* number-row key is left as typed (`isFixed` in
  `candidates.js`). So `2024` typed with shifted hands stays as the digits typed. The row was
  originally left out; it was added when the guide showed that shifted `!` could not be decoded.
- Backspace is not on the grid (Equal shifted right would hit it), because Backspace edits the
  log rather than being recorded.
- **Edge keys are real positions.** With hands moved left, `a` is typed as Caps Lock, `q` as
  Tab and `z` as left Shift. With hands moved right, `'` is typed as Enter, `/` as right Shift
  and `]` as Backslash. This is why `capture.js` records lone Shift taps and Caps Lock, and why
  Enter can sit inside a word.
- **Rows are treated as straight lines.** Physical stagger is ignored: a shift is a step along a
  row, never diagonal.

### 6.2 `capture.js`: keyboard events → key log

`attachCapture(el, onLog)` listens on the text field and returns `{ setLog, detach }`.

- **Recorded keys**: everything in `ROWS`, plus Space, Backquote, Minus, Equal, Digit0–9.
  `preventDefault()` is called so the browser never edits the field itself.
- **Backspace** removes the last *press* from the log (not the last character). Deleting a
  Caps Lock press removes it like any other press.
- **Ignored and blocked**: arrows, Home/End, PageUp/PageDown, Escape. Cursor movement would
  break "the field shows the log", so the cursor is pinned to the end (on click, select and
  focus).
- **Paste, drop and cut are blocked.** Pasted text has no physical key codes to decode.
- **Shortcuts pass through**: any key with Cmd/Ctrl/Alt held is ignored entirely (so Cmd+R,
  Cmd+L and similar still work).
- **Lone Shift.** Shift is normally a modifier. It is recorded as a press only if it is pressed
  and released with no other key in between (`pendingShift`). That lone tap is what typing `z`
  with hands moved left produces (or `/` with hands moved right). The recorded press has
  `shift: false`.
- **Shift pressed while the other Shift is held.** `?` is Shift+`/`. With hands moved right,
  `/` is right Shift, so a shifted `?` is *left Shift held + right Shift pressed*. `shiftsDown`
  tracks which Shift keys are down; when one is pressed while the other is held, it is recorded
  immediately as a key with `shift: true` (and the held one is no longer a lone-tap candidate).
  Auto-repeat keydowns of a held Shift are ignored.
- **Caps Lock arrives oddly.** On macOS Chrome, turning Caps Lock *off* sends only a `keyup`.
  `capsDown` tracks whether a keydown was seen. A keyup without one is recorded as a press, so
  Caps Lock is recorded exactly once per tap whichever events arrive.
- `setLog(next)` replaces the whole log (used by example buttons and Clear).

**Edge cases**

- macOS can ignore a very quick Caps Lock tap (no toggle). The press is still recorded, and
  `caps` on the following presses reveals whether it actually toggled. `decide.js` uses that (§9).
- `caps` comes from `getModifierState('CapsLock')` at keydown. Whether the Caps Lock keydown
  itself reports the state before or after the toggle differs between browsers. The code only
  relies on the `caps` of *other* presses.
- Keys that are neither recorded nor blocked (Numpad, F-keys, Delete) are not prevented. A
  Numpad digit briefly appears in the field and is overwritten by the next render (deferred
  minor M3).
- Alt/Cmd+Backspace edits the field directly (it is a shortcut, so it is ignored) and is then
  overwritten. The log is unchanged (M3).
- Tab is recorded and prevented, so keyboard users cannot Tab out of the field (M4).

### 6.3 `words.js`: key log → words

`splitWords(log, { joinEnter })`:

- **Only Space and Enter separate words.** Punctuation keys stay inside words, because shifted
  letters *become* punctuation (`l` shifted right is `;`).
- **Enter is a newline by default.** It joins two halves into one word only when
  `joinEnter(leftPresses, rightPresses)` says so. The pipeline's `joinEnter` (§6.10) says yes
  when the joined word has a right-shift reading (`'` shifted right is Enter, so `I'm` shifted
  right is `O↵,`).
- After splitting, each word gets `trailing` (closing punctuation at the end) and `leading`
  (opening punctuation at the start, never overlapping `trailing`).

Trailing punctuation keys: `Comma Period Semicolon Quote Slash Digit1 Digit0`. Of these, Slash,
Digit1 and Digit0 count **only when Shift is held** (`? ! )`). A plain `/` is what `.` becomes
when shifted right, so it must stay part of the word. A plain `1` or `0` is a digit.

Leading punctuation: `Quote` (`'` or `"`) or shifted `Digit9` (`(`).

`pressChar(p)`: the character a press produced. For letters, uppercase when Shift and Caps Lock
disagree. For symbols, the Shift state alone (Caps Lock does not affect symbols).

`typedText(log)`: what the text field shows. Space → `' '`, Enter → `'\n'`, other non-character
keys → their `KEY_SYMBOL`, anything else unknown → empty.

### 6.4 `case.js`

- `intendedUpper(press, parity)`: `shift !== (caps !== (parity === 1))`. Uppercase when Shift
  and the *effective* Caps Lock disagree. `parity` flips the effective Caps Lock when an earlier
  Caps Lock press was a slip (a shifted "a"), so its toggle is undone (§9).
- `applyCase(word, uppers)`: if every letter was upper → all caps. If the first was upper →
  Capitalised. Otherwise lowercase. Used when a candidate's length differs from the presses
  (autocorrect suggestions), where per-letter case cannot be mapped.

### 6.5 `dictionary.js`

One Hunspell dictionary (`dictionary-en` through `nspell`) answers every "is this a word"
question, so the literal check, shift decodes and autocorrect never disagree.

- `isWord(w)`: as typed, lowercase, or **uppercase**. Used for typed words. The uppercase form
  is what makes `ok` a word: Hunspell lists it only as `OK`.
- `isWordStrict(w)`: as typed or lowercase only. Used for **shift decodes**. With the loose
  check, decodes like `sm` (for `an`) and `od` (for `is`) matched abbreviations (`SM`, `OD`), and
  almost every short shifted word became a tie.
- `suggest(w)`: Hunspell suggestions.

### 6.6 `distance.js`

Optimal-string-alignment Damerau–Levenshtein, case-insensitive. A transposition (`teh`/`the`)
costs 1. Used only to label and order autocorrect suggestions.

### 6.7 `candidates.js`: every reading of one word

`candidatesFor(word, dict)` builds all readings. It is the biggest module, so here it is step
by step.

**1. The literal reading.** The typed characters, *skipping Caps Lock presses* (Caps Lock is a
modifier in a literal reading). If any other press has no character (Tab, Shift, Enter), `typed`
is `null` and there is no literal. If `dict.isWord(typed)`, the literal candidate exists. Two
flags make it harder to override (rule 4 in §7):

- `weak: true` when it only matched through the uppercase form (`ok`, listed as `OK`).
- `common: true` when it is in `COMMON_WORDS` (`common-words.js`), the 149 most frequent
  English words.

**2. Fixed words.** If any press is a Numpad key, Backslash, or a number-row key (digit, Minus,
Equal, Backquote) *without Shift*, the word is a number or symbol. It gets no shift readings and
no autocorrect, and stays as typed (`2024` used to be "corrected" to `202nd`). Number-row keys
*with* Shift (`! @ ~`…) do not freeze the word, because a shifted hand produces them (§6.1), but
a word containing one gets no autocorrect (Hunspell cannot fix `@home`).

**3. Full-shift readings** (`fullShift`), once per direction:

- Decode every press. If any decode falls off the grid, the attempt is recorded as
  "runs off the keyboard".
- `readCodes` turns the intended codes into text. It returns `null` if a decoded key has no
  character, for example a typed `a` with hands moved right means you intended Caps Lock, which
  is impossible for a letter. **Special case:** a typed Caps Lock decoded to `KeyA` becomes "a",
  and from that point the effective Caps Lock is flipped (`parity ^= 1`) because the toggle was a
  slip.
- `readCodes` produces four case forms: `cased` (whole-word pattern), `perLetter` (exact case
  of each letter), `inverted` (every letter's case flipped; only when some press had Caps Lock
  on, to undo a slip from an earlier word) and plain lowercase `text`.
- `isReal`: the text must match `WORD_SHAPE` (`letters`, optionally `'letters`) **and** one of
  the four forms must pass `isWordStrict`. `WORD_SHAPE` exists because nspell accepts `joe.`
  and similar, which would stop punctuation from being peeled.
- **Peeling decoded punctuation.** If the whole decode is not a word, trailing decoded
  punctuation (`, . ; : ? ! ' "`) is peeled off, and the rest is checked again. That is how
  `jr;;p.` → `hello` + suffix `,`. The suffix is kept in the output. **Exception:** a `;` or `:`
  decoded from a *letter* key is not peeled. That is an `l` read with hands moved left, and
  without the exception a correctly typed `well` read as `er` + `;;` and tied with itself.
  A right-shifted `;` is typed on the Quote key, so it is still peeled (`wait; then go` works).
  Cost: a *left*-shifted semicolon (typed as `l`) is not decoded.
- A full-shift reading equal to the literal is dropped (it adds nothing).
- `weak: true` when the reading is a single key. Single letters (`a`, `s`, `d`...) are all
  dictionary words, so one-key readings would otherwise turn every one-letter word into a
  correction.
- `capsA: true` when a Caps Lock press decoded to "a".
- `changed`: number of keys whose intended code differs from the typed one.

**4. One-hand readings** (`oneHandCodes`). For each hand and direction, build every combination
where that hand's keys are decoded and the other hand's keys stay:

- A key on the moving hand *must* decode to a key on the same hand.
- A key on the other hand stays.
- A key that sits on the other hand's side but decodes to the moving hand (the boundary,
  `T`/`Y`, `G`/`H`, `B`/`N`) has both options, so the combinations branch.
- Branches are capped at `MAX_BRANCHES = 256`. Excess branches are silently dropped (M6).
- Only readings that change **at least 2 keys** are kept. A 1-key change is autocorrect's
  territory, and allowing it floods the list with noise.
- Readings already present (literal, full shift) are not repeated.

**5. Autocorrect.** Only if there is no literal reading, `typed` is not `null`, and the word has
no number-row symbol. *All* Hunspell suggestions are lowercased, given an edit distance, and
sorted: nearest first, then suggestions made of the **same letters** as the typed word (a
transposition, the most common typo), then Hunspell's own order. The top 5 are kept. Ranking
before cutting matters: for `teh`, Hunspell lists `ten` first and `the` ninth, so the earlier
"take 5, then sort" gave `ten`.

**6. The punctuation retry.** If the whole word produced no *exact* reading (no literal, no
strong full shift, no one-hand shift) and it has leading or trailing punctuation, everything is
generated again for the core without that punctuation, and `usedTrailing`/`core` record it.
Order matters: the whole word is tried first, so `hello,` typed shifted (`jr;;p.`) is decoded,
not split.

**7. Cache.** Results are cached in a module-level `Map` keyed by each press's code, Shift and
Caps Lock, for the presses, leading and trailing. The cache is never evicted
(`clearCandidateCache()` is for tests). In a very long session it grows with every distinct word
typed. The key depends on the word's fields, so a new field that affects candidates must be
added to `signature` (M5).

### 6.8 `decide.js`: choosing a reading

The core is `choose(cands, neighbourEvidence)`, described rule by rule in §7. Around it:

- **`evidence(cands, pick)`**: what a word tells its neighbours. A decided shift gives its
  `dir` (and `hand` for a one-hand shift). A word with no literal and exactly one strong full
  shift also gives its `dir`, even if it is still tied, because it is clearly shifted.
- **`pickAll`**: first pass with no evidence. Then up to 4 rounds where each word gets evidence
  from its left neighbour, or else its right neighbour, and is decided again. The rounds stop
  early when nothing changes. Iteration is needed because evidence spreads: a word that is only
  decided as shifted in round 1 (thanks to its own neighbour) can then serve as evidence for the
  next word in round 2. Four rounds is a cap, not a requirement; real sentences settle in one or
  two.
- **`finalize`**: applies case across *all* words in order (a Caps Lock slip affects every
  later word), adds prefix/suffix punctuation and builds the step log.
- **`decideAll(words, cands, previous)`**: runs `pickAll`, carries over earlier tie answers and
  revisions from the previous run (§12), then `finalize`.
- **`applyScores(decisions, index, scores, hasRightContext)`**: installs the model's winner for
  one tie, logs scores and any revision, and marks the word pending if there is no right
  context yet.

**Step log format** (`stepsFor`):

```
<typed>
  literal "<text>" ✓ dictionary            (if the typed word is a word)
  autocorrect → <text> (<n> edits)         (or "autocorrect: no suggestion")
  shift right → "<text>" ✓|✗               (or "(runs off the keyboard) ✗")
  shift left  → "<text>" ✓|✗
  one hand (<hand> hand moved <dir>) → "<text>" ✓
  kept "<prefix>…<suffix>" as punctuation
  tie → context model
  scores: a 0.95 · b 0.05
  revised: <from> → <to> (<reason>)
  chosen → <text> (<reason>)
```

A word that was kept as typed collapses to one line with its reason: `fine → no error`,
`in → common word, kept as typed`.

### 6.9 `context.js`: the only model

`createScorer({ load, onStatus })` returns `{ score(left, candidates, right) }`. Details in §11.

### 6.10 `pipeline.js`

`createPipeline({ dict, scorer, onUpdate })` returns `{ run(log), setModelStatus }`.

`run(log)`:

1. `gen = ++generation`.
2. Split words with `joinEnter`. Words with a separator are *finished*; the one without is
   *tentative* and shown raw (it is not corrected while you are still typing it).
3. `decideAll` with the previous run's decisions → emit immediately.
4. For each tie, in order: build left context (up to `CONTEXT_WORDS = 8` chosen words before)
   and right context (up to 8 after), lowercase both, `await scorer.score(...)`.
   - If a newer run started meanwhile (`gen !== generation`), stop silently.
   - If the scorer throws, set `modelStatus = 'error'`, emit the best guesses, stop.
   - Otherwise `applyScores` and emit again.

`joinEnter(left, right)`: **vetoed** when both halves are multi-letter typed words (a real
`hello↵world` stays two lines). Otherwise yes if the joined presses have a *right*-shift full
reading. Single letters are excluded from the veto because the left half of a contraction is
often one letter (`O` in `O↵,` = `I'm`).

`setModelStatus(status)` re-emits the last result with the new status, so the page can show
"loading context model…" while the model downloads.

### 6.11 `render.js`

- `correctedText(result)`: joins `prefix + chosen + suffix` and separators for every visible
  word, then the tentative word, trimmed at the end. A word that comes out empty (a lone Caps
  Lock press) is hidden together with its separator.
- `render(result, els)`: writes the text field from the log, draws the Corrected spans
  (`fixed` when the output differs from the typed text, ignoring case; `pending` while a tie
  waits; `typing` for the tentative word), draws one `<pre>` step block per word, shows model
  status lines and the Caps Lock notice, and scrolls the steps to the bottom.

Edge cases: `fixed` compares `chosen` (without punctuation) with `typed` (with punctuation), so a
correct `hello,` is highlighted as changed (M1). The Corrected panel joins words with single
separators, so repeated spaces collapse (M2).

### 6.12 `encode.js` and `examples.js`

`encode.js` turns text into presses: `typeText` (normal), `encodeText(text, dir)` (both hands
moved), `encodeHand(text, hand, dir)` and `mixed(...parts)` (some words shifted). The encoder
models a person who **does not notice Caps Lock**: if a shifted `a` hits Caps Lock, the
following presses carry `caps: true`, but Shift is held only for the capitals the person
intends. This matches what a real keyboard records.

The encoder cannot shift digits (they are off the grid), so `!` stays `!` in a "shifted"
sentence. A real hand would hit `@` instead (§16).

`examples.js` holds seven examples (`id`, `label`, `log`, `expected`, optional `tieWinner`).
`finish(log)` appends a Space with the Caps Lock state of the last press, so the last word is
finished and the Caps Lock notice is correct. The tie sentences were chosen so DistilBERT picks
the intended word with a wide margin (§8).

### 6.13 `main.js`, `index.html`, `style.css`

`main.js` shows "loading dictionary…", awaits the dictionary (top-level await), enables and
focuses the field, creates the scorer (its `onStatus` forwards to the pipeline), creates the
pipeline (its `onUpdate` renders, adding `capsOn` from the last press), attaches capture, and
creates one button per example plus Clear.

The text field starts `disabled` in HTML and has `spellcheck`, `autocomplete` and
`autocapitalize` off, so the browser's own correction does not interfere.

`style.css` uses CSS variables with a `prefers-color-scheme: dark` override and a responsive
layout. There is no manual theme toggle.

---

## 7. The decision rules, in order

`choose(c, n)`, where `c` is the word's candidates and `n` is neighbour evidence (or `null`).
Names: **L** literal, **SF** full shifts, **strong** non-weak full shifts, **SH** one-hand
shifts, **A** best autocorrect.

| # | Condition | Result | Reason shown | Why |
|---|---|---|---|---|
| 1 | a strong SF has `capsA` | that SF | `Caps Lock was a shifted "a"` | A Caps Lock press inside a word that decodes to a real word is almost certainly a slip. It even beats a real literal (`⇪BR` reads literally as `br`). |
| 2 | L, and `n` matches an SF direction | that SF | `neighbour shifted <dir>` | `od` is a word, but next to shifted words it is `is`. |
| 3 | L, and `n` matches an SH hand and direction | that SH | `neighbour shifted <dir>` | Same, for one hand. |
| 4 | L, and (`n` exists or no strong SF) | L | `no error` | A neighbour shifted the *other* way, or not shifted, is evidence for the typed word. |
| 4b | L is `common` (strong SF exists, no evidence) | L | `common word, kept as typed` | `in`, `we`, `of`, `well`… also decode to words. Without this, 18 of 109 very common words went to the model when typed correctly. |
| 4c | L is `weak` (strong SF exists, no evidence) | L | `dictionary lists it in capitals, kept as typed` | `ok` → `pl` won at 0.55 with the model. |
| 5 | L and strong SF, no evidence | **tie** [L, ...strong] | `tie → context model` | `fir` vs `due`/`got`: an uncommon word, so the script has no basis to choose. |
| 6 | no L, exactly one strong SF | that SF | `exact shift match` | An exact dictionary match beats any fuzzy match (§15, D1). |
| 7 | no L, two strong SF | SF matching `n`, else **tie** | | `idr` → `use`/`oft`. |
| 8 | no L, `n` matches a weak SF | that SF | `neighbour shifted <dir>` | One-letter words need a shifted neighbour (`s` → `a` in `o s, s vsy`). |
| 9 | SH exists, `n` matches | that SH | `neighbour shifted <dir>` | |
| 10 | SH exists, A within 1 edit | A | `autocorrect, 1 edit beats a one-hand shift` | One-hand readings branch a lot, so they are weaker evidence than a 1-edit typo fix. |
| 11 | exactly one SH | that SH | `exact one-hand shift match` | |
| 12 | several SH | **tie** among SH | | |
| 13 | A exists | A | `autocorrect, <n> edits` | |
| 14 | nothing | unchanged | `no suggestion` or `number or symbol, left as typed` | |

Before the model answers, a tie shows its first option (the literal word if there is one) with
the reason `best guess, waiting for context`.

---

## 8. Worked traces

These are real outputs.

**Both hands moved right** (`jr;;p ,u ms,r od Kpr` → `hello my name is Joe`):

```
jr;;p
  autocorrect: no suggestion
  shift right → "hello" ✓
  shift left  → "kt''[" ✗
  chosen → hello (exact shift match)
ms,r
  autocorrect → msgr (1 edit)
  shift right → "name" ✓
  shift left  → ",d.t" ✗
  chosen → name (exact shift match)
od
  literal "od" ✓ dictionary
  shift right → "is" ✓
  shift left  → "pf" ✓
  chosen → is (neighbour shifted right)
Kpr
  autocorrect → apr (1 edit)
  shift right → "joe" ✓
  shift left  → "l[t" ✗
  chosen → Joe (exact shift match)
```

Note `ms,r`: autocorrect offers a 1-edit fix (`msgr`), and the exact shift still wins (rule 6).
`od` is a real word and goes to `is` only because a neighbour was shifted right (rule 2). `Kpr`
keeps its capital: the Shift was held on the first key.

**Drift in and back** (`the ⇥yuxj veiqb fox` → `the quick brown fox`): Tab decodes to `q` when
the hands moved left.

```
⇥yuxj
  shift right → (runs off the keyboard) ✗
  shift left  → "quick" ✓
  chosen → quick (exact shift match)
```

**One hand** (`ehrtr str you` → `where are you`, left hand moved right):

```
ehrtr
  autocorrect → hertz (2 edits)
  shift right → "wgere" ✗
  shift left  → "rjtyt" ✗
  one hand (left hand moved right) → "where" ✓
  chosen → where (exact one-hand shift match)
```

`you` is typed entirely with the right hand, so it is unchanged. That is the point of the
one-hand mode.

**Caps Lock slip** (`I saw an ⇪BR TODAY` → `I saw an ant today`):

```
⇪BR
  literal "br" ✓ dictionary
  shift right → (runs off the keyboard) ✗
  shift left  → "ant" ✓
  chosen → ant (Caps Lock was a shifted "a")
TODAY → no error
```

`TODAY` was typed with Caps Lock on by accident. The slip is undone across words, so it comes out
as `today` (§9).

**Shifted punctuation** (`jr;;p. ept;f/` → `hello, world.`):

```
jr;;p.
  shift right → "hello," ✓
  kept "…," as punctuation
  chosen → hello (exact shift match)
```

**Right-shifted contraction** (`O↵, jrtr` → `I'm here`): Enter inside the word is joined
because the joined word has a right-shift reading (`i'm`).

**Ties, scored by DistilBERT:**

```
i will idr it        → use 0.95 · oft 0.05   → "i will use it"
the puppy is so viyr → cute 1.00 · bout 0.00 → "the puppy is so cute" (pending: no right context)
i fir it             → got 1.00 · fir 0.00 · due 0.00 → "i got it"
```

Before rule 4b, `in 2024 we` sent both `in` (vs `om`) and `we` (vs `er`) to the model. The
model kept both (`in 1.00`, `we 0.92`), but it meant a 70 MB download for an ordinary sentence.
Now they are `common word, kept as typed` and the model is never asked.

`viyr` also has a one-hand reading (`cite`), but the tie only includes the two strong full shifts
(rule 7), so `cite` is listed in the steps and never scored.

---

## 9. Case and Caps Lock in depth

**Where case comes from.** The intended case of each letter is `intendedUpper(press, parity)`:
uppercase when Shift and the effective Caps Lock disagree. Case is applied in `finalize`, *after*
the reading is chosen. When the chosen text has the same length as the presses it covers, case
is copied letter by letter (`iPhone` typed shifted keeps its inner capital). Otherwise (autocorrect, which
can change length) the whole-word pattern of `applyCase` is used.

**The Caps Lock slip.** With hands moved left, `a` is typed as Caps Lock. The keyboard toggles
Caps Lock, so every later letter has the wrong case, and the user does not notice. The code
handles this in three places:

1. `candidates.js`: a Caps Lock press decoded to `KeyA` reads as "a". Within the word, parity
   flips so the remaining letters are read with the toggle undone. The `inverted` form lets a
   *later* word (typed entirely with the slip active) still match the dictionary.
2. `decide.js` rule 1: a strong reading with `capsA` wins even over a real literal.
3. `finalize`: walks every press of every word in order. On a chosen Caps Lock-as-"a" press it
   flips the global parity, **but only if Caps Lock really toggled**. It checks whether the
   `caps` state of the press before differs from the press after. macOS can ignore a very quick
   tap, and without this check a non-toggling tap would wrongly flip the case of all later text.

**Deliberate Caps Lock.** A user who turns Caps Lock on to type `HELLO WORLD` gets exactly that.
The Caps Lock press is a separate "word" (or part of one) with no "a" reading that is a word, so
it stays a modifier, and the following letters are uppercase literals.

**Single-letter `I`.** In a right-shifted sentence, `I` is typed as `O`. A one-key reading is
weak (rule 8), so it is corrected only through neighbour evidence, which is the usual case in a
shifted sentence.

---

## 10. Punctuation in depth

The conflict: `; , . / ' [` are both real punctuation *and* what letters become when shifted.
The rules that resolve it:

1. **Words split only on Space/Enter.** Punctuation stays in the word so decodes see it.
2. **Whole word first.** Candidates for the whole word, including punctuation, are generated
   first. Only if that gives no exact reading is the core without leading/trailing punctuation
   tried (`usedTrailing`).
3. **Decoded punctuation is peeled.** If a shift decode ends in punctuation (`hello,`), the
   punctuation is peeled and kept as a suffix.
4. **Only shifted `/ 1 0` count as typed sentence punctuation** (`? ! )`). Unshifted they are a
   shifted `.` or digits.
5. **Leading `' " (`** are kept as a prefix. Case comes from the letters, not the quote.
6. **Contractions**: `'` inside a word is part of `WORD_SHAPE`. A right-shifted `'` is Enter,
   handled by `joinEnter`.

7. **Shifted `?` and `!`**: right-shifted `?` arrives as Shift held + right Shift (§6.2).
   Shifted `!` lands on the number row as `@` or `~` (§6.1). Both decode back and are peeled.
8. **Semicolons from letters**: a decoded `;`/`:` typed on a letter key is not peeled (§6.7).

---

## 11. The context model in depth

**Why a masked language model.** A tie is "which of these words fits this sentence?". A masked
LM answers that directly. It sees the left *and* right context and gives a probability for
each word at the masked position. A left-to-right model would ignore the words after the tie.

**Why DistilBERT** (`Xenova/distilbert-base-uncased`): small, uncased (case is handled by the
script anyway), available in ONNX for Transformers.js, and good enough for these ties.
**Quantised to q8** (about 70 MB instead of about 260 MB). It still picks `use`, `cute` and
`got` by wide margins.

**Lazy loading.** Nothing is downloaded until the first tie. `ready()` stores one loading
promise, so concurrent ties share one download. On failure the promise is cleared (so the next
tie retries), and the status is `'error'`.

**Scoring a candidate** (`logScore`):

1. Tokenise the candidate (`add_special_tokens: false`). It may be several word pieces.
2. Build `left [MASK] … [MASK] right` with one `[MASK]` per piece.
3. Run the model and find the mask positions.
4. For each piece, take the log-softmax of its id at its mask position. Average over pieces.

The mean (not the sum) normalises for length, so a 2-piece word is not penalised against a
1-piece word. The candidates' mean log-probabilities are then softmaxed against each other,
rounded to 2 decimals, and sorted. Those are the numbers in the `scores:` line. They are
relative to the candidates only, not absolute probabilities.

**Context.** Up to 8 chosen words on each side, lowercased. The context uses the *current
choices* of neighbouring words, including another tie's best guess. Ties are scored in order,
so a later tie sees an earlier tie's scored answer.

**Caching.** Results are cached by `left|candidates|right`. A failed promise is removed from the
cache so it can be retried.

**Failure.** If loading or scoring throws, the pipeline shows "context model unavailable — ties
show the best guess" and keeps the best guesses. The page never hangs on "loading…".

---

## 12. Revisions and pending words

The pipeline re-runs on every key, so an earlier word's decision can change when later words
arrive. That is intended ("yes, revise").

- **Pending**: a tie that is waiting for the model, or that was scored without any right
  context (`context so far, waiting for the next word`). Shown in a different colour.
- **Carry-over**: if a word's typed text and tie options are unchanged since the last run, its
  previous answer (and score line) is reused, so the word does not flicker back to the best
  guess. Cost: when the *context* changed, the old answer is shown as settled until the new
  score arrives (M9).
- **Revisions**: when a word that was *not* pending changes its chosen text, a line
  `revised: from → to (reason)` is added. Revisions whose `to` no longer matches the current
  choice are dropped, so the log never shows stale history.

---

## 13. Testing

Vitest with jsdom. 15 files, 99 tests, plus 3 live-model tests skipped by default.

| File | Covers |
|---|---|
| `keyboard.test.js` | decode/encode, edge keys, off-grid, `codeToChar`, `handOf` |
| `capture.test.js` | recorded codes, Backspace, lone Shift, Shift as modifier, Tab, Caps Lock keydown/keyup, shortcuts, arrows, paste, `setLog` |
| `words.test.js` | splitting, trailing/leading punctuation, shifted `/`, Enter newline vs join, `typedText` |
| `case.test.js` | `applyCase`, Caps Lock artifact parity |
| `dictionary.test.js` | words, suggestions |
| `distance.test.js` | OSA distance |
| `encode.test.js` | `typeText`, `encodeText`, Caps Lock toggling, `encodeHand`, `mixed` |
| `candidates.test.js` | `ms,r`, `jr;;p`, literal, shifted capital, Caps Lock `ant`, trailing comma, autocorrect distance, one-hand rules, branch cap, attempts, weak one-letter readings |
| `decide.test.js` | every rule in §7, Caps Lock across words, revisions, carry-over, `applyScores` |
| `context.test.js` | normalised sorted scores, one load for concurrent calls (fake model) |
| `context.live.test.js` | the real model picks `use`, `cute`, `got` (`LIVE_MODEL=1`, Node environment) |
| `pipeline.test.js` | sync then async updates, context passed, stale results dropped, tentative word, contraction join, normal newline |
| `examples.test.js` | every example produces its `expected` text; tie examples really tie; Caps Lock notice |
| `review-fixes.test.js` | regression tests for the final review (C1, I1–I9, Caps Lock non-toggle) |
| `guide-bugs.test.js` | regression tests for the bugs found while writing this guide (G1–G6, §16) |

**Helpers.** `helpers/dict.js` loads the real dictionary from `public/dict` (so tests need
`npm install` first). `helpers/fake-model.js` is a tiny masked LM with whitespace tokens that
favours one word, so the scoring maths is tested without downloads. `helpers/scorers.js` has
`fakeScorer` (fixed weights) and `slowScorer` (delayed, for race tests).

**Why the live test uses the Node environment.** onnxruntime rejects jsdom's `Float32Array`
(a different realm), so that file declares `// @vitest-environment node`.

**What is not covered by automated tests:** real browser key events (verified by hand and with
dispatched `KeyboardEvent`s in Chromium), Safari, real-model behaviour beyond the three tie
examples, the Pages deployment itself.

---

## 14. The collision report

`npm run collisions` checks all 38,406 lowercase stems of the dictionary:

- **Collisions**: a word that, typed shifted, is itself a word. 104 right (0.271%), 103 left
  (0.268%).
- **Ties**: typed strings that decode to a word in both directions: 57.

Caveats for anyone reusing the numbers:

- The script uses `isWord` (the loose check), while the app uses `isWordStrict` for decodes. The
  report slightly overstates what the app sees.
- It counts dictionary *stems*, not word frequency. Common short words collide far more often
  than rare long ones (see §16, "Ties are common in normal typing").
- The "Chosen examples" section at the top of `docs/collisions.md` was written by hand. The
  script does not write it, so regenerating the report deletes it.

---

## 15. Decision log

Every significant choice, why it was made and what it costs.

| # | Decision | Why | Cost if wrong |
|---|---|---|---|
| D1 | **An exact shift decode beats autocorrect at any distance.** (Deviation from the original spec, which sent shift vs 1-edit autocorrect to the model.) | Hunspell finds a 1-edit suggestion for almost every short string (`ms,r` → `msgr`, `Kpr` → `apr`), so nearly every shifted word would have gone to the model, against the thesis. | A real typo whose shift decode is a word is "corrected" to the shift reading. |
| D2 | Physical `event.code`, not characters | Shifts land on Tab, Caps Lock, Shift and Enter. | Layout-specific: QWERTY only. |
| D3 | Split words only on Space/Enter | Punctuation is what shifted letters become. | Real punctuation needs the peel/retry logic in §10. |
| D4 | Enter is a newline unless the joined word is a right-shifted reading, and both halves are not multi-letter words | `I'm` shifted right contains Enter. | A rare contraction may split; a rare line break may join. |
| D5 | Neighbour evidence counts only for the same direction, iterated up to 4 rounds | A neighbour shifted *left* says nothing about a word whose only reading is a *right* shift; counting it pulled correctly typed words into wrong shifts during development. | Evidence can only travel 4 words. None seen in practice. |
| D6 | One-key shift readings are weak (need a shifted neighbour) | Every single letter is a dictionary word. | A lone shifted one-letter word is not corrected. |
| D7 | Decodes use `isWordStrict`; only typed words may match all-caps entries | The loose check made `an` → `sm`, `is` → `od`. | A right-shifted `ok` (typed `pl`) is not corrected. |
| D8 | One-hand readings need at least 2 changed keys and lose to a 1-edit autocorrect | They branch a lot and are noisy. | Some one-hand slips get the autocorrect answer. |
| D9 | Digits and symbol keys freeze a word | `2024` → `202nd`. | A shifted word that touches those keys is not corrected. |
| D10 | Encoder: Shift only for intended capitals; Caps Lock toggles state | That is what a real keyboard records when you do not notice a slip. | — |
| D11 | Case applied last, globally | A Caps Lock slip affects all later words. | — |
| D12 | Undo a Caps Lock slip only if Caps Lock actually toggled | macOS ignores quick taps. | — |
| D13 | Masked LM, DistilBERT q8, in the browser, lazy | Free, private, no API key; the thesis says the model is small and rarely needed. | First tie downloads about 70 MB. |
| D14 | Mean log-prob over word pieces | Length fairness between candidates. | — |
| D15 | 8 words of context each side | Enough for these ties; keeps scoring fast. | Long-range context is ignored. |
| D16 | Carry over an unchanged tie's answer | Stops flicker on every key press. | Briefly shows an old answer as settled (M9). |
| D17 | Tie examples: `i will idr it`, `the puppy is so viyr`, `i fir it` | The model picks the intended word by a wide margin. | — |
| D18 | Build target ES2022 | Top-level await. | No pre-2021 browsers. |
| D19 | Skip onnxruntime-node CUDA in CI | 404 on the CUDA download. | None for the site. |
| D20 | Literal reading skips Caps Lock presses | Caps Lock is a modifier when the word is read literally. | — |
| D21 | Common words and capitals-only words are kept as typed unless a neighbour shifted | 18 of 109 very common words tied with a shift reading; `ok` became `pl`. | If you mean `om` and type `in` with your hands moved left, it is only corrected when a neighbouring word was also shifted. |
| D22 | A `;`/`:` decoded from a letter is not peeled | `well` → `er;;`. | Left-shifted semicolons are not decoded. |
| D23 | Number row on the grid; only unshifted number-row keys freeze a word | Shifted `!` must decode. | Digits typed with shifted hands stay as the wrong digits. |
| D24 | Rank all autocorrect suggestions, prefer same letters on equal distance | `teh` → `ten`. | A transposition is preferred over an equally close substitution. |

---

## 16. Known bugs and limitations

### Found while writing this guide (all fixed, tests in `guide-bugs.test.js`)

| # | Bug | Fix |
|---|---|---|
| G1 | A correctly typed `ok` became `pl` (`ok fine` → `pl 0.55 · ok 0.45`). The `weak` flag meant for this was computed but never read. | Rule 4c: a weak literal is kept unless a neighbour shifted. |
| G2 | 18 of 109 very common words (`of in for on he by we or up go no him use two our well us ok`) tied with a shift reading, so the model loaded in nearly every session. | Rule 4b and `common-words.js`. Now 0 of those 109 reach the model. |
| G3 | `well` decoded left as `er` + `;;` and tied with itself. | A `;`/`:` decoded from a letter key is not peeled. |
| G4 | A live right-shifted `?` (Shift held + right Shift) was recorded as a bare Shift, decoded to `/`, and broke the word (`yjsy⇧` → `yjsy`). The example encoder hid it. | Capture records a Shift pressed while the other is held as a shifted key. |
| G5 | Shifted `!` was not modelled: a right-shifted `!` is `@`, a digit key, which froze the word. | Number row added to the grid; only unshifted number-row keys freeze a word. |
| G6 | `teh` → `ten`, because `the` was Hunspell's 9th suggestion and only 5 were considered. | Rank all suggestions; same letters first on equal distance. |

Remaining cost of these fixes: a lone shifted word whose *typed* form is a common word is kept
(it needs a shifted neighbour); a left-shifted semicolon is not decoded; digits typed with
shifted hands stay as typed.

### Deferred minors (from the final review)

- **M1**: words with trailing punctuation are highlighted as corrected.
- **M2**: repeated spaces collapse in the Corrected panel.
- **M3**: Alt/Cmd+Backspace and Numpad keys briefly edit the field directly.
- **M4**: keyboard users cannot Tab or Escape out of the text field.
- **M5**: the candidate cache key must be updated if words gain new fields.
- **M6**: the 256-branch cap drops later one-hand readings on very long words.
- **M7**: a stray Shift tap shows as `⇧` in the text field.
- **M8**: no error message if the dictionary fails to load (the page stays on "loading dictionary…").
- **M9**: a carried-over tie briefly shows as settled after its context changed.

### Limits by design

QWERTY only. One-key horizontal shifts only. No vertical shifts, no two-key shifts. Digits are
never corrected (only shifted symbols on the number row are). Live typing needs a physical keyboard. Caps Lock is best-effort live, because
browsers report it inconsistently. Safari has not been tested. The candidate cache is never
cleared during a session.

---

## 17. Extending the project

- **Another layout** (AZERTY, Dvorak): replace `ROWS`, `CHARS` and the hand sets in
  `keyboard.js`, and use a dictionary for the layout's language. Everything above `keyboard.js`
  works on codes and is layout-agnostic, except the punctuation lists in `words.js` and
  `candidates.js`.
- **Vertical shifts**: add `up`/`down` to `STEP` as row moves. Rows are offset, so define the
  column mapping explicitly. Add the directions to `DIRS` in `candidates.js` and to the step log.
- **Correcting shifted digits**: the number row is already on the grid; remove the unshifted
  number-row condition from `isFixed`. Expect many ties: every digit decodes to another digit.
- **Common words**: `common-words.js` is a plain list. A frequency-ranked list (or a larger
  one) changes how often the model is asked; check `npm test` and the tie examples after.
- **Another tie breaker**: anything with `score(left, candidates, right) → [{ text, score }]`
  sorted best first can replace `createScorer`. For example, a hosted API, or word frequencies
  for the common-word ties in §16.
- **New example**: add an entry to `EXAMPLES` with `expected` (and `tieWinner` for ties).
  `examples.test.js` checks it automatically.

---

## 18. Glossary

- **dir**: the way the hands moved. `right` means every key typed is one to the right of the
  intended key.
- **decode**: intended key from typed key. **encode**: the reverse.
- **literal**: the word as typed.
- **full shift**: both hands moved. **one-hand shift**: only one hand moved.
- **strong / weak**: a weak reading (one key, or a literal that only matched in capitals) is not
  enough on its own.
- **exact match**: a reading that is a dictionary word, as opposed to an autocorrect suggestion.
- **tie**: two or more exact readings the rules cannot choose between, sent to the model.
- **neighbour evidence**: the shift direction of an adjacent word.
- **pending**: waiting for the model, or scored without right context.
- **parity**: whether the effective Caps Lock is flipped by an earlier slip.
- **core**: the presses a reading covers, without leading/trailing punctuation.
- **capsA**: a Caps Lock press read as a shifted "a".
