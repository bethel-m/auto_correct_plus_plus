# auto correct ++

Autocorrect that notices when your hands have slid one key to the left or right on a QWERTY
keyboard — and fixes it with a plain script, not a trained model.

Type `jr;;p ,u ms,r od Kpr` with your hands one key to the right and you get
`hello my name is Joe`. Every decision is shown in a step log next to the text.

## The point

People assume a feature like this needs machine learning. It doesn't: a keyboard is a fixed
grid, so a shift is a fixed mapping you can reverse with a lookup table. The only model here is a
small one that breaks ties the script can't settle — and it is downloaded only the first time a
tie appears.

## How it works

1. **Physical keys, not characters.** The page records `event.code` (`KeyJ`, `Semicolon`,
   `CapsLock`, `Tab`…), so a shift onto Caps Lock or Tab is still visible. `⇪ b r` with hands
   moved left is `ant`.
2. **Words split on Space only.** `; , . / [ '` stay inside words, because they are what letters
   become when shifted.
3. **Candidates for each word:** the word as typed, normal autocorrect (Hunspell via `nspell`),
   both hands moved left or right, and one hand moved.
4. **Rules decide:**
   - an exact dictionary match from a shift beats any fuzzy autocorrect match;
   - neighbouring shifted words are evidence (the same direction only);
   - one-hand readings are weaker and never override a real word alone;
   - common words typed correctly (`in`, `we`, `of`…) are kept unless a neighbour was shifted,
     even though many of them also decode to a word (`in` → `om`).
5. **Only true ties go to the model** — e.g. `idr` is `use` (hands moved right) or `oft`
   (hands moved left). DistilBERT, running in your browser with Transformers.js, scores each
   candidate in the sentence.

Earlier words can be revised when later words arrive, and the step log says why.

## How rare are ties?

From `npm run collisions` on the Hunspell English dictionary (38,406 stems): only about
**0.27%** of words turn into another word when shifted, and **57** typed strings decode to a
word in both directions. Free typing almost never needs the model, so the page has example
buttons that show ties on purpose. Full report: [`docs/collisions.md`](docs/collisions.md).

## Run it

```bash
npm install
npm run dev
npm test
```

`LIVE_MODEL=1 npx vitest run tests/context.live.test.js` checks the real model (downloads it
once, about 70 MB).

## Deploy

Push to `main` on GitHub, then in the repository settings set **Pages → Source** to
**GitHub Actions**. The workflow in `.github/workflows/pages.yml` tests, builds and deploys.

## Limits

QWERTY only, one-key horizontal shifts only, physical keyboards for live typing (phones get the
example buttons). Caps Lock handling is best-effort when typing live; macOS can ignore a quick
tap on it.

Design and plan: [`docs/superpowers/`](docs/superpowers/). How the code works, every rule and every known edge case: [`docs/codebase-guide.md`](docs/codebase-guide.md).
