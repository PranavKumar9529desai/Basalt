import type { ExtendedBaseConfigPatch } from "../types";

/** The view a patch targets: caller-supplied wins; deletes target none. */
export function patchViewField(
  patch: ExtendedBaseConfigPatch,
  view: string | undefined,
): string | undefined {
  if (patch.view !== undefined) return patch.view;
  if (patch.delete_view !== undefined) return undefined;
  return view;
}
