/**
 * Default shape libraries — curated `.excalidrawlib` packs vendored as JSON
 * under `lib/libraries/`. Preloaded once per session via
 * `api.updateLibrary({ merge: true })` so the library panel is useful on
 * first open; the user's personal library is preserved.
 *
 * Upstream: excalidraw/excalidraw-libraries @ 297a349eaff859e678f78d4dbc8e68df5fce42e5
 * (MIT). Re-vendor deliberately — pin updates here, never drift.
 */
import type { LibraryItems } from "@excalidraw/excalidraw/types";
import flowchart from "./libraries/flowchart.json";
import network from "./libraries/network.json";
import systemDesign from "./libraries/system-design.json";
import umlEr from "./libraries/uml-er.json";
import wireframe from "./libraries/wireframe.json";

/** Runtime shape check for a v2 library item (has an elements array). */
function isV2Item(item: unknown): item is LibraryItems[number] {
  return (
    typeof item === "object" &&
    item !== null &&
    "elements" in item &&
    Array.isArray(item.elements) &&
    "id" in item &&
    typeof item.id === "string"
  );
}

/**
 * Merge the vendored packs into one de-duplicated `LibraryItems` array.
 * First pack wins on duplicate ids. Never throws — corrupt packs are
 * skipped so drawing always opens even when a shape pack breaks.
 */
export function loadDefaultLibraries(): LibraryItems {
  const packs: unknown[] = [umlEr, flowchart, systemDesign, network, wireframe];
  const seen = new Set<string>();
  const merged: LibraryItems[number][] = [];
  for (const pack of packs) {
    if (!Array.isArray(pack)) continue;
    for (const item of pack) {
      try {
        if (isV2Item(item)) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          merged.push({
            ...item,
            status: item.status ?? "published",
            created: item.created ?? Date.now(),
          });
        } else if (Array.isArray(item)) {
          // v1 shape: bare element array. Elements pass through untouched —
          // Excalidraw validates on import, so no element-level checks here.
          const elements = item as unknown as LibraryItems[number]["elements"];
          const id = crypto.randomUUID();
          if (seen.has(id)) continue;
          seen.add(id);
          merged.push({
            id,
            status: "published",
            elements,
            created: Date.now(),
          });
        }
      } catch {
        // Skip malformed items; keep the rest of the pack.
      }
    }
  }
  return merged;
}
