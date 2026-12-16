import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import type { BaseResult, ExtendedBaseConfigPatch, SaveBaseResult } from "../types";
import { patchBaseAndQuery } from "./commands";

export interface CreatedBaseItem {
  path: string;
  name: string;
  matched: boolean;
  partial: boolean;
}

/** The view a patch targets: caller-supplied wins; deletes target none. */
export function patchViewField(
  patch: ExtendedBaseConfigPatch,
  view: string | undefined,
): string | undefined {
  if (patch.view !== undefined) return patch.view;
  if (patch.delete_view !== undefined) return undefined;
  return view;
}

export function patchBase(
  path: string,
  view: string | undefined,
  patch: ExtendedBaseConfigPatch,
  expectedRev?: string | null,
) {
  return getViewEndpoints().queries
    .patch_base({
      path,
      patch: { ...patch, view: patchViewField(patch, view) },
      ...(expectedRev ? { expected_rev: expectedRev } : {}),
    })
    .then(expectSuccess);
}

export function patchBaseWithResult(
  path: string,
  view: string | undefined,
  patch: ExtendedBaseConfigPatch,
  count?: number | null,
  search?: string | null,
  expectedRev?: string | null,
): Promise<[SaveBaseResult, BaseResult | null]> {
  return patchBaseAndQuery({
    path,
    patch: { ...patch, view: patchViewField(patch, view) },
    count: count ?? null,
    search: search ?? null,
    ...(expectedRev ? { expected_rev: expectedRev } : {}),
  });
}

export function createItem(path: string, view: string | undefined) {
  return getViewEndpoints().queries
    .create_base_item({ path, view: view ?? null })
    .then(expectSuccess);
}
