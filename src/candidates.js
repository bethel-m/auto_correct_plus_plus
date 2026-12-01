// Every reading of one word: as typed, normal autocorrect, both hands moved,
// and one hand moved. All readings are checked against the same dictionary.
import { decodeKey, codeToChar, handOf } from './keyboard.js';
import { distance } from './distance.js';
import { applyCase, intendedUpper } from './case.js';
import { pressChar } from './words.js';

const MAX_BRANCHES = 256;
const DIRS = ['right', 'left'];
const cache = new Map();

export function clearCandidateCache() {
  cache.clear();
}

const signature = presses => presses.map(p => `${p.code}${p.shift ? '^' : ''}${p.caps ? '*' : ''}`).join(' ');

// Text for a set of intended codes, or null if one of them is not a character.
// A Caps Lock press that decodes to "a" was not a real toggle, so case flips back
// for the rest of the word.
function readCodes(presses, codes) {
  let parity = 0;
  const chars = [];
  const uppers = [];
  for (let i = 0; i < codes.length; i++) {
    if (presses[i].code === 'CapsLock' && codes[i] === 'KeyA') {
      chars.push('a');
      uppers.push(false);
      parity ^= 1;
      continue;
    }
    const upper = intendedUpper(presses[i], parity);
    const ch = codeToChar(codes[i], codes[i].startsWith('Key') ? upper : presses[i].shift);
    if (ch === null) return null;
    chars.push(ch.toLowerCase());
    uppers.push(upper);
  }
  return { text: chars.join(''), cased: applyCase(chars.join(''), uppers) };
}

function isReal(dict, read) {
  return read !== null && (dict.isWord(read.cased) || dict.isWord(read.text));
}

const changedCount = (presses, codes) => codes.filter((c, i) => c !== presses[i].code).length;

function oneHandCodes(presses, hand, dir) {
  let branches = [[]];
  for (const p of presses) {
    const options = [];
    const moved = decodeKey(p.code, dir);
    if (moved && handOf(moved) === hand) options.push(moved);
    if (handOf(p.code) !== hand) options.push(p.code);
    if (!options.length) return [];
    const next = [];
    for (const b of branches) {
      for (const o of options) {
        if (next.length < MAX_BRANCHES) next.push([...b, o]);
      }
    }
    branches = next;
  }
  return branches;
}

function generate(presses, dict) {
  const typedChars = presses.map(pressChar);
  const typed = typedChars.every(c => c !== null) ? typedChars.join('') : null;
  const literal = typed !== null && dict.isWord(typed)
    ? { text: typed.toLowerCase(), kind: 'literal', changed: 0 }
    : null;

  const shiftFull = [];
  const attempts = [];
  for (const dir of DIRS) {
    const codes = presses.map(p => decodeKey(p.code, dir));
    const read = codes.includes(null) ? null : readCodes(presses, codes);
    const real = isReal(dict, read);
    attempts.push({ dir, text: read?.text ?? null, real });
    // One-letter words are everywhere in the dictionary, so a real one-letter
    // word says nothing about a shift.
    if (!real || read.text === literal?.text || (literal && presses.length === 1)) continue;
    shiftFull.push({ text: read.text, kind: 'shift-full', dir, codes, changed: changedCount(presses, codes) });
  }

  const shiftHand = [];
  const seen = new Set([literal?.text, ...shiftFull.map(c => c.text)]);
  for (const hand of ['left', 'right']) {
    for (const dir of DIRS) {
      for (const codes of oneHandCodes(presses, hand, dir)) {
        const changed = changedCount(presses, codes);
        if (changed < 2) continue;
        const read = readCodes(presses, codes);
        if (!isReal(dict, read) || seen.has(read.text)) continue;
        seen.add(read.text);
        shiftHand.push({ text: read.text, kind: 'shift-hand', hand, dir, codes, changed });
      }
    }
  }

  const autocorrect = literal || typed === null ? [] : dict.suggest(typed).slice(0, 5)
    .map(text => ({ text: text.toLowerCase(), kind: 'autocorrect', distance: distance(typed, text), changed: 0 }))
    .sort((a, b) => a.distance - b.distance);

  return { typed, literal, autocorrect, shiftFull, shiftHand, attempts };
}

export function candidatesFor(word, dict) {
  const key = signature(word.presses);
  if (cache.has(key)) return cache.get(key);
  let result = { ...generate(word.presses, dict), usedTrailing: false };
  const exact = result.literal || result.shiftFull.length || result.shiftHand.length;
  if (!exact && word.trailing.length && word.trailing.length < word.presses.length) {
    const core = word.presses.slice(0, word.presses.length - word.trailing.length);
    result = { ...generate(core, dict), usedTrailing: true };
  }
  cache.set(key, result);
  return result;
}
