// A tiny stand-in for a masked language model: whitespace tokens, one id per
// word, and logits that strongly favour one word at every [MASK] position.
export function fakeLoad({ favour }) {
  const vocab = new Map([['[MASK]', 0]]);
  const id = w => {
    if (!vocab.has(w)) vocab.set(w, vocab.size);
    return vocab.get(w);
  };
  const V = 64;
  const tokenizer = text => ({ input_ids: { data: text.split(/\s+/).filter(Boolean).map(id) } });
  tokenizer.encode = word => [id(word)];
  tokenizer.mask_token_id = 0;
  const model = async inputs => {
    const ids = inputs.input_ids.data;
    const data = new Float32Array(ids.length * V);
    ids.forEach((t, pos) => {
      if (t === 0) data[pos * V + id(favour)] = 5;
    });
    return { logits: { data, dims: [1, ids.length, V] } };
  };
  return async () => ({ tokenizer, model });
}
