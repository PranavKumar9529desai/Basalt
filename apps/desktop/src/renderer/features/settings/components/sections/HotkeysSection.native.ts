/**
 * Native Hotkeys settings section (ADR-030 §1 / ADR-0151): virtualized command
 * shortcut table over `@tanstack/virtual-core`, one-shot key recorder with
 * conflict notices, reset/unbind actions, and vanilla-primitive controls.
 */
import { createIconSvg } from "@workspace/icons";
import type { Command } from "@workspace/commands";
import { formatHotkey } from "@workspace/keybindings";
import type { KeybindingService } from "@workspace/keybindings/pure";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaTooltip,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow, bindText } from "@workspace/ui/lib/dom-signals";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import {
  DisposableStore,
  computed,
  effect,
  signal,
} from "@workspace/utils/pure";

interface HotkeyRow {
  readonly command: Command;
  readonly key: string;
  readonly deviates: boolean;
  readonly conflict?: string;
}

interface RowRecord {
  readonly el: HTMLDivElement;
  readonly nameEl: HTMLSpanElement;
  readonly idEl: HTMLSpanElement;
  readonly recordingEl: HTMLSpanElement;
  readonly keyBadge: HTMLSpanElement;
  readonly unassignedEl: HTMLSpanElement;
  readonly conflictSpan: HTMLSpanElement;
  readonly conflictText: HTMLSpanElement;
  readonly customizeBtn: ReturnType<typeof mountVanillaButton>;
  readonly resetBtn: ReturnType<typeof mountVanillaButton>;
  readonly unbindBtn: ReturnType<typeof mountVanillaButton>;
  commandId: string;
  deviates: boolean;
  resetTooltip: VanillaTooltip | null;
  unbindTooltip: VanillaTooltip | null;
}

export interface MountHotkeysSectionOptions {
  keymap?: KeybindingService;
  container?: HTMLElement;
}

export interface HotkeysSectionHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

const SEARCH_CLASS =
  "h-8 w-[280px] rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus:ring-1 focus:ring-[var(--sat-control-focus-ring)] focus:outline-hidden";

const ROW_BTN_CLASS =
  "h-7 px-2.5 sat-type-compact rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";

const ICON_BTN_CLASS =
  "h-7 px-2 sat-type-compact rounded-[6px] text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] cursor-pointer inline-flex items-center justify-center";

export function mountHotkeysSection(
  containerEl: HTMLElement,
  options: MountHotkeysSectionOptions,
): HotkeysSectionHandle {
  const disposables = new DisposableStore();
  const root = document.createElement("div");
  const keymap = options.keymap;

  if (!keymap) {
    root.className = "sat-type-compact text-[var(--sat-text-muted)]";
    root.textContent = "Hotkey customization is unavailable.";
    containerEl.appendChild(root);
    return {
      element: root,
      destroy() {
        root.remove();
        disposables.dispose();
      },
    };
  }

  const commandService = keymap.getCommandService();
  const querySig = signal("");
  const versionSig = signal(0);
  const recordingSig = signal<string | null>(null);
  const noticeSig = signal<string | null>(null);
  let recorderScope: ReturnType<KeybindingService["pushScope"]> | null = null;
  const recorderScopeEffect = effect(() => {
    const recording = recordingSig.get();
    if (recording) {
      if (!recorderScope) {
        recorderScope = keymap.pushScope(
          undefined,
          "HotkeysRecorder",
          true,
        );
      }
      return;
    }
    if (recorderScope) {
      keymap.popScope(recorderScope);
      recorderScope = null;
    }
  });
  disposables.add(() => {
    recorderScopeEffect.dispose();
    if (recorderScope) {
      keymap.popScope(recorderScope);
      recorderScope = null;
    }
  });

  const commandNames = computed(() => {
    void versionSig.get();
    return new Map(
      commandService.getAllCommands().map((command) => [command.id, command.name]),
    );
  });

  const rows = computed<HotkeyRow[]>(() => {
    void versionSig.get();
    const q = querySig.get().trim().toLowerCase();
    const keyByCommand = new Map<string, string>();
    for (const binding of keymap.getBindings()) {
      if (binding.command) keyByCommand.set(binding.command, binding.key);
    }
    return [...commandService.getAllCommands()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter(
        (command) =>
          !q ||
          command.name.toLowerCase().includes(q) ||
          command.id.toLowerCase().includes(q) ||
          (command.category ?? "").toLowerCase().includes(q) ||
          (keyByCommand.get(command.id) ?? "").toLowerCase().includes(q),
      )
      .map((command) => {
        const key = keyByCommand.get(command.id) ?? "";
        const conflict = key
          ? keymap.conflictsWith(key, command.id)
          : undefined;
        return {
          command,
          key,
          deviates: keymap.hasCustomBinding(command.id),
          conflict,
        };
      });
  });

  const toolbar = document.createElement("div");
  toolbar.className = "mb-3 flex min-h-8 items-center gap-3";

  const search = mountVanillaInput({
    ariaLabel: "Search commands or keybindings",
    value: "",
    className: SEARCH_CLASS,
    attributes: { placeholder: "Search commands or keybindings...", type: "text" },
    onValueChange: (next) => {
      querySig.set(next);
      search.update({ value: next });
    },
  });
  disposables.add(() => search.destroy());

  const noticeEl = document.createElement("span");
  noticeEl.className =
    "flex items-center gap-1 sat-type-compact text-[var(--sat-text-muted)]";
  const noticeIcon = createIconSvg("alert-circle", { size: 12 });
  if (noticeIcon) noticeIcon.style.display = "none";
  const noticeText = document.createElement("span");
  noticeEl.append(...(noticeIcon ? [noticeIcon] : []), noticeText);
  bindShow(noticeEl, () => Boolean(noticeSig.get()), disposables);
  bindText(noticeText, () => noticeSig.get() ?? "", disposables);
  const noticeEffect = effect(() => {
    const notice = noticeSig.get() ?? "";
    const conflicts = notice.includes("conflicts");
    noticeEl.classList.toggle("text-[var(--sat-state-warning)]", conflicts);
    noticeEl.classList.toggle("text-[var(--sat-text-muted)]", !conflicts);
    if (noticeIcon) noticeIcon.style.display = conflicts ? "" : "none";
  });
  disposables.add(() => noticeEffect.dispose());
  toolbar.append(search.element, noticeEl);

  const scrollEl = document.createElement("div");
  scrollEl.className =
    "h-[60vh] overflow-auto rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)]";
  const innerEl = document.createElement("div");
  innerEl.style.position = "relative";
  scrollEl.appendChild(innerEl);

  const footer = document.createElement("p");
  footer.className = "mt-2 sat-type-compact text-[var(--sat-text-muted)]";
  footer.textContent =
    "Click Customize, then press the new shortcut. Conflicts are allowed but flagged; Reset restores the default, Unbind removes the shortcut.";
  root.append(toolbar, scrollEl, footer);

  const records = new Map<HTMLElement, RowRecord>();

  const destroyTooltip = (tooltip: VanillaTooltip | null): null => {
    tooltip?.destroy();
    return null;
  };

  const syncTooltips = (record: RowRecord, name: string) => {
    if (record.deviates) {
      if (!record.resetTooltip) {
        record.resetTooltip = mountVanillaTooltip({
          triggerEl: record.resetBtn.element,
          text: "Reset to default keybinding",
          container: options.container,
        });
      }
      if (!record.unbindTooltip) {
        record.unbindTooltip = mountVanillaTooltip({
          triggerEl: record.unbindBtn.element,
          text: "Unbind this command",
          container: options.container,
        });
      }
      record.resetBtn.update({
        ariaLabel: `Reset ${name} keybinding`,
      });
      record.unbindBtn.update({ ariaLabel: `Unbind ${name}` });
    } else if (record.resetTooltip || record.unbindTooltip) {
      record.resetTooltip = destroyTooltip(record.resetTooltip);
      record.unbindTooltip = destroyTooltip(record.unbindTooltip);
    }
  };

  const createRow = (): HTMLDivElement => {
    const el = document.createElement("div");
    el.className =
      "absolute left-0 top-0 flex w-full items-center justify-between gap-4 border-b border-[var(--sat-layout-border-subtle)] px-4";

    const left = document.createElement("div");
    left.className = "flex min-w-0 flex-1 items-center gap-2";
    const nameEl = document.createElement("span");
    nameEl.className =
      "truncate sat-type-compact font-medium text-[var(--sat-text-primary)]";
    const idEl = document.createElement("span");
    idEl.className =
      "shrink-0 rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 font-mono sat-type-micro text-[var(--sat-text-muted)]";
    left.append(nameEl, idEl);

    const right = document.createElement("div");
    right.className = "flex shrink-0 items-center gap-2";

    const recordingEl = document.createElement("span");
    recordingEl.className =
      "sat-type-compact font-medium text-[var(--sat-accent-primary)]";
    recordingEl.textContent = "Press desired shortcut… (Esc to cancel)";

    const keyBadge = document.createElement("span");
    keyBadge.className =
      "rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-0.5 font-mono sat-type-label text-[var(--sat-text-primary)]";

    const unassignedEl = document.createElement("span");
    unassignedEl.className =
      "sat-type-label italic text-[var(--sat-text-muted)]";
    unassignedEl.textContent = "Unassigned";

    const conflictSpan = document.createElement("span");
    conflictSpan.className =
      "flex items-center gap-1 sat-type-micro text-[var(--sat-state-warning)]";
    const conflictIcon = createIconSvg("alert-circle", { size: 11 });
    const conflictText = document.createElement("span");
    conflictSpan.append(...(conflictIcon ? [conflictIcon] : []), conflictText);

    let record!: RowRecord;
    const customizeBtn = mountVanillaButton({
      type: "button",
      className: ROW_BTN_CLASS,
      onClick: () => {
        recordingSig.set(record.commandId);
        noticeSig.set(null);
      },
    });
    customizeBtn.element.textContent = "Customize";

    const resetBtn = mountVanillaButton({
      type: "button",
      className: ICON_BTN_CLASS,
      onClick: () => {
        const name = commandNames.get().get(record.commandId) ?? record.commandId;
        keymap.resetBinding(record.commandId);
        versionSig.update((v) => v + 1);
        noticeSig.set(`Reset ${name} to its default.`);
      },
    });
    const resetIcon = createIconSvg("rotate", { size: 12 });
    if (resetIcon) resetBtn.element.appendChild(resetIcon);

    const unbindBtn = mountVanillaButton({
      type: "button",
      className: ICON_BTN_CLASS,
      onClick: () => {
        const name = commandNames.get().get(record.commandId) ?? record.commandId;
        keymap.unbind(record.commandId);
        versionSig.update((v) => v + 1);
        noticeSig.set(`Unbound ${name}.`);
      },
    });
    const unbindIcon = createIconSvg("unlink", { size: 12 });
    if (unbindIcon) unbindBtn.element.appendChild(unbindIcon);

    right.append(
      recordingEl,
      keyBadge,
      unassignedEl,
      conflictSpan,
      customizeBtn.element,
      resetBtn.element,
      unbindBtn.element,
    );
    el.append(left, right);

    record = {
      el,
      nameEl,
      idEl,
      recordingEl,
      keyBadge,
      unassignedEl,
      conflictSpan,
      conflictText,
      customizeBtn,
      resetBtn,
      unbindBtn,
      commandId: "",
      deviates: false,
      resetTooltip: null,
      unbindTooltip: null,
    };
    records.set(el, record);
    return el;
  };

  const updateRow = (el: HTMLElement, index: number) => {
    const record = records.get(el);
    const row = rows.get()[index];
    if (!record) return;
    if (!row) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    record.commandId = row.command.id;
    record.deviates = row.deviates;
    const { name, id } = row.command;
    if (record.nameEl.textContent !== name) record.nameEl.textContent = name;
    if (record.idEl.textContent !== id) record.idEl.textContent = id;

    const isRecording = recordingSig.get() === id;
    record.recordingEl.hidden = !isRecording;
    record.keyBadge.hidden = isRecording || !row.key;
    record.keyBadge.textContent = row.key ? formatHotkey(row.key) : "";
    record.unassignedEl.hidden = isRecording || Boolean(row.key);
    record.conflictSpan.hidden = isRecording || !row.conflict;
    record.conflictText.textContent = row.conflict
      ? (commandNames.get().get(row.conflict) ?? row.conflict)
      : "";
    record.customizeBtn.element.hidden = isRecording;
    const customizeLabel = `${row.deviates ? "Replace" : "Customize"} ${name}`;
    record.customizeBtn.update({
      ariaLabel: `${customizeLabel} keybinding`,
    });
    const customizeText = row.deviates ? "Replace" : "Customize";
    if (record.customizeBtn.element.textContent !== customizeText) {
      record.customizeBtn.element.textContent = customizeText;
    }
    record.resetBtn.element.hidden = isRecording || !row.deviates;
    record.unbindBtn.element.hidden = isRecording || !row.deviates;
    syncTooltips(record, name);
  };

  const destroyRow = (el: HTMLElement) => {
    const record = records.get(el);
    if (!record) return;
    record.resetTooltip = destroyTooltip(record.resetTooltip);
    record.unbindTooltip = destroyTooltip(record.unbindTooltip);
    record.customizeBtn.destroy();
    record.resetBtn.destroy();
    record.unbindBtn.destroy();
    records.delete(el);
  };

  let virtualList: VirtualListHandle | null = null;
  virtualList = bindVirtualList({
    scrollEl,
    innerEl,
    count: computed(() => rows.get().length),
    estimateSize: () => 46,
    overscan: 10,
    initialRect: { width: 640, height: 320 },
    getItemKey: (index) => rows.get()[index]?.command.id ?? `hotkey-row-${index}`,
    createRow: (item) => {
      const el = createRow();
      updateRow(el, item.index);
      return el;
    },
    updateRow: (el, item) => updateRow(el, item.index),
    destroyRow: (el) => destroyRow(el),
    disposables,
  });

  const refreshEffect = effect(() => {
    rows.get();
    recordingSig.get();
    virtualList?.refresh();
  });
  disposables.add(() => refreshEffect.dispose());

  disposables.addEventListener(
    window,
    "keydown",
    (raw) => {
      const recording = recordingSig.get();
      if (!recording) return;
      const event = raw as KeyboardEvent;
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        recordingSig.set(null);
        return;
      }
      if (["Meta", "Control", "Shift", "Alt"].includes(event.key)) return;

      const parts: string[] = [];
      if (event.metaKey || event.ctrlKey) parts.push("CmdOrCtrl");
      if (event.shiftKey) parts.push("Shift");
      if (event.altKey) parts.push("Alt");
      const key =
        event.key === " "
          ? "Space"
          : event.key.length === 1
            ? event.key.toUpperCase()
            : event.key;
      parts.push(key);
      const hotkey = parts.join("+");

      const result = keymap.setCustomBinding(recording, hotkey);
      recordingSig.set(null);
      const names = commandNames.peek();
      const name = names.get(recording) ?? recording;
      if (result.ok) {
        noticeSig.set(
          result.conflict
            ? `Assigned ${hotkey} to ${name} — conflicts with ${names.get(result.conflict) ?? result.conflict}.`
            : `Assigned ${hotkey} to ${name}.`,
        );
      } else {
        noticeSig.set(result.error);
      }
      versionSig.update((v) => v + 1);
    },
    { capture: true },
  );

  containerEl.appendChild(root);

  return {
    element: root,
    destroy() {
      virtualList?.dispose();
      virtualList = null;
      disposables.dispose();
      for (const record of records.values()) {
        record.resetTooltip?.destroy();
        record.unbindTooltip?.destroy();
        record.customizeBtn.destroy();
        record.resetBtn.destroy();
        record.unbindBtn.destroy();
      }
      records.clear();
      root.remove();
    },
  };
}
