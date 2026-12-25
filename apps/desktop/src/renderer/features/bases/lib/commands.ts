import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { requireBasesEndpoints } from "./basesHost";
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
  /** Revision the patch expects on disk; omitted keeps the legacy blind write. */
  expected_rev?: string;
}

export type PropertyMutationOp =
  | { op: "set"; value: BaseCellValue }
  | { op: "listAdd"; item: BaseCellValue }
  | { op: "listRemove"; item: BaseCellValue }
  | { op: "clear" };

export type PropertyTarget = "frontmatter" | "inlineBody" | "inlineTask";

export interface NotePropertyMutation {
  path: string;
  /** Row identity (`path#line` for task rows); defaults to `path`. */
  rowId?: string | null;
  /** Task-row stale-line guard. */
  expectedLine?: string | null;
  property: string;
  op: PropertyMutationOp;
  /** Optional write-surface replay hint for undo/redo. */
  target?: PropertyTarget | null;
}

export interface MutateBasePropertiesArgs {
  mutations: NotePropertyMutation[];
}

export interface PropertyUndoPayload {
  path: string;
  /** Row the edit belongs to (`path#line` for task rows); absent for files. */
  rowId?: string;
  expectedLine?: string;
  /** Surface the edit wrote; replay hint for undo/redo. */
  target?: PropertyTarget;
  key: string;
  previousValue?: BaseCellValue | null;
  newValue?: BaseCellValue | null;
}

export interface BodyTagsReadOnlyNote {
  path: string;
  tags: string[];
}

type MutateBasePropertiesOutcome = Awaited<
  ReturnType<EndpointTables["queries"]["mutate_base_properties"]>
>;

export type PropertyMutationSkipCode = Extract<
  MutateBasePropertiesOutcome,
  { ok: true }
>["value"]["skipped"][number]["code"];

export interface PropertyMutationSkip {
  path: string;
  rowId: string;
  property: string;
  code: PropertyMutationSkipCode;
  message: string;
}

export interface MutateBasePropertiesResult {
  applied: number;
  undoEntries: PropertyUndoPayload[];
  bodyTagsReadOnly: BodyTagsReadOnlyNote[];
  skipped: PropertyMutationSkip[];
}

export function runBaseWindow(args: RunBaseWindowArgs): Promise<BaseResult> {
  return requireBasesEndpoints().queries.run_base_window(args).then(expectSuccess);
}

export async function patchBaseAndQuery(
  args: PatchBaseAndQueryArgs,
): Promise<[SaveBaseResult, BaseResult | null]> {
  const { saved, result } = await requireBasesEndpoints()
    .queries.patch_base_and_query(args)
    .then(expectSuccess);
  return [saved, result ?? null];
}

export function mutateBaseProperties(
  args: MutateBasePropertiesArgs,
): Promise<MutateBasePropertiesResult> {
  return requireBasesEndpoints()
    .queries.mutate_base_properties(args)
    .then(expectSuccess);
}

/** Registers `bases:create` declaratively. Called from `app-shell/contributions.ts`. */
export function basesCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("bases:create", {
      available: () => true,
      action: async () => {
        const created = await requireBasesEndpoints().queries
          .create_base({ parent: null })
          .then(expectSuccess);
        await openCreated?.(created.path);
      },
    }),
  ];
}
