// One dictionary for everything: literal checks, shift decodes and autocorrect
// suggestions all agree on what counts as a word.
import nspell from 'nspell';

export function createDictionary(aff, dic) {
  const spell = nspell({ aff, dic });
  return {
    isWord: w => spell.correct(w) || spell.correct(w.toLowerCase()),
    suggest: w => spell.suggest(w),
  };
}

export async function loadDictionary() {
  const base = import.meta.env.BASE_URL;
  const [aff, dic] = await Promise.all(
    ['en.aff', 'en.dic'].map(f => fetch(`${base}dict/${f}`).then(r => r.text())),
  );
  return createDictionary(aff, dic);
}
