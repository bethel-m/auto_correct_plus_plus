// Turns text into the key presses a person would make — normally, with both
// hands moved, or with one hand moved. Used by the tests and the example buttons.
import { ROWS, codeToChar, encodeKey, handOf } from './keyboard.js';

const CODES = [...ROWS.flat(), 'Backquote', 'Minus', 'Equal',
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`)];

const CHAR_TO_KEY = new Map();
for (const code of CODES) {
  for (const upper of [false, true]) {
    const ch = codeToChar(code, upper);
    if (ch !== null && !CHAR_TO_KEY.has(ch)) CHAR_TO_KEY.set(ch, { code, upper });
  }
}
CHAR_TO_KEY.set(' ', { code: 'Space', upper: false });
CHAR_TO_KEY.set('\n', { code: 'Enter', upper: false });

const isLetter = code => code.startsWith('Key');

function encodeChars(text, move, state) {
  const out = [];
  for (const ch of text) {
    const key = CHAR_TO_KEY.get(ch);
    if (!key) throw new Error(`cannot type ${JSON.stringify(ch)}`);
    const code = key.code === 'Space' || key.code === 'Enter' ? key.code : move(key.code) ?? key.code;
    if (code === 'CapsLock') {
      state.caps = !state.caps;
      out.push({ code, shift: false, caps: state.caps });
      continue;
    }
    // Letters show uppercase when Shift and Caps Lock disagree; symbols ignore Caps Lock.
    const shift = isLetter(key.code) ? key.upper !== state.caps : key.upper;
    out.push({ code, shift, caps: state.caps });
  }
  return out;
}

const stay = () => null;

export function typeText(text) {
  return encodeChars(text, stay, { caps: false });
}

export function encodeText(text, dir) {
  return encodeChars(text, code => encodeKey(code, dir), { caps: false });
}

export function encodeHand(text, hand, dir) {
  return encodeChars(text, code => (handOf(code) === hand ? encodeKey(code, dir) : null), { caps: false });
}

export function mixed(...parts) {
  const state = { caps: false };
  const out = [];
  parts.forEach((part, i) => {
    if (i > 0) out.push(...encodeChars(' ', stay, state));
    const [text, dir] = Array.isArray(part) ? part : [part, null];
    out.push(...encodeChars(text, dir ? code => encodeKey(code, dir) : stay, state));
  });
  return out;
}
