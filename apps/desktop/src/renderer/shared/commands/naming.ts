/**
 * First unused name in the sequence `base`, `base 2`, `base 3`, …
 */
export function nextFreeName(
  base: string,
  exists: (name: string) => boolean,
  start = 2,
): string {
  let name = base;
  for (let suffix = start; exists(name); suffix += 1) {
    name = `${base} ${suffix}`;
  }
  return name;
}
