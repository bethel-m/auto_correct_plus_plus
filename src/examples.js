// Prepared key sequences for the example buttons. They show the cases free
// typing rarely hits (ties) and let phone visitors try the demo.
import { typeText, encodeText, encodeHand, mixed } from './encode.js';

// Finish the last word with a Space pressed in the same Caps Lock state.
const finish = log => [...log, { code: 'Space', shift: false, caps: log.at(-1)?.caps ?? false }];

export const EXAMPLES = [
  {
    id: 'full', label: 'Hands moved right',
    log: finish(encodeText('hello my name is Joe', 'right')),
    expected: 'hello my name is Joe',
  },
  {
    id: 'drift', label: 'Drift in and back',
    log: finish(mixed('the', ['quick', 'left'], ['brown', 'left'], 'fox')),
    expected: 'the quick brown fox',
  },
  {
    id: 'one-hand', label: 'One hand drifted',
    log: finish(encodeHand('where are you', 'left', 'right')),
    expected: 'where are you',
  },
  {
    id: 'capslock', label: 'Caps Lock',
    log: finish(mixed('I', 'saw', 'an', ['ant', 'left'], 'today')),
    expected: 'I saw an ant today',
  },
  {
    id: 'tie-1', label: 'Tie: use or oft?',
    log: finish(typeText('i will idr it')),
    expected: 'i will use it', tieWinner: 'use',
  },
  {
    id: 'tie-2', label: 'Tie: cute or bout?',
    log: finish(typeText('the puppy is so viyr')),
    expected: 'the puppy is so cute', tieWinner: 'cute',
  },
  {
    id: 'tie-3', label: 'Tie: fir, due or got?',
    log: finish(typeText('i fir it')),
    expected: 'i got it', tieWinner: 'got',
  },
];
