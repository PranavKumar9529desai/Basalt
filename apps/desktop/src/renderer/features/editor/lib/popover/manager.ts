import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  readingExtensions,
  type EditorConfig,
} from "@workspace/editor";
import {
  revealSubpathRange,
  subpathFlashField,
  subpathFlashTheme,
  subpathResolverFacet,
} from "@workspace/editor/live-preview";
import { resolveSubpathSync } from "../wikilink-wasm";
import type { KeybindingService, Scope } from "@workspace/keybindings";
import { createIconSvg } from "@workspace/ui/components/icons";
import {
  DisposableStore,
  leafModeOrDefault,
  type LeafMode,
} from "@workspace/utils";
import { createFolderLabel } from "./folderLabel";

export interface HoverPopoverDeps {
  findLinkTarget: (
    target: string,
    sourcePath?: string,
  ) => { path: string; type?: "note" | "folder" } | undefined;
  readFile: (path: string) => Promise<string>;
  onOpenLink: (
    link: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => void;
  onOpenTag?: (tag: string) => void;
  openExternalLink?: (url: string) => void;
  resolveAsset?: (path: string, sourcePath?: string) => string | null;
  getDrawingSvg?: (path: string, sourcePath?: string) => Promise<string | null>;
  parseFrontmatter?: EditorConfig["parseFrontmatter"];
  isMermaidTrusted?: EditorConfig["isMermaidTrusted"];
  trustMermaidVault?: EditorConfig["trustMermaidVault"];
  runQuery?: EditorConfig["runQuery"];
  runTasksQuery?: EditorConfig["runTasksQuery"];
  keybindingService?: KeybindingService;
  /** Note this surface hosts: the default source for a hovered link. */
  sourcePath?: () => string | null;
  /** Note-embed capabilities for the hovered note's own reading surface. */
  readNoteText?: (path: string) => Promise<string | null>;
  resolveSubpath?: EditorConfig["resolveSubpath"];
  openLinkFrom?: (
    target: string,
    sourcePath: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => void;
  openLinkToEdit?: (
    target: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => void;
}

export interface ShowHoverParams {
  target: string;
  subpath?: string;
  anchorEl: HTMLElement;
  event: MouseEvent;
  /** Note the hovered link was written in, when the caller knows one. */
  sourcePath?: string;
}

export class HoverPopoverManager {
  private activeAnchor: HTMLElement | null = null;
  private popoverEl: HTMLElement | null = null;
  private childView: EditorView | null = null;
  private currentEpoch = 0;
  private graceTimer: number | null = null;
  private onTarget = false;
  private onPopover = false;
  private currentSourcePath: string | undefined;
  private scope: Scope | null = null;
  private readonly windowListeners = new DisposableStore();

  constructor(private readonly deps: HoverPopoverDeps) {}

  show(params: ShowHoverParams): void {
    if (this.activeAnchor === params.anchorEl && this.popoverEl) {
      this.clearGraceTimer();
      this.onTarget = true;
      return;
    }

    this.dismiss();
    this.activeAnchor = params.anchorEl;
    this.onTarget = true;
    const epoch = ++this.currentEpoch;

    void (async () => {
      const sourcePath =
        params.sourcePath ?? this.deps.sourcePath?.() ?? undefined;
      this.currentSourcePath = sourcePath;
      const resolved = this.deps.findLinkTarget(params.target, sourcePath);
      // Folder links are a Basalt extension (`[[docs/]]` reveals the folder).
      // They get a compact label, never a preview: there is no document to
      // read, and "Note not found" would report a valid link as broken.
      if (resolved?.type === "folder") {
        if (
          epoch === this.currentEpoch &&
          params.anchorEl.isConnected &&
          (this.onTarget || this.onPopover)
        ) {
          this.mountFolderLabel(params.anchorEl, params.target, resolved.path);
        }
        return;
      }
      if (!resolved || resolved.type !== "note") {
        if (
          epoch === this.currentEpoch &&
          params.anchorEl.isConnected &&
          (this.onTarget || this.onPopover)
        ) {
          this.mountEmptyState(
            params.anchorEl,
            params.target,
            params.subpath,
            "Note not found",
          );
        }
        return;
      }

      let text: string;
      try {
        text = await this.deps.readFile(resolved.path);
      } catch {
        if (
          epoch === this.currentEpoch &&
          params.anchorEl.isConnected &&
          (this.onTarget || this.onPopover)
        ) {
          this.mountEmptyState(
            params.anchorEl,
            params.target,
            params.subpath,
            "Preview unavailable",
          );
        }
        return;
      }

      if (
        epoch !== this.currentEpoch ||
        !params.anchorEl.isConnected ||
        (!this.onTarget && !this.onPopover)
      ) {
        return;
      }

      this.mountPreview(
        params.anchorEl,
        params.target,
        params.subpath,
        text,
        resolved.path,
      );
    })();
  }

  onLeave(anchorEl: HTMLElement): void {
    if (this.activeAnchor === anchorEl) {
      this.onTarget = false;
      this.startGraceTimer();
    }
  }

  dismiss(): void {
    this.clearGraceTimer();
    this.currentEpoch++;
    this.windowListeners.clear();

    if (this.scope) {
      this.deps.keybindingService?.popScope(this.scope);
      this.scope = null;
    }

    if (this.childView) {
      this.childView.destroy();
      this.childView = null;
    }
    if (this.popoverEl) {
      this.popoverEl.remove();
      this.popoverEl = null;
    }
    this.activeAnchor = null;
    this.onTarget = false;
    this.onPopover = false;
    this.currentSourcePath = undefined;
  }

  private clearGraceTimer(): void {
    if (this.graceTimer !== null) {
      window.clearTimeout(this.graceTimer);
      this.graceTimer = null;
    }
  }

  private startGraceTimer(): void {
    this.clearGraceTimer();
    if (this.onTarget || this.onPopover) return;
    this.graceTimer = window.setTimeout(() => {
      if (!this.onTarget && !this.onPopover) {
        this.dismiss();
      }
    }, 250);
  }

  private handleWindowBlur = () => {
    this.dismiss();
  };

  private handlePointerDown = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (!target) return;
    if (
      this.popoverEl?.contains(target) ||
      this.activeAnchor?.contains(target)
    ) {
      return;
    }
    this.dismiss();
  };

  private createPopoverShell(
    anchorEl: HTMLElement,
    target: string,
    subpath?: string,
  ): { popoverEl: HTMLElement; bodyEl: HTMLElement } {
    const popoverEl = document.createElement("div");
    popoverEl.className = "sat-hover-popover cm-wikilink-preview-tooltip";
    Object.assign(popoverEl.style, {
      background: "var(--sat-editor-popover-bg)",
      border: "1px solid var(--sat-layout-border)",
      borderRadius: "10px",
      boxShadow: "var(--sat-shadow-lg)",
    });

    const header = document.createElement("div");
    header.className = "cm-wikilink-preview-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "cm-wikilink-preview-title";

    const iconSvg = createIconSvg("file-text", {
      stroke: 2,
      className: "cm-wikilink-preview-icon",
    });
    if (iconSvg) titleGroup.appendChild(iconSvg);

    const nameSpan = document.createElement("span");
    nameSpan.className = "cm-wikilink-preview-name";
    nameSpan.textContent = target;
    titleGroup.appendChild(nameSpan);

    header.appendChild(titleGroup);
    const actionsGroup = document.createElement("div");
    actionsGroup.className = "cm-wikilink-preview-actions";

    if (subpath) {
      const subpathBadge = document.createElement("span");
      subpathBadge.className = "cm-wikilink-preview-subpath";
      subpathBadge.textContent = subpath.startsWith("#")
        ? subpath
        : `#${subpath}`;
      actionsGroup.appendChild(subpathBadge);
    }

    const openTarget = (mode: LeafMode) => {
      this.dismiss();
      if (this.currentSourcePath && this.deps.openLinkFrom) {
        this.deps.openLinkFrom(target, this.currentSourcePath, { mode, subpath });
      } else {
        this.deps.onOpenLink(target, { mode, subpath });
      }
    };

    const makeActionBtn = (
      className: string,
      label: string,
      icon: "split-view" | "external-link",
      onClick: (e: MouseEvent) => void,
      onMiddleClick?: (e: MouseEvent) => void,
    ) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = className;
      btn.setAttribute("aria-label", label);
      const svg = createIconSvg(icon, { stroke: 2, className: "cm-wikilink-preview-open-icon" });
      if (svg) btn.appendChild(svg);
      btn.addEventListener("click", onClick);
      if (onMiddleClick) btn.addEventListener("auxclick", (e) => e.button === 1 && onMiddleClick(e));
      return btn;
    };

    const handleOpen = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      openTarget(leafModeOrDefault(e));
    };
    const splitBtn = makeActionBtn("cm-wikilink-preview-split", "Open in split", "split-view", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTarget("split");
    });
    const openBtn = makeActionBtn("cm-wikilink-preview-open", "Open note", "external-link", handleOpen, handleOpen);

    actionsGroup.append(splitBtn, openBtn);
    header.appendChild(actionsGroup);

    const bodyEl = document.createElement("div");
    bodyEl.className = "cm-wikilink-preview-body";

    popoverEl.append(header, bodyEl);

    this.attachPopover(popoverEl, anchorEl);

    return { popoverEl, bodyEl };
  }

  /** Mount + share the hover lifecycle with the overlay: dual-hover grace,
   *  Escape scope, blur/pointerdown dismissal, and placement. Every popover
   *  kind (note preview, folder label, empty state) goes through here. */
  private attachPopover(
    popoverEl: HTMLElement,
    anchorEl: HTMLElement,
    measureSize = false,
  ): void {
    popoverEl.addEventListener("mouseover", (e) => {
      if (e.relatedTarget && popoverEl.contains(e.relatedTarget as Node))
        return;
      this.onPopover = true;
      this.clearGraceTimer();
    });
    popoverEl.addEventListener("mouseout", (e) => {
      if (e.relatedTarget && popoverEl.contains(e.relatedTarget as Node))
        return;
      this.onPopover = false;
      this.startGraceTimer();
    });

    const overlayContainer = document.getElementById("workspace-overlays") || document.body;
    overlayContainer.appendChild(popoverEl);

    if (this.deps.keybindingService) {
      const scope = this.deps.keybindingService.pushScope(undefined, "hover-popover", true);
      scope.register("Escape", () => { this.dismiss(); return true; });
      this.scope = scope;
    }

    this.windowListeners.addEventListener(window, "blur", this.handleWindowBlur);
    this.windowListeners.addEventListener(window, "pointerdown", this.handlePointerDown as EventListener);

    this.positionPopover(popoverEl, anchorEl, measureSize);
    this.popoverEl = popoverEl;
  }

  private mountPreview(
    anchorEl: HTMLElement,
    target: string,
    subpath: string | undefined,
    text: string,
    previewedPath: string,
  ): void {
    const { bodyEl } = this.createPopoverShell(anchorEl, target, subpath);
    bodyEl.dataset.sourcePath = previewedPath;

    const openFrom = (
      link: string,
      options?: { mode?: LeafMode; subpath?: string },
    ) => {
      this.dismiss();
      if (this.deps.openLinkFrom) this.deps.openLinkFrom(link, previewedPath, options);
      else this.deps.onOpenLink(link, options);
    };

    const state = EditorState.create({
      doc: text,
      extensions: [
        // The hovered note is this nested surface's source: relative media,
        // links and embeds inside it resolve against it.
        readingExtensions({
          runQuery: this.deps.runQuery,
          runTasksQuery: this.deps.runTasksQuery,
          onOpenLink: openFrom,
          onOpenTag: this.deps.onOpenTag,
          openExternalLink: this.deps.openExternalLink,
          resolveAsset: this.deps.resolveAsset,
          resolveLinkTargetKind: (target, sourcePath) =>
            this.deps.findLinkTarget(target, sourcePath ?? previewedPath)
              ?.type ?? "unresolved",
          getDrawingSvg: this.deps.getDrawingSvg,
          parseFrontmatter: this.deps.parseFrontmatter,
          isMermaidTrusted: this.deps.isMermaidTrusted,
          trustMermaidVault: this.deps.trustMermaidVault,
          sourcePath: () => previewedPath,
          findLinkTarget: (target, sourcePath) =>
            this.deps.findLinkTarget(target, sourcePath ?? previewedPath),
          readNoteText: this.deps.readNoteText,
          resolveSubpath: this.deps.resolveSubpath,
          openLinkFrom: this.deps.openLinkFrom,
          openLinkToEdit: this.deps.openLinkToEdit,
        }),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        subpathResolverFacet.of(resolveSubpathSync),
        subpathFlashField,
        subpathFlashTheme,
      ],
    });

    const childView = new EditorView({ state, parent: bodyEl });
    this.childView = childView;

    if (subpath) {
      const resolution = resolveSubpathSync(text, subpath);
      if (resolution) {
        revealSubpathRange(childView, resolution.from, resolution.to);
      } else {
        childView.dispatch({
          selection: { anchor: 0 },
          effects: EditorView.scrollIntoView(0, { y: "start" }),
        });
      }
    }
  }

  /** Compact "folder link" label — no preview body, no child editor, no file
   *  read: a folder target has no document to preview. */
  private mountFolderLabel(
    anchorEl: HTMLElement,
    target: string,
    path: string,
  ): void {
    const popoverEl = createFolderLabel(target, path, (link) => {
      this.dismiss();
      this.deps.onOpenLink(link);
    });
    this.attachPopover(popoverEl, anchorEl, true);
  }

  private mountEmptyState(
    anchorEl: HTMLElement,
    target: string,
    subpath: string | undefined,
    message: string,
  ): void {
    const { bodyEl } = this.createPopoverShell(anchorEl, target, subpath);
    const empty = document.createElement("div");
    empty.className =
      "cm-wikilink-preview-status cm-wikilink-preview-status-muted";
    empty.textContent = message;
    bodyEl.appendChild(empty);
  }

  private positionPopover(
    popoverEl: HTMLElement,
    anchorEl: HTMLElement,
    measureSize = false,
  ): void {
    const anchorRect = anchorEl.getBoundingClientRect();
    // The note preview has a known box (CSS 520×320); the folder label sizes
    // to its content, so measure it after it is in the overlay.
    const width = measureSize
      ? popoverEl.offsetWidth
      : Math.min(520, window.innerWidth - 32);
    const height = measureSize
      ? popoverEl.offsetHeight
      : Math.min(340, window.innerHeight - 32);

    // Vertical placement: default above, flip below if colliding with window top
    let top = anchorRect.top - height - 8;
    if (top < 16) {
      top = anchorRect.bottom + 8;
    }

    // Horizontal placement: center over anchor, clamped to window bounds
    let left = anchorRect.left + anchorRect.width / 2 - width / 2;
    left = Math.max(16, Math.min(left, window.innerWidth - width - 16));

    popoverEl.style.position = "fixed";
    popoverEl.style.top = "0px";
    popoverEl.style.left = "0px";
    popoverEl.style.zIndex = "60";
    popoverEl.style.width = `${width}px`;
    popoverEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }
}
