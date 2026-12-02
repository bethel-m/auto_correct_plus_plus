// QWERTY as physical key codes. A shift is just a step along a row, so every
// decode in this project is a table lookup — no model involved.

// The number row is on the grid so shifted "!" and "?" decode. Words containing an
// unshifted digit are still left as typed (see FIXED_KEY in candidates.js).
export const ROWS = [
  ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
  ['Tab', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash'],
  ['CapsLock', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote', 'Enter'],
  ['ShiftLeft', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'ShiftRight'],
];

const POS = new Map();
ROWS.forEach((row, r) => row.forEach((code, i) => POS.set(code, [r, i])));

// dir is the way the hands moved. Hands moved right → the intended key is the
// typed key's left neighbour.
const STEP = { right: -1, left: 1 };

function neighbour(code, step) {
  const at = POS.get(code);
  if (!at) return null;
  return ROWS[at[0]][at[1] + step] ?? null;
}

export function decodeKey(code, dir) {
  return neighbour(code, STEP[dir]);
}

export function encodeKey(code, dir) {
  return neighbour(code, -STEP[dir]);
}

const CHARS = {
  Semicolon: [';', ':'], Quote: ["'", '"'], Comma: [',', '<'], Period: ['.', '>'],
  Slash: ['/', '?'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'],
  Minus: ['-', '_'], Equal: ['=', '+'], Backquote: ['`', '~'],
  Digit1: ['1', '!'], Digit2: ['2', '@'], Digit3: ['3', '#'], Digit4: ['4', '$'], Digit5: ['5', '%'],
  Digit6: ['6', '^'], Digit7: ['7', '&'], Digit8: ['8', '*'], Digit9: ['9', '('], Digit0: ['0', ')'],
};

export function codeToChar(code, upper) {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return upper ? letter[1] : letter[1].toLowerCase();
  const pair = CHARS[code];
  return pair ? pair[upper ? 1 : 0] : null;
}

export const KEY_SYMBOL = { Tab: '⇥', CapsLock: '⇪', ShiftLeft: '⇧', ShiftRight: '⇧', Enter: '↵' };

const LEFT_HAND = new Set([
  'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5',
  'Tab', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT',
  'CapsLock', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG',
  'ShiftLeft', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB',
]);
const RIGHT_EXTRA = new Set(['Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal']);

export function handOf(code) {
  if (LEFT_HAND.has(code)) return 'left';
  if (POS.has(code) || RIGHT_EXTRA.has(code)) return 'right';
  return null;
}
