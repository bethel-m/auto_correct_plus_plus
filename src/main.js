import './style.css';
import { loadDictionary } from './dictionary.js';
import { createScorer } from './context.js';
import { createPipeline } from './pipeline.js';
import { attachCapture } from './capture.js';
import { EXAMPLES } from './examples.js';
import { render } from './render.js';

const els = {
  typed: document.querySelector('#typed'),
  corrected: document.querySelector('#corrected'),
  steps: document.querySelector('#steps'),
  capsNotice: document.querySelector('#caps-notice'),
  examples: document.querySelector('#examples'),
  clear: document.querySelector('#clear'),
};

els.steps.textContent = 'loading dictionary…';
const dict = await loadDictionary();
els.steps.textContent = 'Start typing. Each finished word shows its steps here.';
els.typed.disabled = false;
els.typed.focus();

let log = [];
let pipeline;
const scorer = createScorer({ onStatus: s => pipeline.setModelStatus(s) });
pipeline = createPipeline({
  dict,
  scorer,
  onUpdate: result => render({ ...result, capsOn: log.at(-1)?.caps ?? false }, els),
});

const capture = attachCapture(els.typed, next => {
  log = next;
  pipeline.run(log);
});

for (const ex of EXAMPLES) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = ex.label;
  button.addEventListener('click', () => {
    capture.setLog(ex.log);
    els.typed.focus();
  });
  els.examples.append(button);
}
els.clear.addEventListener('click', () => {
  capture.setLog([]);
  els.typed.focus();
});
