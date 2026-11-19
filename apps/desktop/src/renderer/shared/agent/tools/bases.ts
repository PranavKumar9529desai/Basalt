import { invoke } from "@workspace/platform";
import type { BaseResult } from "../../../features/bases/types";

/** Agent probe for Bases: one page of a `.base` query, or a config patch. */
export function basesState(args: {
  path: string;
  view?: string;
  page?: number;
  pageSize?: number;
}): Promise<BaseResult> {
  return invoke<BaseResult>("run_base", {
    path: args.path,
    view: args.view ?? null,
    page: args.page ?? 0,
    pageSize: args.pageSize ?? 50,
  });
}

export function basesPatch(args: {
  path: string;
  patch: Record<string, unknown>;
}): Promise<unknown> {
  return invoke("patch_base", { path: args.path, patch: args.patch });
}
