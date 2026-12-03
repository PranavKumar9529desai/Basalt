const CARD_CONTROL_SELECTOR = [
  'button:not([data-card-surface="true"])',
  "a",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  '[role="button"]:not([data-card-surface="true"])',
  "[data-card-no-drag]",
].join(", ");

/** Parse the current CSS 2D translation (in px) from a computed transform string. */
export function parseTransformTranslate(transform: string): { tx: number; ty: number } {
  if (!transform || transform === "none") return { tx: 0, ty: 0 };
  const match = /^(matrix|matrix3d)\(([^)]+)\)$/.exec(transform);
  if (!match) return { tx: 0, ty: 0 };
  const parts = match[2].split(",").map((value) => Number.parseFloat(value.trim()));
  const [xi, yi] = match[1] === "matrix" ? [4, 5] : [12, 13];
  const tx = parts[xi];
  const ty = parts[yi];
  return Number.isFinite(tx) && Number.isFinite(ty) ? { tx, ty } : { tx: 0, ty: 0 };
}

/** Return true when `target` is an interactive control inside `cardRoot` rather than the card surface. */
export function isCardControlTarget(target: EventTarget | null, cardRoot: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const control = target.closest(CARD_CONTROL_SELECTOR);
  return control !== null && control !== cardRoot && cardRoot.contains(control);
}

/** Hit-test the settled grid card slot under `(clientX, clientY)`, compensating for active FLIP transforms. */
export function hitTestGridCard(
  container: HTMLElement | null,
  sourcePath: string,
  clientX: number,
  clientY: number,
  eventTarget: EventTarget | null,
): string | null {
  if (!container) return null;

  for (const card of container.querySelectorAll<HTMLElement>("[data-grid-card-key]")) {
    const key = card.dataset.gridCardKey;
    if (!key || key === sourcePath) continue;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    // Subtract active FLIP transforms so hit-testing tracks settled slots.
    const { tx, ty } = parseTransformTranslate(window.getComputedStyle(card).transform);
    if (
      clientX >= rect.left - tx &&
      clientX <= rect.right - tx &&
      clientY >= rect.top - ty &&
      clientY <= rect.bottom - ty
    ) {
      return key;
    }
  }

  if (eventTarget instanceof Element) {
    const targetKey = eventTarget.closest<HTMLElement>("[data-grid-card-key]")?.dataset.gridCardKey;
    if (targetKey && targetKey !== sourcePath) return targetKey;
  }

  const pointKey =
    typeof document.elementFromPoint === "function"
      ? document
          .elementFromPoint(clientX, clientY)
          ?.closest<HTMLElement>("[data-grid-card-key]")?.dataset.gridCardKey
      : undefined;
  return pointKey && pointKey !== sourcePath ? pointKey : null;
}

/** Move `sourcePath` to the current index of `targetPath`, preserving all other entries. */
export function reorderPaths(
  paths: readonly string[],
  sourcePath: string,
  targetPath: string,
): string[] {
  const fromIndex = paths.indexOf(sourcePath);
  const toIndex = paths.indexOf(targetPath);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return paths as string[];
  const next = paths.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/** Return true when two path lists have identical length and element order. */
export function samePathOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((path, index) => path === b[index]);
}

/** Order `items` to match `orderedPaths`, appending any items absent from `orderedPaths`. */
export function orderItemsByPaths<T extends { path: string }>(
  items: readonly T[],
  orderedPaths: readonly string[],
  itemsByPath?: ReadonlyMap<string, T>,
): T[] {
  const lookup = itemsByPath ?? new Map(items.map((item) => [item.path, item]));
  const seen = new Set<string>();
  const next: T[] = [];
  for (const path of orderedPaths) {
    const item = lookup.get(path);
    if (item && !seen.has(path)) {
      seen.add(path);
      next.push(item);
    }
  }
  for (const item of items) {
    if (!seen.has(item.path)) next.push(item);
  }
  return next;
}
