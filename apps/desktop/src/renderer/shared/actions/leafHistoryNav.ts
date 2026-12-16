import { basenameWithoutMd } from "@workspace/utils";
import type { WorkspaceLeaf } from "../../features/workspace";
import { leafPath, leafTitle } from "./workspaceLeaves";

let docEpochSeq = 0;

/** Monotonic document-navigation epoch so EditorController distinguishes navigation from rename. */
export function nextDocEpoch(): number {
  docEpochSeq += 1;
  return docEpochSeq;
}

/** Apply one LeafHistory entry back onto the live leaf without pushing history. */
export function applyLeafHistoryEntry(
  leaf: WorkspaceLeaf,
  entry: Record<string, unknown>,
): void {
  const entryTitle = entry.title;
  const entryPath = entry.path;
  const derivedTitle =
    typeof entryTitle === "string" && entryTitle.length > 0
      ? entryTitle
      : typeof entryPath === "string" && entryPath.length > 0
        ? basenameWithoutMd(entryPath)
        : null;
  leaf.setViewState(
    {
      state: {
        ...leaf.state,
        ...entry,
        ...(derivedTitle ? { title: derivedTitle } : {}),
        historyIndex: leaf.history.index,
        docEpoch: nextDocEpoch(),
      },
    },
    { pushHistory: false },
  );
  if (derivedTitle) {
    leaf.setTitle(derivedTitle);
  } else if (leafPath(leaf)) {
    leaf.setTitle(leafTitle(leaf));
  }
}

/** Navigate a leaf's history stack to `index` and apply the entry. */
export function navigateLeafToHistoryIndex(
  leaf: WorkspaceLeaf,
  index: number,
): void {
  if (index === leaf.history.index) return;
  const entry =
    index === leaf.history.index - 1
      ? leaf.history.back()
      : index === leaf.history.index + 1
        ? leaf.history.forward()
        : leaf.history.goTo(index);
  if (entry) applyLeafHistoryEntry(leaf, entry);
}
