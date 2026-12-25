/**
 * Native imperative DOM VaultProfile footer for the left dock (ADR-0149 /
 * ADR-0151). Uses `mountVanillaMenu`, `mountVanillaButton`,
 * `mountVanillaTooltip`, and pure `@workspace/icons` SVG glyphs.
 */
import type { CommandService } from "@workspace/commands/pure";
import { createIconSvg } from "@workspace/icons";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { sashBorder } from "@workspace/ui/components/sash";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { basename } from "@workspace/utils/pure";
import type { VaultRegistryEntry } from "../features/vault/types";

export interface MountVaultProfileOptions {
  readonly vaultPath: string;
  readonly commands: CommandService;
  readonly endpoints: EndpointTables;
  readonly onSwitchVault: (path: string) => Promise<boolean>;
}

export interface VaultProfileHandle {
  readonly element: HTMLDivElement;
  update(options: { vaultPath?: string }): void;
  destroy(): void;
}

const CHANGE_VAULT_ACTION = "__basalt_change_vault__";
const EMPTY_ITEM_VALUE = "__basalt_empty_vaults__";

function makeIcon(name: "selector" | "check" | "folder" | "settings"): SVGSVGElement | null {
  const icon = createIconSvg(name, { size: 14, stroke: 2 });
  icon?.setAttribute("aria-hidden", "true");
  return icon;
}

export function mountVaultProfile(
  options: MountVaultProfileOptions,
): VaultProfileHandle {
  let vaultPath = options.vaultPath;
  let menuOpen = false;
  let isSwitching = false;
  let vaults: VaultRegistryEntry[] = [];
  let listRequestSeq = 0;
  let destroyed = false;

  const footer = document.createElement("div");
  footer.setAttribute("data-vault-profile", "");
  footer.className = `flex h-10 shrink-0 items-center justify-between gap-1 ${sashBorder("top")} bg-[var(--sat-surface-2)] px-2`;

  const triggerNameSpan = document.createElement("span");
  triggerNameSpan.className = "truncate sat-type-compact";
  triggerNameSpan.textContent = basename(vaultPath);

  const buildMenuItems = (): VanillaMenuEntry[] => {
    const items: VanillaMenuEntry[] = [];
    const current = vaults.find((v) => v.path === vaultPath);
    const others = vaults.filter((v) => v.path !== vaultPath);

    if (current) {
      items.push({
        value: `current:${current.path}`,
        label: current.name,
        trailingIcon: makeIcon("check"),
      });
    }
    for (const vault of others) {
      items.push({
        value: vault.path,
        label: vault.name,
        disabled: isSwitching,
      });
    }
    if (vaults.length === 0) {
      items.push({
        value: EMPTY_ITEM_VALUE,
        label: "No registered vaults",
        disabled: true,
      });
    }
    items.push({ kind: "separator" });
    items.push({
      value: CHANGE_VAULT_ACTION,
      label: "Change vault…",
      icon: makeIcon("folder"),
    });
    return items;
  };

  const menu = mountVanillaMenu({
    open: false,
    side: "right",
    align: "end",
    sideOffset: 6,
    ariaLabel: `Switch vault (${basename(vaultPath)})`,
    triggerClassName:
      "inline-flex h-8 min-w-0 flex-1 items-center justify-start gap-2 rounded-[var(--sat-radius-md)] px-2 text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer select-none",
    className:
      "z-50 w-56 max-h-[min(var(--available-height),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
    items: buildMenuItems(),
    onOpenChange: (nextOpen) => {
      menuOpen = nextOpen;
      menu.setOpen(nextOpen);
      if (nextOpen) {
        const reqSeq = ++listRequestSeq;
        void options.endpoints.queries
          .list_vaults()
          .then(expectSuccess)
          .then((list) => {
            if (destroyed || reqSeq !== listRequestSeq) return;
            vaults = list.map((vault) => ({
              ...vault,
              last_opened: Number(vault.last_opened),
            }));
            menu.update({ items: buildMenuItems() });
          })
          .catch((err) => {
            console.error("[VaultProfile] Failed to list vaults:", err);
          });
      }
    },
    onAction: (value) => {
      if (value === CHANGE_VAULT_ACTION) {
        menuOpen = false;
        menu.setOpen(false);
        void options.commands.execute("command-palette:open", "vault:pick-and-set");
        return;
      }
      if (value === EMPTY_ITEM_VALUE || value.startsWith("current:")) {
        menuOpen = false;
        menu.setOpen(false);
        return;
      }
      menuOpen = false;
      menu.setOpen(false);
      isSwitching = true;
      menu.update({ items: buildMenuItems() });
      void options
        .onSwitchVault(value)
        .catch((err) => {
          console.error("[VaultProfile] Failed to switch vault:", err);
        })
        .finally(() => {
          if (destroyed) return;
          isSwitching = false;
          if (menuOpen) menu.update({ items: buildMenuItems() });
        });
    },
  });
  const selectorIcon = makeIcon("selector");
  if (selectorIcon) menu.trigger!.appendChild(selectorIcon);
  menu.trigger!.appendChild(triggerNameSpan);

  const pathTooltip = mountVanillaTooltip({
    triggerEl: menu.trigger!,
    text: vaultPath,
    side: "top",
  });

  const settingsBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Open settings",
    className:
      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
    onClick: () => {
      void options.commands.execute("app:open-settings");
    },
  });
  const settingsIcon = makeIcon("settings");
  if (settingsIcon) settingsBtn.element.appendChild(settingsIcon);
  const settingsTooltip = mountVanillaTooltip({
    triggerEl: settingsBtn.element,
    text: "Settings",
    side: "top",
  });

  footer.append(menu.trigger!, settingsBtn.element);

  return {
    element: footer,
    update(next) {
      if (next.vaultPath && next.vaultPath !== vaultPath) {
        vaultPath = next.vaultPath;
        const name = basename(vaultPath);
        triggerNameSpan.textContent = name;
        menu.update({
          ariaLabel: `Switch vault (${name})`,
          items: buildMenuItems(),
        });
        pathTooltip.update({ text: vaultPath });
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      settingsTooltip.destroy();
      settingsBtn.destroy();
      pathTooltip.destroy();
      menu.destroy();
      footer.remove();
    },
  };
}
