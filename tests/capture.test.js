import { test, expect } from 'vitest';
import { attachCapture } from '../src/capture.js';

function key(el, type, code, init = {}) {
  const ev = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
}

function setup() {
  const el = document.createElement('textarea');
  document.body.append(el);
  const state = { log: [] };
  const cap = attachCapture(el, l => { state.log = l; });
  return { el, state, cap };
}

test('records codes, handles backspace and lone shift', () => {
  const { el, state } = setup();
  key(el, 'keydown', 'KeyJ'); key(el, 'keydown', 'KeyR'); key(el, 'keydown', 'Backspace');
  key(el, 'keydown', 'ShiftLeft'); key(el, 'keyup', 'ShiftLeft');
  expect(state.log.map(x => x.code)).toEqual(['KeyJ', 'ShiftLeft']);
});

test('shift used as modifier is not recorded', () => {
  const { el, state } = setup();
  key(el, 'keydown', 'ShiftLeft', { shiftKey: true });
  key(el, 'keydown', 'KeyJ', { shiftKey: true });
  key(el, 'keyup', 'ShiftLeft');
  expect(state.log).toEqual([{ code: 'KeyJ', shift: true, caps: false }]);
});

test('tab is prevented and recorded', () => {
  const { el, state } = setup();
  const ev = key(el, 'keydown', 'Tab');
  expect(ev.defaultPrevented).toBe(true);
  expect(state.log.at(-1).code).toBe('Tab');
});

test('caps lock recorded once whether keydown, keyup or both arrive', () => {
  const { el, state } = setup();
  key(el, 'keydown', 'CapsLock'); key(el, 'keyup', 'CapsLock'); // Windows: both
  key(el, 'keyup', 'CapsLock'); // macOS Chrome turning it off: keyup only
  expect(state.log.map(x => x.code)).toEqual(['CapsLock', 'CapsLock']);
});

test('shortcuts and arrows are not recorded', () => {
  const { el, state } = setup();
  const copy = key(el, 'keydown', 'KeyC', { metaKey: true });
  const arrow = key(el, 'keydown', 'ArrowLeft');
  expect(state.log).toEqual([]);
  expect(copy.defaultPrevented).toBe(false);
  expect(arrow.defaultPrevented).toBe(true);
});

test('paste is blocked and setLog replaces the log', () => {
  const { el, state, cap } = setup();
  const paste = new Event('paste', { cancelable: true });
  el.dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  cap.setLog([{ code: 'KeyA', shift: false, caps: false }]);
  key(el, 'keydown', 'KeyB');
  expect(state.log.map(x => x.code)).toEqual(['KeyA', 'KeyB']);
});
