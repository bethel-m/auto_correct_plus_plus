// A letter is uppercase when Shift and Caps Lock disagree. When a Caps Lock press
// was really a shifted "a", its toggle is an artifact, so artifactParity undoes it.
export function intendedUpper(press, artifactParity) {
  return press.shift !== (press.caps !== (artifactParity === 1));
}

export function applyCase(word, uppers) {
  if (uppers.length && uppers.every(Boolean)) return word.toUpperCase();
  if (uppers[0]) return word[0].toUpperCase() + word.slice(1).toLowerCase();
  return word.toLowerCase();
}
