# Shift Correction — Design

Date: 2026-11-30
Status: complete, awaiting approval

## 1. Intent

A portfolio piece that argues **not every "smart" feature needs a trained model**.

Visitors already know normal autocorrect. The surprise is *shift correction*: the visitor
moves their hands one key over on a QWERTY keyboard, types normally, and watches the
text fix itself. People expect this to need machine learning. Here it is a plain,
readable script, because the keyboard is a fixed grid and a shift is a fixed mapping
that can be reversed. A language model appears only as a last-resort tie-breaker for
context.

Example: typing `jr;;p` with hands shifted one key right decodes to `hello`.

## 2. Goals

- Correct words typed with hands shifted one key **left or right**, on a QWERTY layout,
  with a deterministic script.
- Handle the user drifting into a shift and back to normal position, word by word.
- Handle **one-hand shifts** (only the left or only the right hand drifted), as long as
  it stays cheap to build.
- Handle shifts onto **non-character keys** (Caps Lock, Tab, Shift, Enter) by tracking
  physical keys, not characters. Example: `ant` with hands shifted left is
  `⇪ b r` (Caps Lock, b, r).
- Provide normal autocorrect as a baseline, using an existing library.
- Make the logic **visible**: every decision is shown in a step log.
- Use a language model **only** to break ties that the script cannot settle.
- Run fully in the browser; host on GitHub Pages; open source.

## 3. Non-goals

- A document editor. This is two big text fields plus a step log.
- Keyboard layouts other than QWERTY.
- Vertical shifts (hands moved up or down a row) and shifts of more than one key.
- Mobile typing. Phone keyboards do not report physical keys; phones get example
  buttons instead.
- Training any model.
- Paste, cursor jumps, and editing in the middle of the text (see §6.1).

## 4. Anti-goals

The project fails, even if it "works", if:

- The shift correction secretly depends on a model. The script must do the shift
  detection; the model only breaks ties.
- The model decides every conflict between shift and normal autocorrect.
- A visitor tries the demo and it fails on the first attempt.
- The logic is hidden. The step log is the point.

## 5. What the visitor sees

One page, three panels, stacked:

1. **Your text** — the visitor types here.
2. **Corrected text** — updates live as words are finished.
3. **Steps** — one block per word, showing what was checked and what won.

Example step log for `hello my ms,r is Joe`:

```
hello   → no error
my      → no error
ms,r    → autocorrect: none within 1 edit
          shift right → "name" ✓ dictionary
          shift left  → ",d.t" ✗
          chosen → name (exact shift match)
is      → no error
Joe     → no error
```

Example with a non-character key:

```
⇪ b r   → shift left → "ant" ✓   (Caps Lock was a shifted "a"; case restored)
```

Example tie:

```
fir     → literal "fir" ✓ dictionary
          shift right → "due" ✓   shift left → "got" ✓
          tie → context model (loading…)
          scores: got 0.71 · due 0.22 · fir 0.07
          chosen → got
```

Plus:

- **Example buttons** that fill the input with prepared text: a full shift, a shift in
  and back out, a one-hand shift, a Caps Lock case, and ties. They exist both to show
  ties (which are rare in normal typing) and to serve phone visitors.
- A short "how it works" explanation. *(Builder's call on wording and placement.)*

## 6. How it works

### 6.1 Capture: the key log is the source of truth

- Listen to `keydown` and record `event.code` (physical key, e.g. `KeyA`, `CapsLock`,
  `Tab`, `ShiftLeft`, `Enter`), not `event.key`.
- The input field **displays** the key log; it is not the source of truth. The app
  handles Backspace itself. Paste and cursor movement are disabled. *(Claude's call,
  agreed in principle: keeps the key log and the field in sync.)*
- Prevent the default action for keys that a shift can produce but that would break
  the page: `Tab` (moves focus), `Enter` (newline). *(Claude's call: Enter could be
  either a real newline or a shifted `'`; treat a lone Enter between words as a real
  line break, and Enter inside a word as a shifted key. Builder may refine.)*
- A lone Shift press with no character (a shifted `z` or `/`) is recorded as a key
  press, not just a modifier.
- **Caps Lock:** read its real state with `event.getModifierState('CapsLock')` on each
  key, because Caps Lock key events are unreliable on macOS (especially Chrome). When a
  Caps Lock press is decoded as a shifted `a`, undo its case effect on the following
  letters. The real Caps Lock light stays on; show a small notice telling the visitor.
- **Caps Lock is best-effort when typing live (user's decision).** macOS can ignore a
  quick tap and Chrome may send no event, so a shifted `a` can vanish from the key log.
  Live typing tries, but it is only *required* to work through the Caps Lock example
  button, which feeds a prepared key sequence (`CapsLock, KeyB, KeyR` → `ant`). No
  heuristic for missing keys is needed.

### 6.2 Words

- A word is the run of key presses between Space presses. Punctuation keys stay inside
  the word, because `;` `,` `.` `/` `[` `'` are what letters become when shifted.
- Trailing punctuation that is not needed for a shift decode is treated as real
  punctuation (`hello,` → `hello` + `,`). The decoder tries the word with and without
  trailing punctuation.
- Words are processed once finished (after Space). The word being typed is shown as
  tentative in the corrected field. *(Claude's call.)*
- **Earlier words can be revised (user's decision).** Each time a word is finished,
  decisions are re-run over the whole key log, so neighbour evidence (rule 5) and the
  context model can use the words on *both* sides. A word's correction may change once
  later words arrive. When it does, the corrected field updates and the step log shows
  the revision with its reason (e.g. `fir → got (revised: next word "it")`).
  *(Claude's call on details:)* a tie with no words after it yet is shown with the
  best guess from the words before it, marked pending; the model runs on it again
  when the next word is finished.
- Capital letters produced with the Shift key are kept: `Joe` typed shifted stays
  capitalised.

### 6.3 Candidates

For each finished word:

1. **Dictionary check.** If the literal word is real, it is a candidate ("no error").
2. **Normal autocorrect** (existing library, e.g. nspell with `dictionary-en`, or
   Typo.js). Collect its suggestions and compute edit distance ourselves, because the
   library gives a list without scores.
3. **Full shift decodes.** Decode as if both hands were shifted right, and shifted left.
   Keep each decode that is a dictionary word.
4. **One-hand shift decodes.** Four modes: left hand shifted left/right, right hand
   shifted left/right. Keys in the middle of the keyboard (e.g. `y`, `t`, `b`, `h`)
   could come from either hand, so the decoder branches on them.
   Hand split: standard touch-typing (left: `` `12345 qwert asdfg zxcvb``; right: the
   rest). *(Claude's call.)*

The shift tables, including edge keys, are plain data:

- Hands shifted **right** (decode = key to the left): `[`→`p`, `;`→`l`, `'`→`;`,
  `,`→`m`, `.`→`,`, `/`→`.`, `Enter`→`'`, `ShiftRight`→`/`, etc.
- Hands shifted **left** (decode = key to the right): `CapsLock`→`a`, `Tab`→`q`,
  `ShiftLeft`→`z`, etc.

All decodes and the literal word are checked against **the same dictionary** the
autocorrect library uses.

### 6.4 Choosing a winner (rule first, model last)

Agreed rule: **an exact dictionary match from a shift decode beats a fuzzy autocorrect
match.**

Order *(the ranking within these steps is Claude's call)*:

1. Literal word is real and no shift decode is real → keep it.
2. Exactly one exact shift decode is real, and autocorrect's best is 2+ edits away (or
   absent) → the shift decode wins.
3. Full-keyboard shift decodes beat one-hand decodes. *(Claude's call, from the
   builder check:)* one-hand decodes are weaker evidence, because with four modes and
   branching middle keys they often turn common words into other real words
   (`is` → `us`). So:
   - A one-hand decode **never** beats a real literal word on its own. It only wins
     over a real literal with neighbour evidence (rule 5), and it never sends a
     literal-vs-one-hand case to the context model.
   - A one-hand decode that changes **only one letter** is an ordinary adjacent-key
     typo, not a shift. It is left to autocorrect and logged as autocorrect, so the
     log keeps "shift" for real shifts.
   - A one-hand decode needs at least two changed letters to be labelled a shift.
4. No shift decode is real → autocorrect's best suggestion (or leave the word alone if
   it has none).
5. **Neighbour evidence** *(Claude's call)*: if the previous or next word was decoded as
   shifted, a shift reading of this word gets priority over its literal reading. This
   covers shifted text that happens to form real words (e.g. intending `bore` with hands
   shifted left produces `view`), without locking the app into a "shifted mode".
6. Still tied (left vs right decode both real, a shift decode vs a 1-edit autocorrect
   match, or a literal word vs a shift decode with no neighbour evidence) → **context
   model**.

Every step that fires is written to the step log, with the reason.

### 6.5 Context model (tie-break only)

- **Primary:** a small masked language model (e.g. DistilBERT) running in the browser
  via Transformers.js. Score each tied candidate in the sentence slot
  (`"my [MASK] is Joe"`) and pick the highest.
- **Loaded lazily** on the first tie, with "loading context model…" in the step log, so
  visitors see the model is not needed until the script gets stuck.
- Model files come from the Hugging Face CDN, not the repo.
- Runs single-threaded on GitHub Pages (no cross-origin isolation headers). Fine for
  scoring a few candidates.
- **Fallback (not in v1):** a free hosted API such as Groq. Requires a small server
  function to hold the API key and rate-limit, so it would mean moving to Cloudflare
  Pages, Netlify, or Vercel. Nothing in the design should prevent this.

## 7. Evidence gathered (2026-11-30)

A quick script shifted every word in the macOS dictionary (`/usr/share/dict/words`,
~236k words, mostly obscure) one key left and right:

- Only **~0.1%** of words shift into another dictionary word (~0.03% for words of 4+
  letters), and most of those hits are obscure words. Collisions are rare.
- Only **~110** typed strings decode to real words under *both* left and right shifts.
  Most involve obscure words; a handful are common-word ties suitable for examples:
  - `fir` → `due` (right) / `got` (left), and `fir` is itself a word
  - `fur` → `dye` / `git`
  - `idr` → `use` / `oft`
  - `iyr` → `ute` / `out`
  - `viyr` → `cute` / `bout`
  - `tiy` → `rut` / `you`
  - `id` → `us` / `of`
- Conclusion: the script settles almost every case alone; the model really is a last
  resort. Ties will rarely appear in free typing, so **curated example buttons are
  required** to demonstrate them.

The full measurement should be re-run against the project's real dictionary (the one
the autocorrect library uses) as step one of the build, and the tie examples chosen
from that run.

## 8. Constraints

- QWERTY only.
- Static site on GitHub Pages; open-source GitHub repo (user will create it and link
  it later).
- No API keys in front-end code.
- Desktop browsers with a physical keyboard for live typing (Chrome, Safari, Firefox on
  macOS at least).

## 9. Left to the builder

- Front-end stack (plain JS vs a small framework) and build tooling.
- Exact autocorrect library, after checking it exposes a suggestion list fast enough
  for live typing.
- Exact masked-LM model, within the "small, browser-friendly" constraint.
- Visual design of the page and the step log.
- Test approach. The shift decoder and the decision rules are pure functions and
  should have unit tests with the examples in this document.
