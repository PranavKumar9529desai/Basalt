/**
 * Compact Settings top bar for narrow split panes (<720px container width):
 * quiet ghost section selector over the vanilla select primitive plus the
 * shared search field.
 */
import { mountVanillaSelect } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore, effect } from "@workspace/utils/pure";
import type { SettingsViewController } from "../lib/settingsViewState";
import { mountSettingsSearch } from "./layout/nativeSearch";

const SELECT_TRIGGER_CLASS =
  "flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[var(--sat-wash-hover)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export interface NativeSettingsTopBarOptions {
  readonly controller: SettingsViewController;
  readonly container?: HTMLElement;
}

export interface NativeSettingsTopBarHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function mountSettingsTopBar(
  containerEl: HTMLElement,
  options: NativeSettingsTopBarOptions,
): NativeSettingsTopBarHandle {
  const { controller } = options;
  const disposables = new DisposableStore();
  let destroyed = false;

  const root = document.createElement("div");
  root.setAttribute("data-settings-topbar", "");
  root.className =
    "flex shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border-subtle)] px-4 py-2.5";

  const selectWrap = document.createElement("div");
  selectWrap.className = "w-[180px] shrink-0";

  const select = mountVanillaSelect({
    value: controller.activeSection.peek(),
    items: controller.sections.peek().map((section) => ({
      value: section.id,
      label: section.label,
    })),
    ariaLabel: "Settings section",
    triggerClassName: SELECT_TRIGGER_CLASS,
    container: options.container,
    onValueChange: (next) => {
      if (next !== null) controller.setActiveSection(next);
    },
    onOpenChange: (open) => select.setOpen(open),
  });
  disposables.add(() => select.destroy());
  selectWrap.appendChild(select.trigger);

  const searchWrap = document.createElement("div");
  searchWrap.className = "min-w-0 flex-1";
  const search = mountSettingsSearch(searchWrap, {
    value: controller.searchQuery.peek(),
    ariaLabel: "Search settings",
    placeholder: "Search settings...",
    clearLabel: "Clear settings search",
    autoFocus: false,
    onValueChange: (next) => controller.setSearchQuery(next),
  });
  disposables.add(() => search.destroy());

  root.append(selectWrap, searchWrap);
  containerEl.appendChild(root);

  const syncEffect = effect(() => {
    const sections = controller.sections.get();
    const activeId = controller.activeSection.get();
    const query = controller.searchQuery.get();
    select.update({
      value: activeId,
      items: sections.map((section) => ({
        value: section.id,
        label: section.label,
      })),
    });
    search.setValue(query);
  });
  disposables.add(() => syncEffect.dispose());

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      root.remove();
    },
  };
}
