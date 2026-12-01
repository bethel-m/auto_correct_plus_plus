// Key log → words. Only Space (and Enter, usually) separate words: punctuation
// keys stay inside, because ; , . / [ ' are what letters become when shifted.
import { codeToChar, KEY_SYMBOL } from './keyboard.js';

export const PUNCT_CODES = ['Comma', 'Period', 'Semicolon', 'Quote', 'Slash', 'Digit1', 'Digit0'];
const NEEDS_SHIFT = new Set(['Slash', 'Digit1', 'Digit0']); // only ? ! ) are sentence punctuation

const isPunct = p => PUNCT_CODES.includes(p.code) && (!NEEDS_SHIFT.has(p.code) || p.shift);
const isLeading = p => p.code === 'Quote' || (p.code === 'Digit9' && p.shift); // ' " (
const isSeparator = p => p.code === 'Space' || p.code === 'Enter';

export function splitWords(log, { joinEnter = () => false } = {}) {
  const words = [];
  let current = null;
  const finish = sep => {
    if (current) {
      current.separatorAfter = sep;
      words.push(current);
    }
    current = null;
  };
  for (let i = 0; i < log.length; i++) {
    const press = log[i];
    if (press.code === 'Enter' && current) {
      const right = [];
      for (let j = i + 1; j < log.length && !isSeparator(log[j]); j++) right.push(log[j]);
      if (right.length && joinEnter(current.presses, right)) {
        current.presses.push(press);
        continue;
      }
    }
    if (isSeparator(press)) {
      finish(press.code === 'Space' ? 'space' : 'newline');
      continue;
    }
    current ??= { index: words.length, start: i, presses: [], leading: [], trailing: [], separatorAfter: null };
    current.presses.push(press);
  }
  if (current) words.push(current);
  for (const w of words) {
    let k = w.presses.length;
    while (k > 0 && isPunct(w.presses[k - 1])) k--;
    w.trailing = w.presses.slice(k);
    let j = 0;
    while (j < k && isLeading(w.presses[j])) j++;
    w.leading = w.presses.slice(0, j);
  }
  return words;
}

export function pressChar(p) {
  const upper = p.code.startsWith('Key') ? p.shift !== p.caps : p.shift;
  return codeToChar(p.code, upper);
}

export function typedText(log) {
  return log.map(p => {
    if (p.code === 'Space') return ' ';
    const ch = pressChar(p);
    if (ch !== null) return ch;
    if (p.code === 'Enter') return '\n';
    return KEY_SYMBOL[p.code] ?? '';
  }).join('');
}
