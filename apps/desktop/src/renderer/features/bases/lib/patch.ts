import { invoke, type BaseConfigPatch } from "@workspace/platform";

export interface CreatedBaseItem {
  path: string;
  name: string;
  matched: boolean;
  partial: boolean;
}

/** The view a patch targets: caller-supplied wins; deletes target none. */
export function patchViewField(patch: BaseConfigPatch, view: string | undefined): string | undefined {
  if (patch.view !== undefined) return patch.view;
  if (patch.delete_view !== undefined) return undefined;
  return view;
}

export function patchBase(path: string, view: string | undefined, patch: BaseConfigPatch) {
  return invoke("patch_base", {
    path,
    patch: { ...patch, view: patchViewField(patch, view) },
  });
}

export function createItem(path: string, view: string | undefined) {
  return invoke<CreatedBaseItem>("create_base_item", { path, view });
}
