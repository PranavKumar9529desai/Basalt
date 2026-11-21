import { invoke } from "@workspace/platform";

/** Wire shape of `basalt_bases::BaseConfigPatch`. Omitted means unchanged; null clears. */
export interface BasePatch {
  view?: string;
  filters?: unknown;
  sort?: unknown;
  groupBy?: unknown;
  groupOrder?: unknown;
  order?: unknown;
  limit?: unknown;
  summaries?: unknown;
  addView?: { name: string; type: string };
  renameView?: { from: string; to: string };
  deleteView?: string;
}

export interface CreatedBaseItem {
  path: string;
  name: string;
  matched: boolean;
  partial: boolean;
}

/** The view a patch targets: caller-supplied wins; deletes target none. */
export function patchViewField(patch: BasePatch, view: string | undefined): string | undefined {
  if (patch.view !== undefined) return patch.view;
  if (patch.deleteView !== undefined) return undefined;
  return view;
}

export function patchBase(path: string, view: string | undefined, patch: BasePatch) {
  return invoke("patch_base", {
    path,
    patch: { ...patch, view: patchViewField(patch, view) },
  });
}

export function createItem(path: string, view: string | undefined) {
  return invoke<CreatedBaseItem>("create_base_item", { path, view });
}
