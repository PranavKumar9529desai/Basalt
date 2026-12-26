/**
 * Native imperative graph settings inspector (ADR-0151).
 * Composes Filters, Groups, Display, and Forces accordion sections over the
 * signal-based `GraphLeafStateController`.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaSegmentedControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { readThemeColors } from "../lib/themeColors";
import type {
  GraphControlsData,
  GraphLeafStateController,
} from "../store/graphLeafState";
import type { GraphColorGroup, GraphLayoutMode } from "../types";
import {
  createColorGroupRow,
  createSection,
  createSliderRow,
  createToggleRow,
  type ColorGroupRowHandle,
} from "./graphControlsRows";

export interface NativeGraphControls {
  readonly element: HTMLDivElement;
  destroy(): void;
}

export interface GraphControlsOptions {
  readonly state: GraphLeafStateController;
  readonly onAnimate: () => void;
}

const INPUT_CLASS =
  "h-7 w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)]";

const FULL_BTN_CLASS =
  "inline-flex h-7 w-full items-center justify-center gap-1 rounded-[var(--sat-radius-md)] sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer";

function nextGroupColor(count: number): string {
  const series = readThemeColors().series;
  const rgb = series[count % series.length] ?? [0.53, 0.53, 0.53];
  const hex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
}

export function mountGraphControls(
  options: GraphControlsOptions,
): NativeGraphControls {
  const { state, onAnimate } = options;
  const disposables = new DisposableStore();
  const initial = state.getState();

  const root = document.createElement("div");
  root.setAttribute("data-graph-controls", "");
  root.className =
    "absolute top-12 right-3 z-40 w-60 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/95 backdrop-blur-sm shadow-[var(--sat-shadow-md)]";

  const filtersSection = createSection("filters", "Filters", true);
  const searchInput = mountVanillaInput({
    ariaLabel: "Search files",
    value: initial.query,
    className: `${INPUT_CLASS} mb-2`,
    attributes: { placeholder: "Search files…" },
    onValueChange: (value) => state.setQuery(value),
  });
  const tagsRow = createToggleRow("Tags", initial.showTags, (next) =>
    state.setShowTags(next),
  );
  const attachRow = createToggleRow("Attachments", initial.showAttach, (next) =>
    state.setShowAttach(next),
  );
  const existingOnlyRow = createToggleRow(
    "Existing files only",
    !initial.hideUnresolved,
    (next) => state.setHideUnresolved(!next),
  );
  const orphansRow = createToggleRow("Orphans", initial.showOrphans, (next) =>
    state.setShowOrphans(next),
  );

  const localWrap = document.createElement("div");
  localWrap.className = "mt-2 border-t border-[var(--sat-layout-border)] pt-2";
  localWrap.hidden = !initial.local;

  const depthRow = createSliderRow(disposables, {
    label: "Depth",
    value: initial.localDepth,
    min: 1,
    max: 5,
    step: 1,
    onChange: (next) => state.setLocalDepth(next),
  });
  const forelinksRow = createToggleRow(
    "Forelinks",
    initial.localForelinks,
    (next) => state.setLocalForelinks(next),
  );
  const backlinksRow = createToggleRow(
    "Backlinks",
    initial.localBacklinks,
    (next) => state.setLocalBacklinks(next),
  );
  const interlinksRow = createToggleRow(
    "Neighbor links",
    initial.localInterlinks,
    (next) => state.setLocalInterlinks(next),
  );
  localWrap.append(
    depthRow.element,
    forelinksRow.element,
    backlinksRow.element,
    interlinksRow.element,
  );
  filtersSection.panel.append(
    searchInput.element,
    tagsRow.element,
    attachRow.element,
    existingOnlyRow.element,
    orphansRow.element,
    localWrap,
  );

  const groupsSection = createSection("groups", "Groups", false);
  const groupsListEl = document.createElement("div");
  const groupRows = new Map<string, ColorGroupRowHandle>();

  const moveGroup = (from: number, to: number): void => {
    const groups = state.getState().colorGroups;
    if (from === to || from < 0 || from >= groups.length) return;
    const next = [...groups];
    const moved = next[from];
    if (!moved) return;
    next.splice(from, 1);
    next.splice(to, 0, moved);
    state.setColorGroups(next);
  };

  const syncColorGroups = (groups: GraphColorGroup[]): void => {
    const seen = new Set<string>();
    const ordered: ColorGroupRowHandle[] = [];
    for (let i = 0; i < groups.length; i += 1) {
      const g = groups[i]!;
      seen.add(g.id);
      let row = groupRows.get(g.id);
      if (!row) {
        row = createColorGroupRow(g, i, {
          onChange: (updated) => {
            const current = state.getState().colorGroups;
            state.setColorGroups(
              current.map((x) => (x.id === g.id ? updated : x)),
            );
          },
          onRemove: () => {
            const current = state.getState().colorGroups;
            state.setColorGroups(current.filter((x) => x.id !== g.id));
          },
          onReorder: moveGroup,
        });
        groupRows.set(g.id, row);
      } else {
        row.update(g, i);
      }
      ordered.push(row);
    }
    for (const [id, row] of groupRows) {
      if (seen.has(id)) continue;
      groupRows.delete(id);
      row.destroy();
    }
    let cursor = groupsListEl.firstChild;
    for (const row of ordered) {
      if (row.element === cursor) {
        cursor = cursor.nextSibling;
      } else {
        groupsListEl.insertBefore(row.element, cursor);
      }
    }
  };

  const addGroupBtn = mountVanillaButton({
    type: "button",
    className: `${FULL_BTN_CLASS} mt-1`,
    onClick: () => {
      const current = state.getState().colorGroups;
      state.setColorGroups([
        ...current,
        {
          id: crypto.randomUUID(),
          query: "",
          color: nextGroupColor(current.length),
        },
      ]);
    },
  });
  const plusIcon = createIconSvg("plus", { size: 12 });
  if (plusIcon) addGroupBtn.element.appendChild(plusIcon);
  const addLabel = document.createElement("span");
  addLabel.textContent = "Add color group";
  addGroupBtn.element.appendChild(addLabel);

  syncColorGroups(initial.colorGroups);
  groupsSection.panel.append(groupsListEl, addGroupBtn.element);

  const displaySection = createSection("display", "Display", true);
  const arrowsRow = createToggleRow("Arrows", initial.showArrows, (next) =>
    state.setShowArrows(next),
  );
  const landmarksRow = createToggleRow(
    "Overview landmarks",
    initial.overviewLandmarks,
    (next) => state.setOverviewLandmarks(next),
  );
  const haloRow = createToggleRow("Label halo", initial.labelHalo, (next) =>
    state.setLabelHalo(next),
  );
  const textFadeRow = createSliderRow(disposables, {
    label: "Text fade threshold",
    value: initial.textFadeMult,
    min: -3,
    max: 3,
    step: 0.1,
    format: (v) => v.toFixed(2),
    onChange: (next) => state.setTextFadeMult(next),
  });
  const nodeSizeRow = createSliderRow(disposables, {
    label: "Node size",
    value: initial.nodeSizeMult,
    min: 0.1,
    max: 5,
    step: 0.1,
    format: (v) => v.toFixed(2),
    onChange: (next) => state.setNodeSizeMult(next),
  });
  const lineSizeRow = createSliderRow(disposables, {
    label: "Link thickness",
    value: initial.lineSizeMult,
    min: 0.1,
    max: 5,
    step: 0.1,
    format: (v) => v.toFixed(2),
    onChange: (next) => state.setLineSizeMult(next),
  });
  const animateBtn = mountVanillaButton({
    type: "button",
    className:
      "mt-2 inline-flex h-7 w-full items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]/80 cursor-pointer",
    onClick: () => onAnimate(),
  });
  animateBtn.element.textContent = "Animate";
  animateBtn.element.hidden = initial.local;

  displaySection.panel.append(
    arrowsRow.element,
    landmarksRow.element,
    haloRow.element,
    textFadeRow.element,
    nodeSizeRow.element,
    lineSizeRow.element,
    animateBtn.element,
  );

  const forcesSection = createSection("forces", "Forces", false);
  const layoutWrap = document.createElement("div");
  layoutWrap.className =
    "mb-1.5 flex flex-col gap-1 py-1 sat-type-compact text-[var(--sat-text-primary)]";
  const layoutLabel = document.createElement("span");
  layoutLabel.textContent = "Layout";
  const layoutControl = mountVanillaSegmentedControl({
    name: "graph-layout-mode",
    ariaLabel: "Layout mode",
    value: initial.layoutMode,
    unstyled: true,
    className:
      "inline-flex w-full items-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-0.5",
    itemClassName:
      "flex-1 rounded-[var(--sat-radius-sm)] px-2 py-1 sat-type-compact text-[var(--sat-text-muted)] cursor-pointer data-[checked]:bg-[var(--sat-surface-1)] data-[checked]:text-[var(--sat-text-primary)]",
    items: [
      { value: "auto", text: "Auto" },
      { value: "classic", text: "Classic" },
      { value: "clustered", text: "Clustered" },
    ],
    onValueChange: (next) => {
      if (next === "auto" || next === "classic" || next === "clustered") {
        state.setLayoutMode(next as GraphLayoutMode);
      }
    },
  });
  layoutWrap.append(layoutLabel, layoutControl.element);

  const centerRow = createSliderRow(disposables, {
    label: "Center force",
    value: initial.centerStrength,
    min: 0,
    max: 1,
    step: 0.01,
    format: (v) => v.toFixed(2),
    onChange: (next) => state.setCenterStrength(next),
  });
  const repelRow = createSliderRow(disposables, {
    label: "Repel force",
    value: initial.repelStrength,
    min: 0,
    max: 20,
    step: 0.5,
    format: (v) => v.toFixed(1),
    onChange: (next) => state.setRepelStrength(next),
  });
  const linkStrengthRow = createSliderRow(disposables, {
    label: "Link force",
    value: initial.linkStrength,
    min: 0,
    max: 1,
    step: 0.05,
    format: (v) => v.toFixed(2),
    onChange: (next) => state.setLinkStrength(next),
  });
  const linkDistanceRow = createSliderRow(disposables, {
    label: "Link distance",
    value: initial.linkDistance,
    min: 30,
    max: 500,
    step: 10,
    format: (v) => `${Math.round(v)}`,
    onChange: (next) => state.setLinkDistance(next),
  });
  forcesSection.panel.append(
    layoutWrap,
    centerRow.element,
    repelRow.element,
    linkStrengthRow.element,
    linkDistanceRow.element,
  );

  root.append(
    filtersSection.element,
    groupsSection.element,
    displaySection.element,
    forcesSection.element,
  );

  const sync = (next: GraphControlsData, prev: GraphControlsData): void => {
    if (next.query !== prev.query) searchInput.update({ value: next.query });
    if (next.showTags !== prev.showTags) tagsRow.setChecked(next.showTags);
    if (next.showAttach !== prev.showAttach)
      attachRow.setChecked(next.showAttach);
    if (next.hideUnresolved !== prev.hideUnresolved) {
      existingOnlyRow.setChecked(!next.hideUnresolved);
    }
    if (next.showOrphans !== prev.showOrphans) {
      orphansRow.setChecked(next.showOrphans);
    }
    if (next.local !== prev.local) {
      localWrap.hidden = !next.local;
      animateBtn.element.hidden = next.local;
    }
    if (next.localDepth !== prev.localDepth) depthRow.setValue(next.localDepth);
    if (next.localForelinks !== prev.localForelinks) {
      forelinksRow.setChecked(next.localForelinks);
    }
    if (next.localBacklinks !== prev.localBacklinks) {
      backlinksRow.setChecked(next.localBacklinks);
    }
    if (next.localInterlinks !== prev.localInterlinks) {
      interlinksRow.setChecked(next.localInterlinks);
    }
    if (next.colorGroups !== prev.colorGroups) {
      syncColorGroups(next.colorGroups);
    }
    if (next.showArrows !== prev.showArrows)
      arrowsRow.setChecked(next.showArrows);
    if (next.overviewLandmarks !== prev.overviewLandmarks) {
      landmarksRow.setChecked(next.overviewLandmarks);
    }
    if (next.labelHalo !== prev.labelHalo) haloRow.setChecked(next.labelHalo);
    if (next.textFadeMult !== prev.textFadeMult) {
      textFadeRow.setValue(next.textFadeMult);
    }
    if (next.nodeSizeMult !== prev.nodeSizeMult) {
      nodeSizeRow.setValue(next.nodeSizeMult);
    }
    if (next.lineSizeMult !== prev.lineSizeMult) {
      lineSizeRow.setValue(next.lineSizeMult);
    }
    if (next.layoutMode !== prev.layoutMode) {
      layoutControl.update({ value: next.layoutMode });
    }
    if (next.centerStrength !== prev.centerStrength) {
      centerRow.setValue(next.centerStrength);
    }
    if (next.repelStrength !== prev.repelStrength) {
      repelRow.setValue(next.repelStrength);
    }
    if (next.linkStrength !== prev.linkStrength) {
      linkStrengthRow.setValue(next.linkStrength);
    }
    if (next.linkDistance !== prev.linkDistance) {
      linkDistanceRow.setValue(next.linkDistance);
    }
  };

  disposables.add(state.subscribe(sync));

  return {
    element: root,
    destroy() {
      disposables.dispose();
      for (const row of groupRows.values()) row.destroy();
      groupRows.clear();
      searchInput.destroy();
      tagsRow.destroy();
      attachRow.destroy();
      existingOnlyRow.destroy();
      orphansRow.destroy();
      depthRow.destroy();
      forelinksRow.destroy();
      backlinksRow.destroy();
      interlinksRow.destroy();
      addGroupBtn.destroy();
      arrowsRow.destroy();
      landmarksRow.destroy();
      haloRow.destroy();
      textFadeRow.destroy();
      nodeSizeRow.destroy();
      lineSizeRow.destroy();
      animateBtn.destroy();
      layoutControl.destroy();
      centerRow.destroy();
      repelRow.destroy();
      linkStrengthRow.destroy();
      linkDistanceRow.destroy();
      filtersSection.destroy();
      groupsSection.destroy();
      displaySection.destroy();
      forcesSection.destroy();
      root.remove();
    },
  };
}
