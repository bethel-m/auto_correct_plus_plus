// Re-runs the whole decision process on every change to the key log. Script
// results are shown at once; tie scores follow when the model answers. A newer
// run always wins over an older one that answers late.
import { splitWords, typedText, pressChar } from './words.js';
import { candidatesFor } from './candidates.js';
import { decideAll, applyScores } from './decide.js';

export function createPipeline({ dict, scorer, onUpdate }) {
  let generation = 0;
  let last = [];
  let modelStatus = 'idle';
  let lastResult = null;

  // Enter inside a word is a shifted apostrophe only when the left part is not
  // a word by itself and the joined, right-shifted reading is one ("it's").
  const joinEnter = (left, right) => {
    const chars = left.map(pressChar);
    if (chars.every(c => c !== null) && dict.isWord(chars.join(''))) return false;
    const joined = [...left, { code: 'Enter', shift: false, caps: false }, ...right];
    return candidatesFor({ presses: joined, trailing: [] }, dict).shiftFull.some(c => c.dir === 'right');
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
      const left = decisions.slice(0, d.index).map(x => x.chosen).join(' ');
      const right = decisions.slice(d.index + 1).map(x => x.chosen).join(' ');
      const scores = await scorer.score(left.toLowerCase(), d.tie, right.toLowerCase());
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
