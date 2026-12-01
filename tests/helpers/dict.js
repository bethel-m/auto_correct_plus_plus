import { readFileSync } from 'node:fs';
import { createDictionary } from '../../src/dictionary.js';

let cached;
export function getTestDictionary() {
  cached ??= createDictionary(
    readFileSync('public/dict/en.aff', 'utf8'),
    readFileSync('public/dict/en.dic', 'utf8'),
  );
  return cached;
}
