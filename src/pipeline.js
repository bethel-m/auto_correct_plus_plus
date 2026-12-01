// Re-runs the whole decision process on every change to the key log. Script
// results are shown at once; tie scores follow when the model answers. A newer
// run always wins over an older one that answers late.
import { splitWords, typedText, pressChar } from './words.js';
import { candidatesFor } from './candidates.js';
import { decideAll, applyScores } from './decide.js';

const CONTEXT_WORDS = 8; // words on each side a tie is scored with

export function createPipeline({ dict, scorer, onUpdate }) {
  let generation = 0;
  let last = [];
  let modelStatus = 'idle';
  let lastResult = null;

  // Enter inside a word is a shifted apostrophe when the joined, right-shifted
  // reading is a word ("it's", "I'm") and the two halves are not both ordinary words.
  const isTypedWord = presses => {
    const chars = presses.map(pressChar);
    return presses.length > 1 && chars.every(c => c !== null) && dict.isWord(chars.join(''));
  };
  const joinEnter = (left, right) => {
    if (isTypedWord(left) && isTypedWord(right)) return false;
    const joined = [...left, { code: 'Enter', shift: false, caps: false }, ...right];
    return candidatesFor({ presses: joined, leading: [], trailing: [] }, dict).shiftFull.some(c => c.dir === 'right');
  };

  const emit = result => {
    lastResult = result;
    onUpdate({ ...result, modelStatus });
  };

  async function run(log) {
    const gen = ++generation;
    const all = splitWords(log, { joinEnter });
    const words = all.filter(w => w.separatorAfter !== null);
    const open = all.find(w => w.separatorAfter === null);
    const base = { typed: typedText(log), words, tentative: open ? typedText(open.presses) : null };

    let decisions = decideAll(words, words.map(w => candidatesFor(w, dict)), last);
    last = decisions;
    emit({ ...base, decisions });

    for (const d of decisions.filter(x => x.tie)) {
      const left = decisions.slice(Math.max(0, d.index - CONTEXT_WORDS), d.index).map(x => x.chosen).join(' ');
      const right = decisions.slice(d.index + 1, d.index + 1 + CONTEXT_WORDS).map(x => x.chosen).join(' ');
      let scores;
      try {
        scores = await scorer.score(left.toLowerCase(), d.tie, right.toLowerCase());
      } catch {
        if (gen !== generation) return;
        modelStatus = 'error';
        emit({ ...base, decisions });
        return;
      }
      if (gen !== generation) return;
      decisions = applyScores(decisions, d.index, scores, right.length > 0);
      last = decisions;
      emit({ ...base, decisions });
    }
  }

  function setModelStatus(status) {
    modelStatus = status;
    if (lastResult) emit(lastResult);
  }

  return { run, setModelStatus };
}
