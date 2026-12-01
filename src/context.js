// The only model in the project: a small masked language model that breaks
// ties the script cannot settle. It is downloaded the first time a tie appears.
const MODEL_ID = 'Xenova/distilbert-base-uncased';

async function defaultLoad() {
  const { AutoTokenizer, AutoModelForMaskedLM } = await import('@huggingface/transformers');
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(MODEL_ID),
    AutoModelForMaskedLM.from_pretrained(MODEL_ID, { dtype: 'q8' }),
  ]);
  return { tokenizer, model };
}

function logSoftmaxAt(data, offset, vocab, id) {
  let max = -Infinity;
  for (let i = 0; i < vocab; i++) max = Math.max(max, data[offset + i]);
  let sum = 0;
  for (let i = 0; i < vocab; i++) sum += Math.exp(data[offset + i] - max);
  return data[offset + id] - max - Math.log(sum);
}

export function createScorer({ load = defaultLoad, onStatus = () => {} } = {}) {
  let loading = null;
  const cache = new Map();

  const ready = () => {
    loading ??= (async () => {
      onStatus('loading');
      try {
        const loaded = await load();
        onStatus('ready');
        return loaded;
      } catch (err) {
        loading = null; // let the next tie try again
        onStatus('error');
        throw err;
      }
    })();
    return loading;
  };

  // Mean log-probability of the candidate's tokens, each at its own [MASK].
  async function logScore({ tokenizer, model }, left, word, right) {
    const ids = tokenizer.encode(word, { add_special_tokens: false });
    const masks = Array(ids.length).fill('[MASK]').join(' ');
    const inputs = tokenizer([left, masks, right].filter(Boolean).join(' '));
    const { logits } = await model(inputs);
    const vocab = logits.dims[2];
    const positions = [...inputs.input_ids.data]
      .map((t, pos) => (Number(t) === tokenizer.mask_token_id ? pos : -1))
      .filter(pos => pos >= 0);
    const total = ids.reduce((acc, id, k) => acc + logSoftmaxAt(logits.data, positions[k] * vocab, vocab, id), 0);
    return total / ids.length;
  }

  async function score(left, candidates, right) {
    const key = `${left}|${candidates.join(',')}|${right}`;
    if (!cache.has(key)) {
      cache.set(key, (async () => {
        const loaded = await ready();
        const logs = [];
        for (const c of candidates) logs.push(await logScore(loaded, left, c, right));
        const max = Math.max(...logs);
        const exps = logs.map(l => Math.exp(l - max));
        const sum = exps.reduce((a, b) => a + b, 0);
        return candidates
          .map((text, i) => ({ text, score: Math.round((100 * exps[i]) / sum) / 100 }))
          .sort((a, b) => b.score - a.score);
      })());
      cache.get(key).catch(() => cache.delete(key));
    }
    return cache.get(key);
  }

  return { score };
}
