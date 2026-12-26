/**
 * Default shape libraries — curated `.excalidrawlib` packs vendored as JSON
 * under `lib/libraries/`. Preloaded once per session via
 * `api.updateLibrary({ merge: true })` so the library panel is useful on
 * first open; the user's personal library is preserved.
 *
 * Upstream: excalidraw/excalidraw-libraries @ 297a349eaff859e678f78d4dbc8e68df5fce42e5
 * (MIT). Re-vendor deliberately — pin updates here, never drift.
 */
import type {
  ExcalidrawImperativeAPI,
  LibraryItems,
} from "@excalidraw/excalidraw/types";
import { isDrawingBenchActive } from "./benchHook";
import { getDrawingFeatureState } from "./drawingFeatureState";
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

/**
 * Merge the vendored packs once per session. Excalidraw's own IndexedDB
 * persistence keeps them afterwards, so later mounts skip the merge. Errors
 * are caught so a broken pack cannot stop the drawing from opening.
 */
export async function seedDefaultLibraries(
  api: Pick<ExcalidrawImperativeAPI, "updateLibrary">,
): Promise<void> {
  const state = getDrawingFeatureState();
  if (state?.librariesSeeded) return;
  if (state) state.librariesSeeded = true;
  try {
    const libraryItems = loadDefaultLibraries();
    if (libraryItems.length > 0) {
      await api.updateLibrary({ libraryItems, merge: true, prompt: false });
    }
  } catch (err) {
    console.error("Failed to seed drawing libraries:", err);
  }
}

/**
 * Defer seeding until the browser is idle. A benchmark run owns the main
 * thread exclusively, so no idle task is queued while one is active — and a
 * task queued before a run begins bails at fire time if the run has started.
 * Real interactive mounts still seed normally after the run ends.
 */
export function scheduleDefaultLibrarySeed(
  api: Pick<ExcalidrawImperativeAPI, "updateLibrary">,
): void {
  if (getDrawingFeatureState()?.librariesSeeded || isDrawingBenchActive()) return;
  const runner = () => {
    if (isDrawingBenchActive()) return;
    void seedDefaultLibraries(api);
  };
  if (
    typeof window !== "undefined" &&
    typeof window.requestIdleCallback === "function"
  ) {
    window.requestIdleCallback(runner, { timeout: 2500 });
  } else {
    setTimeout(runner, 1200);
  }
}
