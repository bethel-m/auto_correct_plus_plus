// Physical keys in, key log out. The text field only displays the log, so the
// app owns every edit : Backspace is handled here, paste and cursor moves are off.
import { ROWS } from './keyboard.js';

const RECORDED = new Set([...ROWS.flat(), 'Space', 'Backquote', 'Minus', 'Equal',
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`)]);
const IGNORED = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Escape']);
const SHIFTS = new Set(['ShiftLeft', 'ShiftRight']);



export function attachCapture(el, onLog) {
  let log = [];
  let pendingShift = null; // a Shift press that has not been used as a modifier yet
  let capsDown = false;

  const press = (code, e) => ({ code, shift: e.shiftKey, caps: e.getModifierState?.('CapsLock') ?? false });
  const push = p => {
    log = [...log, p];
    onLog(log);
  };

  function onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (SHIFTS.has(e.code)) {
      pendingShift = e.code;
      return;
    }
    pendingShift = null;
    if (IGNORED.has(e.code)) {
      e.preventDefault();
      return;
    }
    if (e.code === 'Backspace') {
      e.preventDefault();
      log = log.slice(0, -1);
      onLog(log);
      return;
    }
    if (e.code === 'CapsLock') capsDown = true;
    if (!RECORDED.has(e.code)) return;
    e.preventDefault();
    push(press(e.code, e));
  }

  function onKeyUp(e) {
    if (SHIFTS.has(e.code) && pendingShift === e.code) {
      pendingShift = null;
      push({ code: e.code, shift: false, caps: e.getModifierState?.('CapsLock') ?? false });
    }
    // macOS Chrome sends only a keyup when Caps Lock turns off.
    if (e.code === 'CapsLock') {
      if (!capsDown) push(press('CapsLock', e));
      capsDown = false;
    }
  }

  const block = e => e.preventDefault();
  const toEnd = () => {
    const end = el.value?.length ?? 0;
    el.setSelectionRange?.(end, end);
  };

  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('keyup', onKeyUp);
  for (const t of ['paste', 'drop', 'cut']) el.addEventListener(t, block);
  for (const t of ['click', 'select', 'focus']) el.addEventListener(t, toEnd);

  return {
    setLog(next) {
      log = [...next];
      onLog(log);
    },
    detach() {
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('keyup', onKeyUp);
      for (const t of ['paste', 'drop', 'cut']) el.removeEventListener(t, block);
      for (const t of ['click', 'select', 'focus']) el.removeEventListener(t, toEnd);
    },
  };
}
