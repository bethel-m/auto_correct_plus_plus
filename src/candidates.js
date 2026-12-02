// Every reading of one word: as typed, normal autocorrect, both hands moved,
// and one hand moved. All readings are checked against the same dictionary.
import { decodeKey, codeToChar, handOf } from './keyboard.js';
import { distance } from './distance.js';
import { applyCase, intendedUpper } from './case.js';
import { pressChar } from './words.js';
import { COMMON_WORDS } from './common-words.js';

const MAX_BRANCHES = 256;
const DIRS = ['right', 'left'];
// Punctuation a shifted sentence can end a word with, once decoded.
const DECODED_PUNCT = new Set([',', '.', ';', ':', '?', '!', "'", '"']);
// Words containing these presses are numbers or symbols: never shift-decoded or
// autocorrected. A number-row key with Shift held is a symbol ("!", "@", "~") that a
// shifted hand can produce, so only unshifted ones count.
const NUMBER_ROW = /^(Digit\d|Minus|Equal|Backquote)$/;
const isFixed = p => p.code.startsWith('Numpad') || p.code === 'Backslash' || (NUMBER_ROW.test(p.code) && !p.shift);
const cache = new Map();

export function clearCandidateCache() {
  cache.clear();
}

const signature = word => [word.presses, word.leading ?? [], word.trailing ?? []]
  .map(ps => ps.map(p => `${p.code}${p.shift ? '^' : ''}${p.caps ? '*' : ''}`).join(' '))
  .join('|');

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
  const text = chars.join('');
  return {
    text,
    chars,
    cased: applyCase(text, uppers),
    perLetter: chars.map((c, i) => (uppers[i] ? c.toUpperCase() : c)).join(''),
    // What the word looks like if Caps Lock was switched on by a slip earlier in the text.
    inverted: presses.some(p => p.caps) ? chars.map((c, i) => (uppers[i] ? c : c.toUpperCase())).join('') : null,
  };
}

// Letters with at most one inner apostrophe ("it's"); nspell would otherwise
// accept "joe." and stop the decoded punctuation from being peeled off.
const WORD_SHAPE = /^[a-z]+('[a-z]+)?$/;

function isReal(dict, read) {
  return read !== null && WORD_SHAPE.test(read.text)
    && [read.cased, read.perLetter, read.inverted, read.text].some(form => form && dict.isWordStrict(form));
}

const decodesCapsLock = (presses, codes) => presses.some((p, i) => p.code === 'CapsLock' && codes[i] === 'KeyA');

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

// A full-shift reading of the presses. If the whole decode is not a word, try it
// with decoded punctuation peeled off the end ("hello," typed as "jr;;p.").
function fullShift(presses, dir, dict) {
  const codes = presses.map(p => decodeKey(p.code, dir));
  const read = codes.includes(null) ? null : readCodes(presses, codes);
  if (!read) return { attempt: { dir, text: null, real: false }, cand: null };
  if (isReal(dict, read)) return { attempt: { dir, text: read.text, real: true }, cand: { read, codes, suffix: '' } };
  let k = read.chars.length;
  // A ";" or ":" decoded from a letter key is an "l" read with hands moved left
  // ("well" → "er;;"); words ending in "l" are far more common than shifted semicolons.
  const letterColon = i => (read.chars[i] === ';' || read.chars[i] === ':') && presses[i].code.startsWith('Key');
  while (k > 0 && DECODED_PUNCT.has(read.chars[k - 1]) && !letterColon(k - 1)) k--;
  if (k > 0 && k < read.chars.length) {
    const core = readCodes(presses.slice(0, k), codes.slice(0, k));
    if (isReal(dict, core)) {
      return {
        attempt: { dir, text: read.text, real: true },
        cand: { read: core, codes: codes.slice(0, k), suffix: read.chars.slice(k).join('') },
      };
    }
  }
  return { attempt: { dir, text: read.text, real: false }, cand: null };
}

function generate(presses, dict) {
  // Caps Lock presses are modifiers in the literal reading.
  const typedChars = presses.filter(p => p.code !== 'CapsLock').map(pressChar);
  const typed = typedChars.length && typedChars.every(c => c !== null) ? typedChars.join('') : null;
  // weak: only an all-caps entry matches ("ok" for "OK"). common: one of the most
  // frequent English words. Either way the typed word is kept unless a neighbouring
  // word was shifted: it does not tie with a shift reading on its own.
  const literal = typed !== null && dict.isWord(typed)
    ? {
      text: typed.toLowerCase(), kind: 'literal', changed: 0,
      weak: !dict.isWordStrict(typed), common: COMMON_WORDS.has(typed.toLowerCase()),
    }
    : null;

  if (presses.some(isFixed)) {
    return { typed, literal, autocorrect: [], shiftFull: [], shiftHand: [], attempts: [], fixed: true };
  }

  const shiftFull = [];
  const attempts = [];
  for (const dir of DIRS) {
    const { attempt, cand } = fullShift(presses, dir, dict);
    attempts.push(attempt);
    if (!cand || cand.read.text === literal?.text) continue;
    shiftFull.push({
      text: cand.read.text, kind: 'shift-full', dir, codes: cand.codes, suffix: cand.suffix,
      changed: changedCount(presses, cand.codes),
      capsA: decodesCapsLock(presses, cand.codes),
      // One-press words are everywhere in the dictionary, so a one-press reading
      // only counts when a neighbouring word was shifted the same way.
      weak: cand.codes.length === 1,
    });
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

  // Symbols from the number row ("@home") are not something Hunspell can fix.
  const symbols = presses.some(p => NUMBER_ROW.test(p.code));
  // Among equally close suggestions, one with the same letters as the typed word comes
  // first: swapped letters ("teh" → "the") are the most common typo.
  const letters = w => [...w.toLowerCase()].sort().join('');
  const sameLetters = text => (letters(text) === letters(typed) ? 0 : 1);
  // All suggestions are ranked before the top 5 are kept: Hunspell lists "the" ninth for "teh".
  const autocorrect = literal || typed === null || symbols ? [] : dict.suggest(typed)
    .map(text => ({ text: text.toLowerCase(), kind: 'autocorrect', distance: distance(typed, text), changed: 0 }))
    .sort((a, b) => a.distance - b.distance || sameLetters(a.text) - sameLetters(b.text))
    .slice(0, 5);

  return { typed, literal, autocorrect, shiftFull, shiftHand, attempts };
}

const hasExact = r => r.literal || r.shiftFull.some(c => !c.weak) || r.shiftHand.length;

// core = [start, end): the presses the chosen reading covers; the rest is real
// punctuation typed around the word.
export function candidatesFor(word, dict) {
  const key = signature(word);
  if (cache.has(key)) return cache.get(key);
  const n = word.presses.length;
  let result = { ...generate(word.presses, dict), usedTrailing: false, core: [0, n] };
  const lead = word.leading?.length ?? 0;
  const trail = word.trailing?.length ?? 0;
  if (!hasExact(result) && (lead || trail) && lead + trail < n) {
    result = { ...generate(word.presses.slice(lead, n - trail), dict), usedTrailing: true, core: [lead, n - trail] };
  }
  cache.set(key, result);
  return result;
}
