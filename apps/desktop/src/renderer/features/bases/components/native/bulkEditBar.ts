/**
 * Native Bases bulk property editor for selected table rows (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaSelect,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type {
  PropertyApplyRequest,
  PropertyApplyRefusalCode,
  PropertyApplyResult,
  PropertyEdit,
  PropertyRowEdit,
  ValueOptionsRequest,
} from "../../lib/propertyEditorController";
import { parsePropertyInput } from "../../lib/formatCell";
import { rowKey as rowKeyOf } from "../../lib/rowIdentity";
import { createBulkValueControl } from "./bulkValueControl";
import { resolveBulkEditState } from "./bulkEditResolution";
import {
  DONE_STATUS,
  rowLabel,
  shiftedDateValue,
  summaryFor,
  type BulkEditOpKind,
  type BulkRefusal,
  type BulkReport,
} from "../../lib/bulkEditModel";
import { fetchVaultTagValues, type ValueOptions } from "../../lib/valueOptions";
import type { BaseColumn, BaseRow } from "../../types";
import { bindInputChangeFallback } from "./inputBridge";

export type { BulkEditOpKind } from "../../lib/bulkEditModel";
export interface NativeBulkEditBarOptions {
  readonly selectedRowKeys: readonly string[];
  readonly rows: readonly BaseRow[];
  readonly columns: readonly BaseColumn[];
  readonly disabled?: boolean;
  readonly apply: (args: PropertyApplyRequest) => Promise<PropertyApplyResult>;
  readonly optionsFor: (request: ValueOptionsRequest) => ValueOptions;
  readonly onClearSelection: () => void;
  readonly onNotice?: (message: string | null) => void;
}
export interface NativeBulkEditBarHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  update(next: NativeBulkEditBarOptions): void;
  destroy(): void;
}
export function mountBulkEditBar(
  initial: NativeBulkEditBarOptions,
): NativeBulkEditBarHandle {
  const disposables = new DisposableStore();
  let current = { ...initial };
  let propertyId = "";
  let opKind: BulkEditOpKind = "set";
  let valueDraft = "";
  let daysDraft = "1";
  let report: BulkReport | null = null;
  let applying = false;
  let vaultTags: string[] = [];
  let tagTimer: ReturnType<typeof setTimeout> | null = null;
  let tagSeq = 0;
  let scheduledTagKey: string | null = null;
  let disposed = false;

  const section = document.createElement("section");
  section.setAttribute("aria-label", "Bulk property edit");
  section.className =
    "flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5";

  const selectedCount = document.createElement("span");
  selectedCount.className =
    "sat-type-label tabular-nums text-[var(--sat-text-primary)]";

  const propertySelect = mountVanillaSelect({
    ariaLabel: "Bulk edit property",
    triggerClassName:
      "h-6 w-36 cursor-pointer rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)]",
    items: [],
    onValueChange: (next) => {
      if (!next) return;
      propertyId = next;
      sync();
    },
  });
  const opSelect = mountVanillaSelect({
    ariaLabel: "Bulk edit operation",
    triggerClassName:
      "h-6 w-28 cursor-pointer rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)]",
    items: [],
    onValueChange: (next) => {
      if (!next) return;
      opKind = next as BulkEditOpKind;
      sync();
    },
  });
  const daysInput = mountVanillaInput({
    type: "number",
    value: daysDraft,
    ariaLabel: "Bulk edit days",
    className:
      "h-6 w-16 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact tabular-nums text-[var(--sat-text-primary)] outline-none",
    onValueChange: (next) => {
      if (daysDraft === next) return;
      daysDraft = next;
      daysInput.update({ value: next });
      syncButtons();
    },
  });
  const daysInputEl = daysInput.element as HTMLInputElement;
  bindInputChangeFallback(
    daysInputEl,
    () => daysDraft,
    (next) => {
      daysDraft = next;
      daysInput.update({ value: next });
      syncButtons();
    },
    disposables,
  );
  disposables.addEventListener(daysInputEl, "keydown", (event) => {
    if ((event as KeyboardEvent).key === "Enter") {
      event.preventDefault();
      void handleApply();
    }
  });

  const valueHost = document.createElement("span");
  valueHost.className = "contents";

  const applyButton = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border border-[var(--sat-accent-fill)]/25 bg-[var(--sat-accent-fill)]/12 px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-accent-fill)]/20 disabled:opacity-50",
    onClick: () => void handleApply(),
  });
  applyButton.element.textContent = "Apply";

  const markDoneButton = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)] disabled:opacity-50",
    onClick: () => void handleMarkDone(),
  });
  markDoneButton.element.textContent = "Mark done";

  const clearButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear bulk selection",
    className:
      "ml-auto inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => current.onClearSelection(),
  });
  const clearIcon = createIconSvg("x", { size: 12 });
  if (clearIcon) clearButton.element.appendChild(clearIcon);
  const clearLabel = document.createElement("span");
  clearLabel.textContent = "Clear";
  clearButton.element.appendChild(clearLabel);

  const reportOutput = document.createElement("output");
  reportOutput.setAttribute("aria-label", "Bulk edit result");
  reportOutput.className =
    "flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 sat-type-compact";
  reportOutput.hidden = true;

  section.append(
    selectedCount,
    propertySelect.trigger,
    opSelect.trigger,
    daysInputEl,
    valueHost,
    applyButton.element,
    markDoneButton.element,
    clearButton.element,
    reportOutput,
  );

  disposables.add(() => propertySelect.destroy());
  disposables.add(() => opSelect.destroy());
  disposables.add(() => daysInput.destroy());
  disposables.add(() => applyButton.destroy());
  disposables.add(() => markDoneButton.destroy());
  disposables.add(() => clearButton.destroy());
  disposables.add(() => {
    if (tagTimer) clearTimeout(tagTimer);
    tagTimer = null;
    tagSeq += 1;
    valueControl.destroy();
  });

  const resolveState = () =>
    resolveBulkEditState({
      selectedRowKeys: current.selectedRowKeys,
      rows: current.rows,
      columns: current.columns,
      propertyId,
      opKind,
      vaultTags,
      optionsFor: current.optionsFor,
    });
  const eligibleKeys = () => resolveState().eligible;

  const renderReport = () => {
    if (!report) {
      reportOutput.hidden = true;
      reportOutput.replaceChildren();
      return;
    }
    reportOutput.hidden = false;
    reportOutput.replaceChildren();
    const summary = document.createElement("span");
    summary.className =
      report.refused.length > 0
        ? "text-[var(--sat-state-warning)]"
        : "text-[var(--sat-text-secondary)]";
    summary.textContent = summaryFor(
      report.appliedCount,
      report.totalCount,
      report.refused,
    );
    reportOutput.appendChild(summary);
    for (const entry of report.refused) {
      const refused = document.createElement("span");
      refused.className = "text-[var(--sat-state-warning)]";
      refused.textContent = `${rowLabel(entry.rowKey)}: ${entry.message}`;
      reportOutput.appendChild(refused);
    }
  };

  const syncTagLookup = (isTagProperty: boolean, needsValue: boolean) => {
    const tagKey = isTagProperty && needsValue ? valueDraft : null;
    if (tagKey === scheduledTagKey) return;
    scheduledTagKey = tagKey;
    if (tagTimer) clearTimeout(tagTimer);
    tagTimer = null;
    if (tagKey === null) {
      tagSeq += 1;
      vaultTags = [];
      return;
    }
    tagSeq += 1;
    const seq = tagSeq;
    tagTimer = setTimeout(() => {
      tagTimer = null;
      void fetchVaultTagValues(tagKey).then((values) => {
        if (disposed || seq !== tagSeq) return;
        vaultTags = values;
        sync();
      });
    }, 200);
  };

  const syncButtons = () => {
    const state = resolveState();
    if (!state.activeCol) return;
    const needsValue =
      state.effectiveOp === "set" ||
      state.effectiveOp === "add" ||
      state.effectiveOp === "remove";
    const canApply =
      !current.disabled &&
      !applying &&
      (state.effectiveOp === "clear" ||
        (state.effectiveOp === "shiftDue" &&
          Number.isFinite(Number.parseInt(daysDraft.trim(), 10))) ||
        (needsValue && valueDraft.trim() !== ""));
    applyButton.update({ disabled: !canApply });
    markDoneButton.update({ disabled: Boolean(current.disabled) || applying });
    clearButton.update({ disabled: false });
  };

  const valueControl = createBulkValueControl({
    host: valueHost,
    getState: () => {
      const state = resolveState();
      if (!state.activeCol) return null;
      return {
        activeCol: state.activeCol,
        propType: state.propType,
        effectiveOp: state.effectiveOp,
        valueOptions: state.valueOptions,
      };
    },
    getDraft: () => valueDraft,
    setDraft: (next) => {
      valueDraft = next;
    },
    onDraftChange: (next) => {
      valueDraft = next;
      const live = resolveState();
      syncTagLookup(live.isTagProperty, true);
      syncButtons();
    },
    onEnter: () => void handleApply(),
    onDateBlur: () => syncButtons(),
  });

  const sync = () => {
    if (disposed) return;
    const state = resolveState();
    if (state.eligible.length === 0 || !state.activeCol) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    selectedCount.textContent = `${state.eligible.length} selected`;

    propertySelect.update({
      value: state.activeColId,
      items: state.cols.map((col) => ({ value: col.id, label: col.name })),
    });
    const opItems = [{ value: "set", label: "Set" }];
    if (state.isListProp) {
      opItems.push({ value: "add", label: "Add item" });
      opItems.push({ value: "remove", label: "Remove item" });
    }
    if (state.isDateProp) {
      opItems.push({ value: "shiftDue", label: "Shift due date" });
    }
    opItems.push({ value: "clear", label: "Clear" });
    opSelect.update({
      value: state.effectiveOp,
      items: opItems,
    });

    daysInputEl.hidden = state.effectiveOp !== "shiftDue";
    if (daysInputEl.value !== daysDraft) daysInput.update({ value: daysDraft });

    const needsValue =
      state.effectiveOp === "set" ||
      state.effectiveOp === "add" ||
      state.effectiveOp === "remove";
    syncTagLookup(state.isTagProperty, needsValue);
    valueControl.sync();
    syncButtons();
    renderReport();
  };

  const runApply = async (
    request: PropertyApplyRequest,
  ): Promise<
    | { appliedKeys: string[]; refused: BulkRefusal[] }
    | undefined
  > => {
    if (applying) return undefined;
    applying = true;
    syncButtons();
    const appliedKeys: string[] = [];
    const refused: BulkRefusal[] = [];
    const requestKeys =
      "edits" in request
        ? request.edits.map((entry) => entry.rowKey)
        : request.rowKeys;
    try {
      const result = await current.apply(request);
      appliedKeys.push(...result.applied);
      refused.push(...result.rejected);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      for (const key of requestKeys) {
        refused.push({ rowKey: key, code: "transport", message });
      }
    } finally {
      applying = false;
      syncButtons();
    }
    return { appliedKeys, refused };
  };

  const complete = (
    outcome:
      | { appliedKeys: string[]; refused: BulkRefusal[] }
      | undefined,
    preRefused: readonly BulkRefusal[] = [],
  ) => {
    if (!outcome) return;
    const eligible = eligibleKeys();
    const refused = [...preRefused, ...outcome.refused];
    const appliedCount = outcome.appliedKeys.length;
    if (refused.length > 0) {
      report = {
        appliedCount,
        totalCount: eligible.length,
        refused,
      };
      current.onNotice?.(summaryFor(appliedCount, eligible.length, refused));
    } else {
      report = null;
      current.onNotice?.(null);
      if (appliedCount === eligible.length && eligible.length > 0) {
        current.onClearSelection();
      }
    }
    renderReport();
  };

  const handleMarkDone = async () => {
    const outcome = await runApply({
      propertyId: "status",
      rowKeys: eligibleKeys(),
      edit: { kind: "set", value: { type: "text", value: DONE_STATUS } },
    });
    complete(outcome);
  };

  const handleShiftDue = async () => {
    const state = resolveState();
    if (!state.activeCol) return;
    const days = Number.parseInt(daysDraft.trim(), 10);
    if (!Number.isFinite(days)) return;
    const eligible = state.eligible;
    const preRefused: BulkRefusal[] = [];
    const refuseKey = (
      key: string,
      code: PropertyApplyRefusalCode,
      message: string,
    ) => preRefused.push({ rowKey: key, code, message });
    const edits: PropertyRowEdit[] = [];
    for (const key of eligible) {
      const row = current.rows.find((candidate) => rowKeyOf(candidate) === key);
      if (!row) {
        refuseKey(
          key,
          "unknown-row",
          `${rowLabel(key)} is no longer in the current rows.`,
        );
        continue;
      }
      const shifted = shiftedDateValue(row.cells[state.activeColId], days);
      if (!shifted) {
        refuseKey(
          key,
          "no-due-date",
          `${rowLabel(key)} has no due date to shift.`,
        );
        continue;
      }
      edits.push({
        rowKey: key,
        edit: { kind: "set", value: shifted } as PropertyEdit,
      });
    }
    const outcome =
      edits.length > 0
        ? await runApply({ propertyId: state.activeColId, edits })
        : { appliedKeys: [], refused: [] };
    complete(outcome, preRefused);
  };

  const handleApply = async () => {
    const state = resolveState();
    if (!state.activeCol) return;
    if (state.effectiveOp === "shiftDue") {
      await handleShiftDue();
      return;
    }
    let edit: PropertyEdit;
    if (state.effectiveOp === "clear") {
      edit = { kind: "clear" };
    } else if (state.effectiveOp === "add" || state.effectiveOp === "remove") {
      edit = {
        kind: state.effectiveOp,
        value: { type: "text", value: valueDraft.trim().replace(/^#/, "") },
      };
    } else {
      edit = {
        kind: "set",
        value: parsePropertyInput(state.propType, valueDraft),
      };
    }
    const outcome = await runApply({
      propertyId: state.activeColId,
      rowKeys: state.eligible,
      edit,
    });
    complete(outcome);
  };

  sync();

  return {
    element: section,
    disposables,
    update(next) {
      current = { ...next };
      sync();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      disposables.dispose();
      section.remove();
    },
  };
}
