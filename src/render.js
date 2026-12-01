// Draws the three panels from a pipeline result.
const SEP = { space: ' ', newline: '\n' };

// A word can come out empty (a lone Caps Lock press); it takes its separator with it.
const visible = d => d.prefix + d.chosen + d.suffix !== '';

export function correctedText(result) {
  const words = result.decisions.filter(visible).map(d => d.prefix + d.chosen + d.suffix + (SEP[d.separatorAfter] ?? ''));
  return (words.join('') + (result.tentative ?? '')).trimEnd();
}

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function render(result, els) {
  els.typed.value = result.typed;

  els.corrected.replaceChildren(...result.decisions.filter(visible).flatMap(d => {
    const changed = d.chosen.toLowerCase() !== d.typed.toLowerCase();
    const cls = ['word', changed && 'fixed', d.pending && 'pending'].filter(Boolean).join(' ');
    return [el('span', cls, d.prefix + d.chosen + d.suffix), document.createTextNode(SEP[d.separatorAfter] ?? '')];
  }), ...(result.tentative ? [el('span', 'word typing', result.tentative)] : []));

  const blocks = result.decisions.map(d => {
    const cls = ['step', d.pending && 'pending', d.revisions.length && 'revised', d.tie && 'tie'].filter(Boolean).join(' ');
    return el('pre', cls, d.steps.join('\n'));
  });
  if (result.tentative) blocks.push(el('pre', 'step typing', `${result.tentative} … (still typing)`));
  if (result.modelStatus === 'loading') blocks.push(el('p', 'model-status', 'loading context model…'));
  if (result.modelStatus === 'error') blocks.push(el('p', 'model-status', 'context model unavailable — ties show the best guess'));
  els.steps.replaceChildren(...blocks);
  els.steps.scrollTop = els.steps.scrollHeight;

  const capsOn = result.capsOn ?? false;
  els.capsNotice.hidden = !capsOn;
}
