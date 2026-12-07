import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import {
  expectSuccess,
  queries,
  type SendOutcome,
} from "@workspace/platform";
import type {
  BaseCellValue,
  BaseResult,
  ExtendedBaseConfigPatch,
  SaveBaseResult,
} from "../types";

let openCreated: ((path: string) => Promise<unknown>) | null = null;

/** The shell supplies the opener, keeping the feature independent of `shared/`. */
export function setBaseOpener(
  opener: (path: string) => Promise<unknown>,
): void {
  openCreated = opener;
}

export function openBasePath(path: string): Promise<unknown> | undefined {
  return openCreated?.(path);
}

export interface RunBaseWindowArgs {
  path: string;
  view: string | null;
  offset: number;
  count: number;
  search: string | null;
}

export interface PatchBaseAndQueryArgs {
  path: string;
  patch: ExtendedBaseConfigPatch;
  count?: number | null;
  search?: string | null;
}

export type PropertyMutationOp =
  | { op: "set"; value: BaseCellValue }
  | { op: "listAdd"; item: BaseCellValue }
  | { op: "listRemove"; item: BaseCellValue }
  | { op: "clear" };

export interface NotePropertyMutation {
  path: string;
  property: string;
  op: PropertyMutationOp;
}

export interface MutateBasePropertiesArgs {
  mutations: NotePropertyMutation[];
}

export interface PropertyUndoPayload {
  path: string;
  key: string;
  previousValue?: BaseCellValue | null;
  newValue?: BaseCellValue | null;
}

export interface BodyTagsReadOnlyNote {
  path: string;
  tags: string[];
}

export interface MutateBasePropertiesResult {
  applied: number;
  undoEntries: PropertyUndoPayload[];
  bodyTagsReadOnly: BodyTagsReadOnlyNote[];
}

type DynamicQueryFn<TArgs, TResult> = (
  args: TArgs,
) => Promise<SendOutcome<TResult>>;

function dynamicQuery<TArgs, TResult>(
  name: string,
): DynamicQueryFn<TArgs, TResult> | undefined {
  const table = queries as unknown as Record<string, unknown>;
  const fn = table[name];
  return typeof fn === "function"
    ? (fn as DynamicQueryFn<TArgs, TResult>)
    : undefined;
}

/**
 * Typed wrapper for `run_base_window` (registered in #326), falling back to
 * `run_base` until the endpoint table is regenerated.
 */
export async function runBaseWindow(
  args: RunBaseWindowArgs,
): Promise<BaseResult> {
  const fn = dynamicQuery<RunBaseWindowArgs, BaseResult>("run_base_window");
  if (fn) {
    return fn(args).then(expectSuccess);
  }
  const effectiveCount = Math.max(1, args.count);
  const page = Math.floor(Math.max(0, args.offset) / effectiveCount);
  return queries
    .run_base({
      path: args.path,
      view: args.view,
      page,
      page_size: effectiveCount,
      search: args.search,
    })
    .then(expectSuccess);
}

/**
 * Typed wrapper for `patch_base_and_query` (registered in #326), falling back
 * to `patch_base` until the endpoint table is regenerated.
 */
export async function patchBaseAndQuery(
  args: PatchBaseAndQueryArgs,
): Promise<[SaveBaseResult, BaseResult | null]> {
  const fn = dynamicQuery<
    PatchBaseAndQueryArgs,
    [SaveBaseResult, BaseResult | null]
  >("patch_base_and_query");
  if (fn) {
    return fn(args).then(expectSuccess);
  }
  const saved = await queries
    .patch_base({ path: args.path, patch: args.patch })
    .then(expectSuccess);
  return [saved, null];
}

/**
 * Typed wrapper for `mutate_base_properties` (registered in #326).
 */
export async function mutateBaseProperties(
  args: MutateBasePropertiesArgs,
): Promise<MutateBasePropertiesResult> {
  const fn = dynamicQuery<MutateBasePropertiesArgs, MutateBasePropertiesResult>(
    "mutate_base_properties",
  );
  if (!fn) {
    throw new Error("mutate_base_properties endpoint is not registered");
  }
  return fn(args).then(expectSuccess);
}

/** Registers `bases:create` declaratively. Called from `app-shell/contributions.ts`. */
export function basesCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("bases:create", {
      available: () => true,
      action: async () => {
        const created = await queries
          .create_base({ parent: null })
          .then(expectSuccess);
        await openCreated?.(created.path);
      },
    }),
  ];
}
