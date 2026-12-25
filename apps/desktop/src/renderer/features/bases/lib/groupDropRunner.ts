/** Runs a resolved Bases group drop (property edit or folder move) (ADR-0151). */
import { basename, joinPath, normalizePath } from "@workspace/utils/pure";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints, getViewServices } from "@workspace/views";
import { resolveGroupDrop } from "./rowDrag";
import type { PropertyEditorActions } from "./propertyEditorTypes";
import type { BaseCellValue, BaseResult } from "../types";

export interface RunGroupDropOptions {
  readonly result: BaseResult | null;
  readonly rowId: string;
  readonly groupValue: BaseCellValue | null;
  readonly propertyEditor: PropertyEditorActions;
  readonly setNotice: (message: string | null) => void;
  readonly refresh: () => Promise<void>;
}

export function runGroupDrop(options: RunGroupDropOptions): void {
  const { result, rowId, groupValue, propertyEditor, setNotice, refresh } =
    options;
  const groupByProp = result?.view_state.group_by?.property ?? null;
  const editable = new Set(
    (result?.properties ?? [])
      .filter((descriptor) => descriptor.editable)
      .map((d) => d.id),
  );
  const action = resolveGroupDrop(
    groupByProp,
    rowId,
    groupValue,
    groupByProp ? editable.has(groupByProp) : false,
  );
  if (!action) return;
  if (action.kind === "notice") {
    setNotice(action.message);
    return;
  }
  if (action.kind === "move-to-folder") {
    const destination = normalizePath(
      joinPath(action.folderValue, basename(action.path)),
    );
    if (destination === normalizePath(action.path)) return;
    const applyMove = async () => {
      await (getViewServices()?.endpoints ?? getViewEndpoints()).queries
        .move_paths({
          source_paths: [action.path],
          destination_rel_path: action.folderValue || null,
        })
        .then(expectSuccess);
      return [{ from: action.path, to: destination }];
    };
    const runPathMove = getViewServices()?.runPathMove;
    const moved = runPathMove ? runPathMove(applyMove) : applyMove();
    void moved
      .then(() => refresh())
      .catch((err: unknown) => setNotice(String(err)));
    return;
  }
  void propertyEditor.apply({
    propertyId: action.propertyId,
    rowKeys: [action.rowId],
    edit: action.edit,
  });
}
