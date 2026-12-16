import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  readingExtensions,
  findSubpathOffset,
  type EditorConfig,
} from "@workspace/editor";
import type { KeybindingService, Scope } from "@workspace/keybindings";
import {
  DisposableStore,
  leafModeOrDefault,
  type LeafMode,
} from "@workspace/utils";
import { createFolderLabel } from "./folderLabel";

export interface HoverPopoverDeps {
  findLinkTarget: (
    target: string,
  ) => { path: string; type?: "note" | "folder" } | undefined;
  readFile: (path: string) => Promise<string>;
  onOpenLink: (
    link: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => void;
  onOpenTag?: (tag: string) => void;
  openExternalLink?: (url: string) => void;
  resolveAsset?: (path: string) => string | null;
  getDrawingSvg?: (path: string) => Promise<string | null>;
  parseFrontmatter?: EditorConfig["parseFrontmatter"];
  isMermaidTrusted?: EditorConfig["isMermaidTrusted"];
  trustMermaidVault?: EditorConfig["trustMermaidVault"];
  runQuery?: EditorConfig["runQuery"];
  runTasksQuery?: EditorConfig["runTasksQuery"];
  keybindingService?: KeybindingService;
}

export interface ShowHoverParams {
  target: string;
  subpath?: string;
  anchorEl: HTMLElement;
  event: MouseEvent;
}

export class HoverPopoverManager {
  private activeAnchor: HTMLElement | null = null;
  private popoverEl: HTMLElement | null = null;
  private childView: EditorView | null = null;
  private currentEpoch = 0;
  private graceTimer: number | null = null;
  private onTarget = false;
  private onPopover = false;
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
      const resolved = this.deps.findLinkTarget(params.target);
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

      this.mountPreview(params.anchorEl, params.target, params.subpath, text);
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

    const header = document.createElement("div");
    header.className = "cm-wikilink-preview-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "cm-wikilink-preview-title";

    const iconSvg = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    iconSvg.setAttribute("class", "cm-wikilink-preview-icon");
    iconSvg.setAttribute("viewBox", "0 0 24 24");
    iconSvg.setAttribute("fill", "none");
    iconSvg.setAttribute("stroke", "currentColor");
    iconSvg.setAttribute("stroke-width", "2");
    iconSvg.setAttribute("stroke-linecap", "round");
    iconSvg.setAttribute("stroke-linejoin", "round");

    const pathEl = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    pathEl.setAttribute(
      "d",
      "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z",
    );
    const polylineEl = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polyline",
    );
    polylineEl.setAttribute("points", "14 2 14 8 20 8");
    iconSvg.append(pathEl, polylineEl);
    titleGroup.appendChild(iconSvg);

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

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "cm-wikilink-preview-open";
    openBtn.setAttribute("aria-label", "Open note");

    const openIconSvg = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    openIconSvg.setAttribute("class", "cm-wikilink-preview-open-icon");
    openIconSvg.setAttribute("viewBox", "0 0 24 24");
    openIconSvg.setAttribute("fill", "none");
    openIconSvg.setAttribute("stroke", "currentColor");
    openIconSvg.setAttribute("stroke-width", "2");
    openIconSvg.setAttribute("stroke-linecap", "round");
    openIconSvg.setAttribute("stroke-linejoin", "round");

    const openBoxPath = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    openBoxPath.setAttribute(
      "d",
      "M12 6h-6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6",
    );
    const openArrowPath = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    openArrowPath.setAttribute("d", "M11 13l9-9");
    const openHeadPath = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    openHeadPath.setAttribute("d", "M15 4h5v5");

    openIconSvg.append(openBoxPath, openArrowPath, openHeadPath);
    openBtn.appendChild(openIconSvg);

    const handleOpen = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const mode = leafModeOrDefault(e);
      this.dismiss();
      this.deps.onOpenLink(target, { mode, subpath });
    };

    openBtn.addEventListener("click", handleOpen);
    openBtn.addEventListener("auxclick", (e) => {
      if (e.button === 1) handleOpen(e);
    });

    actionsGroup.appendChild(openBtn);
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

    const overlayContainer =
      document.getElementById("workspace-overlays") || document.body;
    overlayContainer.appendChild(popoverEl);

    // CONVENTIONS.md §1.6 Rule 7: push isolated keybinding scope for overlays
    if (this.deps.keybindingService) {
      const scope = this.deps.keybindingService.pushScope(
        undefined,
        "hover-popover",
        true,
      );
      scope.register("Escape", () => {
        this.dismiss();
        return true;
      });
      this.scope = scope;
    }

    this.windowListeners.addEventListener(
      window,
      "blur",
      this.handleWindowBlur,
    );
    this.windowListeners.addEventListener(
      window,
      "pointerdown",
      this.handlePointerDown as EventListener,
    );

    this.positionPopover(popoverEl, anchorEl, measureSize);
    this.popoverEl = popoverEl;
  }

  private mountPreview(
    anchorEl: HTMLElement,
    target: string,
    subpath: string | undefined,
    text: string,
  ): void {
    const { bodyEl } = this.createPopoverShell(anchorEl, target, subpath);

    const state = EditorState.create({
      doc: text,
      extensions: [
        readingExtensions({
          runQuery: this.deps.runQuery,
          runTasksQuery: this.deps.runTasksQuery,
          onOpenLink: (link, opts) => {
            this.dismiss();
            this.deps.onOpenLink(link, opts);
          },
          onOpenTag: this.deps.onOpenTag,
          openExternalLink: this.deps.openExternalLink,
          resolveAsset: this.deps.resolveAsset,
          resolveLinkTargetKind: (target) =>
            this.deps.findLinkTarget(target)?.type ?? "unresolved",
          getDrawingSvg: this.deps.getDrawingSvg,
          parseFrontmatter: this.deps.parseFrontmatter,
          isMermaidTrusted: this.deps.isMermaidTrusted,
          trustMermaidVault: this.deps.trustMermaidVault,
        }),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
      ],
    });

    const childView = new EditorView({ state, parent: bodyEl });
    this.childView = childView;

    if (subpath) {
      const offset = findSubpathOffset(state, subpath);
      if (offset !== null) {
        childView.dispatch({
          selection: { anchor: offset },
          effects: EditorView.scrollIntoView(offset, { y: "start" }),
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
