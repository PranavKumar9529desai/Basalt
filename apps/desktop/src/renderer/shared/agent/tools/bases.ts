import { commandService } from "@workspace/commands";
import {
  expectSuccess,
  queries,
  type BaseConfigPatch,
  type BaseResult,
} from "@workspace/platform";

/** Agent probe for Bases: one page of a `.base` query, or a config patch. */
export function basesState(args: {
  path: string;
  view?: string;
  page?: number;
  pageSize?: number;
  search?: string;
}): Promise<BaseResult> {
  return queries
    .run_base({
      path: args.path,
      view: args.view ?? null,
      page: args.page ?? 0,
      page_size: args.pageSize ?? 50,
      search: args.search ?? null,
    })
    .then(expectSuccess);
}

/** Execute the registered `bases:create` command exactly as the palette does. */
export function basesCreate(): { executed: boolean } {
  return { executed: commandService.execute("bases:create") };
}

export function basesPatch(args: {
  path: string;
  patch: BaseConfigPatch;
}): Promise<unknown> {
  return queries
    .patch_base({ path: args.path, patch: args.patch })
    .then(expectSuccess);
}
