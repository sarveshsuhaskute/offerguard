// "Did you mean ...?" suggestions for misspelt words.

/** Returns the candidate closest to `word`, or undefined if none is close enough. */
export function closestWord(word: string, candidates: readonly string[]): string | undefined {
  const allowedEdits = word.length < 5 ? 1 : 2;
  let best: string | undefined;
  let bestDistance = allowedEdits + 1;
  for (const candidate of candidates) {
    const distance = editDistance(word.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Levenshtein distance: the fewest letters to insert, delete or replace to turn `a`
 * into `b`. `row[j]` is the distance between the letters of `a` read so far and the
 * first `j` letters of `b`.
 */
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const replace = row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      const remove = row[j]! + 1;
      const insert = next[j - 1]! + 1;
      next.push(Math.min(replace, remove, insert));
    }
    row = next;
  }
  return row[b.length]!;
}
