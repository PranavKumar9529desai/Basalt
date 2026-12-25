import { expectSuccess } from "@workspace/platform";
import { requireBasesEndpoints } from "./basesHost";
import type { BaseResult, ExtendedBaseConfigPatch, SaveBaseResult } from "../types";
import { patchBaseAndQuery } from "./commands";
import { patchViewField } from "./patchCore";

export { patchViewField };

export interface CreatedBaseItem {
  path: string;
  name: string;
  matched: boolean;
  partial: boolean;
}

export function patchBase(
  path: string,
  view: string | undefined,
  patch: ExtendedBaseConfigPatch,
  expectedRev?: string | null,
) {
  return requireBasesEndpoints().queries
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
  return requireBasesEndpoints().queries
    .create_base_item({ path, view: view ?? null })
    .then(expectSuccess);
}
