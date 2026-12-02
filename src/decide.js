// The rules that pick one reading per word. The script decides whenever the
// evidence is clear; only true ties are left for the context model.
import { applyCase, intendedUpper } from './case.js';
import { pressChar, typedText } from './words.js';

const isShift = c => c.kind === 'shift-full' || c.kind === 'shift-hand';
const plural = n => (n === 1 ? '' : 's');

// n is neighbour evidence: { dir, hand? } from an adjacent word that was shifted.
function choose(c, n) {
  const L = c.literal;
  const SF = c.shiftFull;
  const strong = SF.filter(x => !x.weak);
  const SH = c.shiftHand;
  const A = c.autocorrect[0];
  const tie = list => ({ tie: list });
  const matchFull = n && SF.find(x => x.dir === n.dir);
  const matchHand = n?.hand && SH.find(x => x.hand === n.hand && x.dir === n.dir);
  const byNeighbour = m => ({ cand: m, reason: `neighbour shifted ${n.dir}` });

  // A Caps Lock press that decodes to "a" inside a real word was a slip, not a choice.
  const capsA = strong.find(x => x.capsA);
  if (capsA) return { cand: capsA, reason: 'Caps Lock was a shifted "a"' };
  if (L) {
    if (matchFull) return byNeighbour(matchFull);
    if (matchHand) return byNeighbour(matchHand);
    // A neighbour shifted the other way (or not at all) is evidence for the literal word.
    if (n || !strong.length) return { cand: L, reason: 'no error' };
    // Frequent words, and words the dictionary only lists in capitals ("OK"), need a
    // shifted neighbour before a shift reading is even considered.
    if (L.common) return { cand: L, reason: 'common word, kept as typed' };
    if (L.weak) return { cand: L, reason: 'dictionary lists it in capitals, kept as typed' };
    return tie([L, ...strong]);
  }
  // A non-word whose shift decode is a word: an exact match beats any fuzzy one.
  if (strong.length === 1) return { cand: strong[0], reason: 'exact shift match' };
  if (strong.length > 1) return matchFull ? byNeighbour(matchFull) : tie(strong);
  if (matchFull) return byNeighbour(matchFull);
  if (SH.length) {
    if (matchHand) return byNeighbour(matchHand);
    if (A && A.distance <= 1) return { cand: A, reason: 'autocorrect, 1 edit beats a one-hand shift' };
    if (SH.length === 1) return { cand: SH[0], reason: 'exact one-hand shift match' };
    return tie(SH);
  }
  if (A) return { cand: A, reason: `autocorrect, ${A.distance} edit${plural(A.distance)}` };
  return { cand: { text: null, kind: 'unchanged' }, reason: c.fixed ? 'number or symbol, left as typed' : 'no suggestion' };
}

// What a word says about its neighbours: a decided shift, or a non-word with
// exactly one full-shift reading (shifted even if it is still tied).
function evidence(c, pick) {
  if (pick && !pick.tie && isShift(pick.cand)) return { dir: pick.cand.dir, hand: pick.cand.hand };
  const strong = c.shiftFull.filter(x => !x.weak);
  if (!c.literal && strong.length === 1) return { dir: strong[0].dir };
  return null;
}

const sameList = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

function pickAll(cands) {
  let picks = cands.map(c => choose(c, null));
  for (let round = 0; round < 4; round++) {
    const ev = picks.map((p, i) => evidence(cands[i], p));
    const next = cands.map((c, i) => choose(c, ev[i - 1] ?? ev[i + 1] ?? null));
    const stable = next.every((p, i) => p.cand === picks[i].cand && sameList(p.tie, picks[i].tie));
    picks = next;
    if (stable) break;
  }
  return picks;
}

const revisionLine = r => `revised: ${r.from} → ${r.to} (${r.reason})`;

function stepsFor(d) {
  const c = d.cands;
  if (d.chosenCand === c.literal && !d.tie && !d.revisions.length && !d.prefix && !d.suffix) {
    return [`${d.typed} → ${d.reason}`];
  }
  const lines = [d.typed];
  if (c.literal) lines.push(`  literal "${c.literal.text}" ✓ dictionary`);
  const A = c.autocorrect[0];
  if (A) lines.push(`  autocorrect → ${A.text} (${A.distance} edit${plural(A.distance)})`);
  else if (!c.literal && c.typed !== null && !c.fixed) lines.push('  autocorrect: no suggestion');
  for (const a of c.attempts) {
    const label = `  shift ${a.dir.padEnd(5)} →`;
    lines.push(a.text === null ? `${label} (runs off the keyboard) ✗` : `${label} "${a.text}" ${a.real ? '✓' : '✗'}`);
  }
  for (const h of c.shiftHand) lines.push(`  one hand (${h.hand} hand moved ${h.dir}) → "${h.text}" ✓`);
  if (d.prefix || d.suffix) lines.push(`  kept "${d.prefix}…${d.suffix}" as punctuation`);
  if (d.tie) lines.push(`  tie → context model`);
  if (d.scoreLine) lines.push(`  ${d.scoreLine}`);
  for (const r of d.revisions) lines.push(`  ${revisionLine(r)}`);
  lines.push(`  chosen → ${d.chosen} (${d.reason})`);
  return lines;
}

// Case is applied last, across all words, because a Caps Lock press that was
// really a shifted "a" leaves Caps Lock on for every word after it.
function finalize(decisions) {
  let parity = 0;
  const all = decisions.flatMap(d => d.presses);
  let offset = 0;
  return decisions.map(d => {
    const base = offset;
    offset += d.presses.length;
    const [start, end] = d.cands.core;
    const cand = d.chosenCand;
    // A decode that peeled punctuation off covers only its own codes.
    const presses = d.presses.slice(start, cand.codes ? start + cand.codes.length : end);
    const letters = cand.codes ? presses : presses.filter(p => p.code !== 'CapsLock');
    const uppers = letters.map((p, i) => {
      if (cand.codes && p.code === 'CapsLock' && cand.codes[i] === 'KeyA') {
        // Undo the toggle only if Caps Lock really changed (macOS can ignore a quick tap).
        const g = base + start + i;
        if ((all[g - 1]?.caps ?? false) !== (all[g + 1]?.caps ?? p.caps)) parity ^= 1;
        return false;
      }
      return intendedUpper(p, parity);
    });
    let chosen;
    if (cand.kind === 'unchanged') chosen = presses.map(pressChar).filter(Boolean).join('');
    else if (cand.text.length === uppers.length) {
      chosen = [...cand.text].map((ch, i) => (uppers[i] ? ch.toUpperCase() : ch)).join('');
    } else chosen = applyCase(cand.text, uppers);
    const prefix = d.presses.slice(0, start).map(pressChar).join('');
    const suffix = (cand.suffix ?? '') + d.presses.slice(end).map(pressChar).join('');
    const out = { ...d, chosen, prefix, suffix };
    out.steps = stepsFor(out);
    return out;
  });
}

// Keep only revisions that still describe the current choice.
const currentRevisions = (revisions, text) => revisions.filter(r => r.to === text);

export function decideAll(words, cands, previous = []) {
  const picks = pickAll(cands);
  const decisions = words.map((w, i) => {
    const pick = picks[i];
    const typed = typedText(w.presses);
    const prev = previous[i]?.typed === typed ? previous[i] : null;
    const tieTexts = pick.tie ? pick.tie.map(x => x.text) : null;

    let chosenCand = pick.cand ?? pick.tie[0];
    let pending = !!pick.tie;
    let reason = pick.reason ?? 'best guess, waiting for context';
    let scoreLine = null;
    if (pick.tie && prev && sameList(prev.tie, tieTexts) && prev.chosenCand) {
      ({ chosenCand, pending, reason, scoreLine } = prev);
    }
    let revisions = prev ? [...(prev.revisions ?? [])] : [];
    const before = prev?.chosen?.toLowerCase();
    if (prev && !prev.pending && chosenCand.text !== null && before !== chosenCand.text) {
      revisions.push({ from: before, to: chosenCand.text, reason });
    }
    revisions = currentRevisions(revisions, chosenCand.text);
    return {
      index: i, typed, presses: w.presses, separatorAfter: w.separatorAfter,
      cands: cands[i], chosenCand, kind: chosenCand.kind, dir: chosenCand.dir, hand: chosenCand.hand,
      tie: tieTexts, tieCands: pick.tie, pending, reason, scoreLine, revisions,
    };
  });
  return finalize(decisions);
}

export function applyScores(decisions, index, scores, hasRightContext) {
  return finalize(decisions.map(d => {
    if (d.index !== index || !d.tieCands) return d;
    const best = d.tieCands.find(o => o.text === scores[0].text);
    let revisions = [...d.revisions];
    if (!d.pending && d.chosenCand.text !== best.text) {
      revisions.push({ from: d.chosenCand.text, to: best.text, reason: 'context' });
    }
    revisions = currentRevisions(revisions, best.text);
    return {
      ...d, chosenCand: best, kind: best.kind, dir: best.dir, hand: best.hand, revisions,
      pending: !hasRightContext,
      reason: hasRightContext ? 'context' : 'context so far, waiting for the next word',
      scoreLine: `scores: ${scores.map(s => `${s.text} ${s.score.toFixed(2)}`).join(' · ')}`,
    };
  }));
}
