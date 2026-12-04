// Fisher–Yates with a seeded 32-bit generator. A copy keeps registration lists reusable.
export function seededOrder<T>(items: readonly T[], seed: number): T[] {
  const ordered = [...items];
  let state = seed >>> 0;
  for (let i = ordered.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 0x100000000) * (i + 1));
    [ordered[i], ordered[j]] = [ordered[j]!, ordered[i]!];
  }
  return ordered;
}
