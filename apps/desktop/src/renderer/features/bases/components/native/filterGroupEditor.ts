/**
 * Recursive native filter group/rule/expression editor for the Bases
 * proof-slice filter builder (T38 / #637, ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaMenu,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { DisposableStore, ReadonlySignal } from "@workspace/utils/pure";
import {
  CONJUNCTION_OPTIONS,
  appendFilterNode,
  collectAvailableProperties,
  compileFilterRule,
  formatPropertyLabel,
  operatorsForKind,
  parseFilterLeaf,
  propertyKind,
  setFilterGroupConjunction,
  updateFilterNode,
  validateFilterExpression,
} from "../../lib/table";
import type { BaseResult, FilterGroupNode, FilterNode } from "../../types";
import { mountFilterValueInput } from "./filterValueInput";

function nextLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-native-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-native-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface RenderFilterGroupArgs {
  readonly store: DisposableStore;
  readonly group: FilterGroupNode;
  readonly scope: "global" | "view";
  readonly isRoot: boolean;
  readonly result: BaseResult | null;
  readonly container?: HTMLElement;
  readonly listFolders?: () => string[];
  readonly getLatestRoot: (scope: "global" | "view") => FilterGroupNode;
  readonly applyPatch: (
    scope: "global" | "view",
    nextGroup: FilterGroupNode,
    debounce: boolean,
  ) => void;
  readonly rerender: () => void;
  readonly onRemoveGroup?: () => void;
}

export function renderFilterGroupEditor(
  args: RenderFilterGroupArgs,
): HTMLDivElement {
  const {
    store,
    group,
    scope,
    isRoot,
    result,
    container,
    listFolders,
    getLatestRoot,
    applyPatch,
    rerender,
    onRemoveGroup,
  } = args;
  const availableProps = collectAvailableProperties(result);

  const groupEl = document.createElement("div");
  groupEl.className = isRoot
    ? "flex flex-col gap-1.5"
    : "flex flex-col gap-1.5 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-2";

  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-1";
  const conjunctionLabel =
    CONJUNCTION_OPTIONS.find((opt) => opt.value === group.conjunction)?.label ??
    "All the following are true";

  const conjMenu = mountVanillaMenu({
    ariaLabel: "Filter conjunction",
    container,
    triggerClassName:
      "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
    items: CONJUNCTION_OPTIONS.map((opt) => ({
      value: opt.value,
      label: opt.label,
    })),
    onAction: (nextConj) => {
      applyPatch(
        scope,
        setFilterGroupConjunction(
          getLatestRoot(scope),
          group.id,
          nextConj as FilterGroupNode["conjunction"],
        ),
        false,
      );
      rerender();
    },
  });
  const conjSpan = document.createElement("span");
  conjSpan.textContent = conjunctionLabel;
  const chev = createIconSvg("chevron-down", { size: 12 });
  conjMenu.trigger!.append(conjSpan);
  if (chev) conjMenu.trigger!.append(chev);
  store.add(() => conjMenu.destroy());
  header.appendChild(conjMenu.trigger!);

  if (!isRoot && onRemoveGroup) {
    const rmBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Remove filter group",
      className:
        "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: onRemoveGroup,
    });
    const icon = createIconSvg("close", { size: 12 });
    if (icon) rmBtn.element.appendChild(icon);
    store.add(() => rmBtn.destroy());
    header.appendChild(rmBtn.element);
  }
  groupEl.appendChild(header);

  group.items.forEach((node: FilterNode, nodeIndex: number) => {
    if (node.kind === "group") {
      groupEl.appendChild(
        renderFilterGroupEditor({
          ...args,
          group: node,
          isRoot: false,
          onRemoveGroup: () => {
            applyPatch(
              scope,
              updateFilterNode(getLatestRoot(scope), node.id, () => null),
              false,
            );
            rerender();
          },
        }),
      );
      return;
    }

    if (node.kind === "expr") {
      const wrap = document.createElement("div");
      wrap.className = "flex flex-col gap-0.5";
      const row = document.createElement("div");
      row.className = "flex items-center gap-1";

      const errEl = document.createElement("span");
      errEl.className = "sat-type-micro text-[var(--sat-state-danger)]";
      const initialErr = validateFilterExpression(node.expression);
      errEl.textContent = initialErr ?? "";
      errEl.hidden = !initialErr;

      const exprInput = mountVanillaInput({
        ariaLabel: `Filter expression ${nodeIndex + 1}`,
        value: node.expression,
        className:
          "h-7 flex-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)]",
        attributes: { placeholder: 'status == "done"' },
        onValueChange: (expr) => {
          exprInput.update({ value: expr });
          const err = validateFilterExpression(expr);
          errEl.textContent = err ?? "";
          errEl.hidden = !err;
          applyPatch(
            scope,
            updateFilterNode(getLatestRoot(scope), node.id, () => ({
              ...node,
              expression: expr,
            })),
            true,
          );
        },
      });
      store.add(() => exprInput.destroy());

      const toRuleBtn = mountVanillaButton({
        type: "button",
        ariaLabel: `Switch filter expression ${nodeIndex + 1} to structured rule`,
        className:
          "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]",
        onClick: () => {
          applyPatch(
            scope,
            updateFilterNode(getLatestRoot(scope), node.id, () =>
              parseFilterLeaf(node.expression),
            ),
            false,
          );
          rerender();
        },
      });
      const codeIcon = createIconSvg("code", { size: 12 });
      if (codeIcon) toRuleBtn.element.appendChild(codeIcon);
      store.add(() => toRuleBtn.destroy());

      const rmBtn = mountVanillaButton({
        type: "button",
        ariaLabel: node.expression.trim()
          ? `Remove filter expression "${node.expression}"`
          : `Remove filter expression ${nodeIndex + 1}`,
        className:
          "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          applyPatch(
            scope,
            updateFilterNode(getLatestRoot(scope), node.id, () => null),
            false,
          );
          rerender();
        },
      });
      const closeIcon = createIconSvg("close", { size: 12 });
      if (closeIcon) rmBtn.element.appendChild(closeIcon);
      store.add(() => rmBtn.destroy());

      row.append(exprInput.element, toRuleBtn.element, rmBtn.element);
      wrap.append(row, errEl);
      groupEl.appendChild(wrap);
      return;
    }

    const row = document.createElement("div");
    row.className = "flex items-center gap-1";
    row.dataset.filterRuleId = node.id;

    const ops = operatorsForKind(
      node.property,
      propertyKind(result, node.property),
    );
    const activeOp = ops.find((op) => op.id === node.operator) ?? ops[0];

    const propMenu = mountVanillaMenu({
      ariaLabel: `Filter property ${nodeIndex + 1}`,
      container,
      triggerClassName:
        "inline-flex h-6 max-w-32 cursor-pointer items-center truncate rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
      items: availableProps.map((prop) => ({
        value: prop,
        label: formatPropertyLabel(prop, result),
      })),
      onAction: (nextProp) => {
        const nextOps = operatorsForKind(
          nextProp,
          propertyKind(result, nextProp),
        );
        const nextOp = nextOps.some((o) => o.id === node.operator)
          ? node.operator
          : (nextOps[0]?.id ?? "==");
        applyPatch(
          scope,
          updateFilterNode(getLatestRoot(scope), node.id, () => ({
            ...node,
            property: nextProp,
            operator: nextOp,
          })),
          false,
        );
        rerender();
      },
    });
    propMenu.trigger!.textContent = formatPropertyLabel(node.property, result);
    store.add(() => propMenu.destroy());

    const opMenu = mountVanillaMenu({
      ariaLabel: `Filter operator ${nodeIndex + 1}`,
      container,
      triggerClassName:
        "inline-flex h-6 cursor-pointer items-center rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
      items: ops.map((op) => ({ value: op.id, label: op.label })),
      onAction: (nextOp) => {
        applyPatch(
          scope,
          updateFilterNode(getLatestRoot(scope), node.id, () => ({
            ...node,
            operator: nextOp,
          })),
          false,
        );
        rerender();
      },
    });
    opMenu.trigger!.textContent = activeOp?.label ?? node.operator;
    store.add(() => opMenu.destroy());

    row.append(propMenu.trigger!, opMenu.trigger!);

    if (activeOp?.needsValue !== false) {
      const valueInput = mountFilterValueInput({
        property: node.property,
        operator: node.operator,
        value: node.value,
        result,
        listFolders,
        onChange: (val) => {
          applyPatch(
            scope,
            updateFilterNode(getLatestRoot(scope), node.id, () => ({
              ...node,
              value: val,
            })),
            true,
          );
        },
        onCommit: (val) => {
          applyPatch(
            scope,
            updateFilterNode(getLatestRoot(scope), node.id, () => ({
              ...node,
              value: val,
            })),
            false,
          );
        },
      });
      store.add(() => valueInput.destroy());
      row.appendChild(valueInput.element);
    }

    const toExprBtn = mountVanillaButton({
      type: "button",
      ariaLabel: `Toggle expression mode for filter ${nodeIndex + 1}`,
      className:
        "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        applyPatch(
          scope,
          updateFilterNode(getLatestRoot(scope), node.id, () => ({
            id: node.id,
            kind: "expr",
            expression: compileFilterRule(
              node.property,
              node.operator,
              node.value,
            ),
          })),
          false,
        );
        rerender();
      },
    });
    const codeIcon = createIconSvg("code", { size: 12 });
    if (codeIcon) toExprBtn.element.appendChild(codeIcon);
    store.add(() => toExprBtn.destroy());

    const rmBtn = mountVanillaButton({
      type: "button",
      ariaLabel: `Remove filter ${node.property} ${node.operator}`,
      className:
        "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        applyPatch(
          scope,
          updateFilterNode(getLatestRoot(scope), node.id, () => null),
          false,
        );
        rerender();
      },
    });
    const closeIcon = createIconSvg("close", { size: 12 });
    if (closeIcon) rmBtn.element.appendChild(closeIcon);
    store.add(() => rmBtn.destroy());

    row.append(toExprBtn.element, rmBtn.element);
    groupEl.appendChild(row);
  });

  const footer = document.createElement("div");
  footer.className = "flex items-center gap-1 pt-0.5";

  const addRuleBtn = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      const prop = availableProps[0] ?? "file.name";
      const op =
        operatorsForKind(prop, propertyKind(result, prop))[0]?.id ?? "==";
      applyPatch(
        scope,
        appendFilterNode(getLatestRoot(scope), group.id, {
          id: nextLocalId("rule"),
          kind: "rule",
          property: prop,
          operator: op,
          value: "",
        }),
        false,
      );
      rerender();
    },
  });
  const plus1 = createIconSvg("plus", { size: 12 });
  if (plus1) addRuleBtn.element.appendChild(plus1);
  const addLabel = document.createElement("span");
  addLabel.textContent = "Add filter";
  addRuleBtn.element.appendChild(addLabel);
  store.add(() => addRuleBtn.destroy());

  const addGroupBtn = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      applyPatch(
        scope,
        appendFilterNode(getLatestRoot(scope), group.id, {
          id: nextLocalId("grp"),
          kind: "group",
          conjunction: "and",
          items: [],
        }),
        false,
      );
      rerender();
    },
  });
  const plus2 = createIconSvg("plus", { size: 12 });
  if (plus2) addGroupBtn.element.appendChild(plus2);
  const grpLabel = document.createElement("span");
  grpLabel.textContent = "Add filter group";
  addGroupBtn.element.appendChild(grpLabel);
  store.add(() => addGroupBtn.destroy());

  footer.append(addRuleBtn.element, addGroupBtn.element);
  groupEl.appendChild(footer);
  return groupEl;
}

export type FilterResultSignal = ReadonlySignal<BaseResult | null>;
