import { createIconSvg } from "@workspace/icons";
import {
  ContextKey,
  type KeybindingService,
} from "@workspace/keybindings/pure";
import {
  mountVanillaButton,
  mountVanillaCheckbox,
  mountVanillaDialog,
  mountVanillaInput,
  mountVanillaSelect,
  mountVanillaSlider,
  type VanillaCheckbox,
  type VanillaControl,
  type VanillaDialog,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DIALOG_CONTENT_CLASS,
  DIALOG_OVERLAY_CLASS,
} from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import type { PreviewDeps } from "../../search/types";
import { renderAndPrint } from "../lib/pdf";
import { useExportStore } from "../store";
import type {
  ContentFeatures,
  ExportOptions,
  PageOrientation,
  PageSize,
} from "../types";

export interface MountExportDialogOptions {
  previewDeps: PreviewDeps;
  keymap?: KeybindingService;
}

export interface ExportDialogHandle {
  update(next: Partial<Pick<MountExportDialogOptions, "previewDeps">>): void;
  destroy(): void;
}

const PAGE_SIZES: readonly { label: string; value: PageSize }[] = [
  { label: "A4", value: "A4" },
  { label: "Letter", value: "Letter" },
  { label: "Legal", value: "Legal" },
];
const ORIENTATIONS: readonly { label: string; value: PageOrientation }[] = [
  { label: "Portrait", value: "portrait" },
  { label: "Landscape", value: "landscape" },
];

const SELECT_TRIGGER_CLASS =
  "flex h-[30px] w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,var(--sat-surface-1))] focus:ring-[length:var(--sat-focus-width)] focus:ring-[var(--sat-control-focus-ring)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

const SELECT_CONTENT_CLASS =
  "z-50 min-w-[140px] max-h-[min(var(--available-height,18rem),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";

const INPUT_CLASS =
  "border-[var(--sat-layout-border)] hover:border-[color-mix(in_oklch,var(--sat-text-muted)_45%,var(--sat-layout-border))] focus-visible:border-[var(--sat-accent-fill)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]/40 aria-invalid:ring-[var(--sat-state-danger)]/20 aria-invalid:border-[var(--sat-state-danger)] disabled:bg-[var(--sat-surface-3)]/50 h-8 rounded-md border bg-[var(--sat-surface-2)] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] transition-colors placeholder:text-[var(--sat-text-muted)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] w-full min-w-0 outline-hidden";

const CHECKBOX_CLASS =
  "peer h-4 w-4 shrink-0 rounded-[4px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-colors data-[checked]:border-[var(--sat-accent-primary)] data-[checked]:bg-[var(--sat-accent-primary)] data-[indeterminate]:border-[var(--sat-accent-primary)] data-[indeterminate]:bg-[var(--sat-accent-primary)] focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50";

const ICON_BUTTON_CLASS =
  "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]";
const GHOST_BUTTON_CLASS =
  "inline-flex h-8 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] bg-transparent px-3 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY_BUTTON_CLASS =
  "inline-flex h-8 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 sat-type-compact font-medium text-[var(--sat-text-inverse)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

type BooleanOptionKey = "includeTheme" | "includeProperties" | "includeImages" | "includeTables" | "includeCodeBlocks";
type FeatureKey = keyof ContentFeatures;

const CHECKBOX_DEFS: readonly {
  key: BooleanOptionKey;
  id: string;
  label: string;
  feature?: FeatureKey;
}[] = [
  { key: "includeTheme", id: "include-theme", label: "App color theme" },
  {
    key: "includeProperties",
    id: "include-properties",
    label: "Frontmatter properties",
    feature: "hasFrontmatter",
  },
  { key: "includeImages", id: "include-images", label: "Images", feature: "hasImages" },
  { key: "includeTables", id: "include-tables", label: "Tables", feature: "hasTables" },
  {
    key: "includeCodeBlocks",
    id: "include-code-blocks",
    label: "Code blocks",
    feature: "hasCodeBlocks",
  },
];

function createSectionLabel(text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className =
    "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  span.textContent = text;
  return span;
}

export function mountExportDialog(
  options: MountExportDialogOptions,
): ExportDialogHandle {
  let previewDeps = options.previewDeps;
  const keymap = options.keymap;
  let destroyed = false;
  let open = false;
  let exporting = false;
  let previousFocus: HTMLElement | null = null;
  let scope: ReturnType<KeybindingService["pushScope"]> | null = null;
  let scopeOff: (() => void) | null = null;
  let modalContextSet = false;
  let featuresSignature = "";
  let noteContent: string | null = null;
  let noteName: string | null = null;
  let notePath: string | null = null;
  let fileNameValue = "";
  let optionsValue: ExportOptions = useExportStore.getState().options;

  const root = document.createElement("div");
  root.className = "flex max-h-[80vh] flex-col overflow-hidden";

  const header = document.createElement("div");
  header.className =
    "flex items-center justify-between px-5 py-4 border-b border-[var(--sat-layout-border)]";
  const title = document.createElement("h2");
  title.className =
    "sat-type-body font-semibold text-[var(--sat-text-primary)]";
  title.textContent = "Export as PDF";
  const closeButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Close",
    className: ICON_BUTTON_CLASS,
    onClick: () => useExportStore.getState().close(),
  });
  const closeIcon = createIconSvg("x", { size: 14 });
  if (closeIcon) closeButton.element.appendChild(closeIcon);
  header.append(title, closeButton.element);

  const body = document.createElement("div");
  body.className = "flex-1 px-5 py-4";
  const scroll = document.createElement("div");
  scroll.className = "h-full overflow-y-auto";
  const fields = document.createElement("div");
  fields.className = "space-y-4";
  scroll.appendChild(fields);
  body.appendChild(scroll);

  const noteSection = document.createElement("div");
  noteSection.className = "space-y-1.5";
  const noteLabel = createSectionLabel("Note");
  const noteNameEl = document.createElement("p");
  noteNameEl.className =
    "sat-type-body text-[var(--sat-text-primary)] truncate";
  noteSection.append(noteLabel, noteNameEl);

  const fileSection = document.createElement("div");
  fileSection.className = "space-y-1.5";
  const fileLabel = document.createElement("label");
  fileLabel.htmlFor = "export-file-name";
  fileLabel.className =
    "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  fileLabel.textContent = "File name";
  const fileNameInput: VanillaControl<VanillaInputOptions> =
    mountVanillaInput({
      id: "export-file-name",
      value: "",
      className: INPUT_CLASS,
      attributes: { id: "export-file-name", placeholder: "Untitled" },
      onValueChange: (value) => useExportStore.getState().setFileName(value),
    });
  fileSection.append(fileLabel, fileNameInput.element);

  const selectsGrid = document.createElement("div");
  selectsGrid.className = "grid grid-cols-2 gap-3";
  const pageSizeSection = document.createElement("div");
  pageSizeSection.className = "space-y-1.5";
  pageSizeSection.append(createSectionLabel("Page Size"));
  const pageSizeSelect = mountVanillaSelect({
    ariaLabel: "Page size",
    value: optionsValue.pageSize,
    items: PAGE_SIZES,
    triggerClassName: SELECT_TRIGGER_CLASS,
    contentClassName: SELECT_CONTENT_CLASS,
    onValueChange: (value) => {
      if (value !== null) {
        useExportStore.getState().setOptions({ pageSize: value as PageSize });
      }
    },
  });
  pageSizeSection.appendChild(pageSizeSelect.trigger);

  const orientationSection = document.createElement("div");
  orientationSection.className = "space-y-1.5";
  orientationSection.append(createSectionLabel("Orientation"));
  const orientationSelect = mountVanillaSelect({
    ariaLabel: "Orientation",
    value: optionsValue.orientation,
    items: ORIENTATIONS,
    triggerClassName: SELECT_TRIGGER_CLASS,
    contentClassName: SELECT_CONTENT_CLASS,
    onValueChange: (value) => {
      if (value !== null) {
        useExportStore
          .getState()
          .setOptions({ orientation: value as PageOrientation });
      }
    },
  });
  orientationSection.appendChild(orientationSelect.trigger);
  selectsGrid.append(pageSizeSection, orientationSection);

  const fontSection = document.createElement("div");
  fontSection.className = "space-y-1.5";
  const fontLabel = document.createElement("label");
  fontLabel.htmlFor = "export-font-size";
  fontLabel.className =
    "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  fontLabel.textContent = "Font Size";
  const fontRow = document.createElement("div");
  fontRow.className = "flex items-center gap-3";
  const fontSizeSlider = mountVanillaSlider({
    id: "export-font-size",
    value: optionsValue.fontSize,
    min: 10,
    max: 20,
    step: 1,
    thumbLabel: "Font size",
    className: "relative flex flex-1 touch-none select-none items-center",
    onValueChange: (value) => {
      useExportStore.getState().setOptions({ fontSize: value });
    },
  });
  const fontSizeLabel = document.createElement("span");
  fontSizeLabel.className =
    "sat-type-compact tabular-nums text-[var(--sat-text-muted)] w-8 text-right";
  fontRow.append(fontSizeSlider.element, fontSizeLabel);
  fontSection.append(fontLabel, fontRow);

  const includeSection = document.createElement("div");
  includeSection.className = "space-y-2";
  includeSection.appendChild(createSectionLabel("Include"));
  const checkboxGrid = document.createElement("div");
  checkboxGrid.className = "grid grid-cols-2 gap-1.5";
  includeSection.appendChild(checkboxGrid);

  fields.append(
    noteSection,
    fileSection,
    selectsGrid,
    fontSection,
    includeSection,
  );

  let checkboxRecords: Array<{
    key: BooleanOptionKey;
    control: VanillaCheckbox;
    wrapper: HTMLDivElement;
  }> = [];

  const destroyCheckboxes = (): void => {
    for (const record of checkboxRecords) {
      record.control.destroy();
      record.wrapper.remove();
    }
    checkboxRecords = [];
  };

  const rebuildCheckboxes = (
    features: ContentFeatures,
    currentOptions: ExportOptions,
  ): void => {
    destroyCheckboxes();
    for (const def of CHECKBOX_DEFS) {
      if (def.feature && !features[def.feature]) continue;
      const wrapper = document.createElement("div");
      wrapper.className = "flex items-center gap-2";
      const control = mountVanillaCheckbox({
        id: def.id,
        ariaLabel: def.label,
        className: CHECKBOX_CLASS,
        checked: currentOptions[def.key],
        onCheckedChange: (checked) => {
          useExportStore.getState().setOptions({ [def.key]: checked === true });
        },
      });
      const label = document.createElement("label");
      label.htmlFor = def.id;
      label.className =
        "sat-type-compact text-[var(--sat-text-secondary)]";
      label.textContent = def.label;
      wrapper.append(control.element, label);
      checkboxGrid.appendChild(wrapper);
      checkboxRecords.push({ key: def.key, control, wrapper });
    }
  };

  const footer = document.createElement("div");
  footer.className =
    "flex items-center justify-end gap-2 px-5 py-3 border-t border-[var(--sat-layout-border)]";
  const cancelButton = mountVanillaButton({
    type: "button",
    className: GHOST_BUTTON_CLASS,
    onClick: () => useExportStore.getState().close(),
  });
  cancelButton.element.textContent = "Cancel";
  const exportButton = mountVanillaButton({
    type: "button",
    className: PRIMARY_BUTTON_CLASS,
    onClick: () => void handleExport(),
  });
  exportButton.element.textContent = "Export";
  footer.append(cancelButton.element, exportButton.element);
  root.append(header, body, footer);

  const captureFocus = (): void => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
    ) {
      previousFocus = active;
    }
  };

  const restoreFocus = (): void => {
    const target = previousFocus;
    previousFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  };

  const registerScope = (): void => {
    if (!keymap || scope) return;
    keymap.setContext(ContextKey.ModalOpen, true);
    modalContextSet = true;
    scope = keymap.pushScope(undefined, "ExportDialog", true);
    scopeOff = scope.register("Escape", () => {
      useExportStore.getState().close();
      return true;
    });
  };

  const unregisterScope = (): void => {
    if (!keymap) return;
    scopeOff?.();
    scopeOff = null;
    if (scope) {
      keymap.popScope(scope);
      scope = null;
    }
    if (modalContextSet) {
      keymap.setContext(ContextKey.ModalOpen, false);
      modalContextSet = false;
    }
  };

  const updateExportButton = (): void => {
    exportButton.element.textContent = exporting ? "Exporting\u2026" : "Export";
    exportButton.update({ disabled: exporting || !noteContent });
  };

  async function handleExport(): Promise<void> {
    if (!noteContent || !noteName) return;
    exporting = true;
    updateExportButton();
    try {
      await renderAndPrint(
        noteContent,
        fileNameValue,
        optionsValue,
        previewDeps,
        notePath,
      );
    } catch (err) {
      console.error("[export] PDF export failed:", err);
    } finally {
      exporting = false;
      if (!destroyed) updateExportButton();
    }
  }

  const dialog: VanillaDialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: cn(
      DIALOG_CONTENT_CLASS,
      "flex w-full max-h-[80vh] flex-col overflow-hidden rounded-xl bg-[var(--sat-surface-1)] p-0 shadow-2xl sm:max-w-[480px]",
    ),
    overlayClassName: cn(
      DIALOG_OVERLAY_CLASS,
      "bg-[var(--sat-overlay-scrim)]",
    ),
    contentAttributes: { "aria-label": "Export as PDF" },
    onOpenChange: (nextOpen) => {
      if (!nextOpen) useExportStore.getState().close();
    },
    onContentChange: (content) => {
      if (content) content.appendChild(root);
      else root.remove();
    },
  });

  const syncFromStore = (): void => {
    if (destroyed) return;
    const state = useExportStore.getState();
    noteContent = state.noteContent;
    noteName = state.noteName;
    notePath = state.notePath;
    fileNameValue = state.fileName;
    optionsValue = state.options;
    const nextOpen = state.isOpen && Boolean(state.noteContent);
    if (nextOpen !== open) {
      if (nextOpen) {
        captureFocus();
        open = true;
        dialog.setOpen(true);
        registerScope();
      } else {
        open = false;
        dialog.setOpen(false);
        unregisterScope();
        restoreFocus();
      }
    }
    noteNameEl.textContent = state.noteName ?? "";
    fileNameInput.update({ value: state.fileName });
    fileNameInput.setAttributes({
      id: "export-file-name",
      placeholder: state.noteName ?? "Untitled",
    });
    pageSizeSelect.update({ value: state.options.pageSize });
    orientationSelect.update({ value: state.options.orientation });
    fontSizeSlider.update({ value: state.options.fontSize });
    fontSizeLabel.textContent = `${state.options.fontSize}px`;
    const signature = `${state.contentFeatures.hasFrontmatter}:${state.contentFeatures.hasImages}:${state.contentFeatures.hasTables}:${state.contentFeatures.hasCodeBlocks}`;
    if (signature !== featuresSignature) {
      featuresSignature = signature;
      rebuildCheckboxes(state.contentFeatures, state.options);
    } else {
      for (const record of checkboxRecords) {
        record.control.update({ checked: state.options[record.key] });
      }
    }
    updateExportButton();
  };

  const unsubscribe = useExportStore.subscribe(() => syncFromStore());
  syncFromStore();

  return {
    update(next) {
      if (next.previewDeps) previewDeps = next.previewDeps;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      unregisterScope();
      dialog.destroy();
      destroyCheckboxes();
      closeButton.destroy();
      fileNameInput.destroy();
      pageSizeSelect.destroy();
      orientationSelect.destroy();
      fontSizeSlider.destroy();
      cancelButton.destroy();
      exportButton.destroy();
      root.remove();
      if (open) {
        open = false;
        restoreFocus();
      }
    },
  };
}
