import { classifyMediaExtension, extensionOf, isMarkdownPath, stemOf } from "@workspace/ui";
import { mountVanillaButton, mountVanillaInput, type VanillaButtonOptions, type VanillaControl, type VanillaInputOptions } from "@workspace/ui/components/ui/vanilla-primitive";
import type { CanvasNode } from "../types";
import { CanvasStacking } from "../engine/stacking";
type FileNode = Extract<CanvasNode, { type: "file" }>; type LinkNode = Extract<CanvasNode, { type: "link" }>;
import { resolveCanvasColor } from "../lib/colors";
import { classifyFileType } from "../lib/fileType";
import { mountCanvasCardEditor, renderCanvasCardPreview, type CanvasCardEditorHandle } from "./cardEditor";

const MAX_ATTACH_PER_SYNC = 10, LOD_ZOOM_BREAKPOINT = -1.7;
const DEFAULT_MEDIA_SIZE = 400, COMPACT_AUDIO_HEIGHT = 42;
const DEFAULT_BORDER = "var(--sat-layout-border)";

export type CanvasFileKind = "image" | "video" | "audio" | "pdf" | "markdown" | "other";
export type CanvasFileLoadResult =
  | { kind: "markdown"; content: string; name?: string }
  | { kind: "media"; mediaType: "image" | "video" | "audio" | "pdf"; url: string; name?: string }
  | { kind: "folder"; name: string } | { kind: "unsupported"; name?: string } | { kind: "error"; message: string };

export interface CanvasNodeRendererOptions {
  loadFile?: (node: FileNode) => CanvasFileLoadResult | Promise<CanvasFileLoadResult>;
  resolveAsset?: (path: string) => string;
  onAutoResize?: (nodeId: string, width: number, height: number) => void;
  onOpenFile?: (node: FileNode) => void; onOpenUrl?: (node: LinkNode) => void;
  onTextCommit?: (nodeId: string, text: string) => void; onUrlCommit?: (nodeId: string, url: string) => void;
  onGroupLabelCommit?: (nodeId: string, label: string) => void; onEditingChange?: (nodeId: string | null) => void;
}

export interface CanvasNodeRenderState { zoom: number; selectedIds?: ReadonlySet<string>; editingNodeId?: string | null; }
export interface CanvasNodeSyncResult { hasMoreToAttach: boolean; }

interface MountedNode {
  id: string; node: CanvasNode; el: HTMLDivElement; contentEl: HTMLDivElement; blockerEl: HTMLDivElement | null;
  groupLabelEl: HTMLDivElement | null; labelEl: HTMLButtonElement | null; labelControl: VanillaControl<VanillaButtonOptions> | null;
  rootDisposers: Array<() => void>; contentDisposers: Array<() => void>;
  editor: CanvasCardEditorHandle | null; inputControl: VanillaControl<VanillaInputOptions> | null;
  zIndex: number; elevated: boolean; fileKind: CanvasFileKind; fileKey: string; fileResult: CanvasFileLoadResult | undefined;
  loadToken: number; fitted: boolean; aspectSet: boolean; rendered: boolean; renderedEditing: boolean; renderedLod: boolean;
}

function css(el: HTMLElement, text: string): void { el.style.cssText = text; }
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, styleText?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (styleText) css(node, styleText);
  return node;
}

function classifyFilePath(file: string): CanvasFileKind {
  const simple = classifyFileType(file);
  if (simple === "image") return "image";
  if (simple === "audio") return "audio";
  const ext = extensionOf(file), media = classifyMediaExtension(ext);
  if (media === "image" || media === "video" || media === "audio" || media === "pdf") return media;
  return isMarkdownPath(file) || ext === "" ? "markdown" : "other";
}

function normalizeUrl(input: string): string {
  const trimmed = input.trim(); return !trimmed ? "" : /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}
function hasValidUrl(url: string): boolean {
  const trimmed = url.trim(); return trimmed !== "" && trimmed !== "https://" && trimmed !== "http://";
}
function linkLabel(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "Link";
  try { return new URL(trimmed).hostname.replace(/^www\./i, "") || trimmed; }
  catch { return trimmed.replace(/^https?:\/\//i, "") || trimmed; }
}
function fitMediaSize(w: number, h: number, boxW: number, boxH: number): { width: number; height: number } | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const ratio = w / h; return { width: Math.max(1, Math.round(Math.min(boxW, boxH * ratio))), height: Math.max(1, Math.round(Math.min(boxH, boxW / ratio))) };
}
function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> { return typeof (value as Promise<T> | null)?.then === "function"; }
export class CanvasNodeRenderer {
  private readonly canvasEl: HTMLElement;
  private readonly options: CanvasNodeRendererOptions;
  private readonly mounted = new Map<string, MountedNode>();
  private editingNodeId: string | null = null;
  private pendingEditingId: string | null = null;
  private readonly stacking: CanvasStacking;
  private zoom = 0;
  private selectedIds: ReadonlySet<string> | null = null; private destroyed = false;

  constructor(canvasEl: HTMLElement, options: CanvasNodeRendererOptions = {}) { this.canvasEl = canvasEl; this.options = options; this.stacking = new CanvasStacking(canvasEl); }

  sync(visible: readonly CanvasNode[], dirty: Iterable<string> = [], state: CanvasNodeRenderState = { zoom: this.zoom }): CanvasNodeSyncResult {
    if (this.destroyed) return { hasMoreToAttach: false };
    this.zoom = state.zoom; this.selectedIds = state.selectedIds ?? null;
    if (state.editingNodeId !== undefined && state.editingNodeId !== this.editingNodeId) {
      this.editingNodeId = state.editingNodeId; this.options.onEditingChange?.(state.editingNodeId);
    }
    const dirtySet = dirty instanceof Set ? dirty as ReadonlySet<string> : new Set<string>(dirty);
    const visibleIds = new Set<string>();
    for (const node of visible) visibleIds.add(node.id);
    const protectedId = this.editingNodeId ?? this.soleSelectedId();
    for (const id of Array.from(this.mounted.keys())) {
      if (!visibleIds.has(id) && id !== protectedId) this.detachNode(id);
    }
    let newlyAttached = 0, hasMoreToAttach = false;
    for (const node of visible) {
      const existing = this.mounted.get(node.id);
      if (existing) { existing.node = node; continue; }
      if (newlyAttached >= MAX_ATTACH_PER_SYNC) { hasMoreToAttach = true; continue; }
      this.attachNode(node); newlyAttached += 1;
    }
    for (const m of Array.from(this.mounted.values())) {
      m.el.style.transform = `translate(${m.node.x}px, ${m.node.y}px)`;
      m.el.style.width = `${m.node.width}px`; m.el.style.height = `${m.node.height}px`;
      this.applyChrome(m);
      const editing = this.editingNodeId === m.id, lod = this.shouldLod(m, editing);
      if (!m.rendered) { m.rendered = true; this.renderContent(m); }
      else if (editing !== m.renderedEditing || lod !== m.renderedLod) this.renderContent(m);
      else if (dirtySet.has(m.id) && !(editing && (m.node.type === "text" || m.node.type === "link"))) this.renderContent(m);
    }
    const pending = this.pendingEditingId;
    if (pending) { if (!visibleIds.has(pending)) this.pendingEditingId = null; else if (this.mounted.has(pending)) { this.pendingEditingId = null; this.startEditing(pending); } }
    return { hasMoreToAttach };
  }

  focusNode(id: string): void {
    const m = this.mounted.get(id);
    if (!m) return;
    if (this.editingNodeId === id) {
      if (m.editor) { m.editor.focus(); return; }
      if (m.inputControl) { const input = m.inputControl.element as HTMLInputElement; input.focus(); input.select?.(); return; }
      if (m.node.type === "group" && m.groupLabelEl) { this.focusGroupLabel(m.groupLabelEl); return; }
    }
    m.el.focus({ preventScroll: true });
  }

  startEditing(id: string): void {
    if (this.destroyed) return; if (this.pendingEditingId !== id) this.pendingEditingId = null;
    const m = this.mounted.get(id);
    if (!m) { this.pendingEditingId = id; return; }
    if (m.node.type === "file") return;
    if (this.editingNodeId === id) { this.focusNode(id); return; }
    if (this.editingNodeId) this.commitActiveEditing();
    const target = this.mounted.get(id);
    if (!target) return;
    this.editingNodeId = id; this.options.onEditingChange?.(id);
    this.applyChrome(target); this.renderContent(target); this.focusNode(id);
  }
  blurAll(): void {
    if (this.editingNodeId) this.commitActiveEditing();
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.canvasEl.contains(active)) active.blur();
  }

  getEditingNodeId(): string | null { return this.editingNodeId; }
  getNodeElement(id: string): HTMLElement | null { return this.mounted.get(id)?.el ?? null; }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const wasEditing = this.editingNodeId;
    this.editingNodeId = null; this.pendingEditingId = null;
    for (const id of Array.from(this.mounted.keys())) this.detachNode(id);
    if (wasEditing) this.options.onEditingChange?.(null);
  }
  private soleSelectedId(): string | null {
    if (!this.selectedIds || this.selectedIds.size !== 1) return null;
    const iterator = this.selectedIds.values().next();
    return iterator.done ? null : iterator.value;
  }

  private shouldLod(m: MountedNode, editing: boolean): boolean {
    if (editing || !(this.zoom <= LOD_ZOOM_BREAKPOINT)) return false;
    if (m.node.type === "text") return true;
    return m.node.type === "file" && m.fileKind === "markdown";
  }

  private attachNode(node: CanvasNode): MountedNode {
    const root = el("div", "canvas-node", "position:absolute;left:0;top:0;box-sizing:border-box;border-radius:var(--sat-radius-md);border:1px solid var(--sat-layout-border);background-color:var(--sat-editor-background);box-shadow:var(--sat-shadow-md);overflow:visible");
    root.dataset.nodeId = node.id; root.dataset.nodeType = node.type; root.tabIndex = -1;
    const content = el("div", "canvas-node-content", "width:100%;height:100%;overflow:hidden;border-radius:inherit");
    const container = el("div", "canvas-node-container", "position:relative;width:100%;height:100%;border-radius:inherit;overflow:hidden");
    container.appendChild(content);
    let blocker: HTMLDivElement | null = null;
    if (node.type !== "group") {
      blocker = el("div", "canvas-node-content-blocker", "position:absolute;inset:0;z-index:2;border-radius:inherit;background:transparent");
      container.appendChild(blocker);
    }
    root.appendChild(container);
    let groupLabel: HTMLDivElement | null = null;
    if (node.type === "group") {
      groupLabel = el("div", "canvas-group-label sat-type-compact", "position:absolute;left:0;bottom:100%;margin-bottom:4px;color:var(--sat-text-muted);white-space:nowrap;outline:none");
      groupLabel.contentEditable = "false"; groupLabel.spellcheck = false; groupLabel.tabIndex = -1; root.appendChild(groupLabel);
    }
    let labelEl: HTMLButtonElement | null = null;
    let labelControl: VanillaControl<VanillaButtonOptions> | null = null;
    if (node.type === "file" || node.type === "link") {
      labelControl = mountVanillaButton({
        className: "canvas-node-label sat-type-compact", ariaLabel: node.type === "file" ? "Open file" : "Open link",
        onClick: (event) => {
          event?.stopPropagation();
          const current = this.mounted.get(node.id);
          if (!current) return;
          if (current.node.type === "file") this.options.onOpenFile?.(current.node);
          else if (current.node.type === "link") this.options.onOpenUrl?.(current.node);
        },
      });
      labelEl = labelControl.element as HTMLButtonElement;
      css(labelEl, "position:absolute;left:0;bottom:100%;margin-bottom:4px;display:inline-flex;align-items:center;gap:4px;padding:0;border:0;background:transparent;color:var(--sat-text-muted);cursor:pointer;font-family:var(--sat-font-sans)");
      root.appendChild(labelEl);
    }
    const rootDisposers: Array<() => void> = [];
    if (node.type === "text" || node.type === "link") this.bind(root, "dblclick", (event) => { event.stopPropagation(); this.startEditing(node.id); }, rootDisposers);
    if (groupLabel) {
      this.bind(groupLabel, "dblclick", (event) => { event.stopPropagation(); this.startEditing(node.id); }, rootDisposers);
      this.bind(groupLabel, "keydown", (event) => {
        if (this.editingNodeId !== node.id) return;
        event.stopPropagation();
        const keyEvent = event as KeyboardEvent;
        if ((keyEvent.key === "Enter" && !keyEvent.shiftKey) || keyEvent.key === "Escape") { event.preventDefault(); this.commitGroupLabel(node.id); }
      }, rootDisposers);
      this.bind(groupLabel, "blur", () => { if (this.editingNodeId === node.id) this.commitGroupLabel(node.id); }, rootDisposers);
    }
    if (labelEl) this.bind(labelEl, "pointerdown", (event) => event.stopPropagation(), rootDisposers);
    const fileKey = node.type === "file" ? `${node.file}|${node.subpath ?? ""}` : "";
    const m: MountedNode = {
      id: node.id, node, el: root, contentEl: content, blockerEl: blocker, groupLabelEl: groupLabel, labelEl, labelControl, rootDisposers,
      contentDisposers: [], editor: null, inputControl: null, zIndex: node.type === "group" ? this.stacking.groupZIndex(node.width, node.height) : this.stacking.nextCardZIndex(),
      elevated: false, fileKind: node.type === "file" ? classifyFilePath(node.file) : "other", fileKey: node.type === "file" ? fileKey : "",
      fileResult: undefined, loadToken: 0, fitted: false, aspectSet: false, rendered: false, renderedEditing: false, renderedLod: false,
    };
    this.mounted.set(node.id, m); this.canvasEl.appendChild(root);
    return m;
  }

  private bind(target: EventTarget, type: string, listener: (event: Event) => void, disposers: Array<() => void>): void {
    target.addEventListener(type, listener); disposers.push(() => target.removeEventListener(type, listener));
  }

  private applyChrome(m: MountedNode): void {
    const node = m.node, selected = this.selectedIds?.has(m.id) ?? false;
    const soleSelected = this.soleSelectedId() === m.id, editing = this.editingNodeId === m.id;
    m.el.classList.toggle("is-selected", selected); m.el.classList.toggle("is-focused", soleSelected); m.el.classList.toggle("is-editing", editing); m.el.classList.toggle("canvas-node-group", node.type === "group");
    if (soleSelected && node.type !== "group" && !m.elevated) { m.zIndex = this.stacking.nextCardZIndex(); m.elevated = true; }
    else if (!soleSelected) m.elevated = false;
    m.el.style.zIndex = node.type === "group" ? String(this.stacking.groupZIndex(node.width, node.height)) : String(m.zIndex);
    const resolved = node.color ? resolveCanvasColor(node.color, DEFAULT_BORDER) : null;
    const themed = Boolean(resolved && resolved !== DEFAULT_BORDER);
    m.el.classList.toggle("is-themed", themed); if (themed && resolved) m.el.style.setProperty("--canvas-color", resolved); else m.el.style.removeProperty("--canvas-color");
    const border = themed ? `color-mix(in oklch, ${resolved} 70%, transparent)` : DEFAULT_BORDER;
    if (node.type === "group") {
      m.el.style.borderColor = border;
      m.el.style.backgroundColor = themed ? `color-mix(in oklch, ${resolved} 10%, transparent)` : "transparent";
      m.el.style.boxShadow = selected ? `0 0 0 2px ${themed ? resolved : "var(--sat-accent-primary)"}` : "none";
    } else {
      m.el.style.borderColor = selected && !themed ? "var(--sat-accent-primary)" : border;
      m.el.style.backgroundColor = themed ? `color-mix(in oklch, ${resolved} 7%, var(--sat-editor-background))` : "var(--sat-editor-background)";
      const ring = selected ? (themed ? resolved : "var(--sat-accent-primary)") : null;
      const inset = themed ? `inset 0 0 0 1px ${border}` : "";
      m.el.style.boxShadow = ring ? `0 0 0 2px ${ring}${inset ? `, ${inset}` : ""}, var(--sat-shadow-md)` : themed ? `${inset}, var(--sat-shadow-md)` : "var(--sat-shadow-md)";
    }
    if (m.blockerEl) {
      const hidden = soleSelected && !m.el.classList.contains("is-dragging");
      m.blockerEl.style.display = hidden ? "none" : "block"; m.blockerEl.style.pointerEvents = hidden ? "none" : "auto";
    }
    if (m.groupLabelEl) {
      if (editing) { m.groupLabelEl.contentEditable = "true"; m.groupLabelEl.style.display = ""; }
      else { m.groupLabelEl.contentEditable = "false"; const label = node.type === "group" ? (node.label ?? "") : ""; if (m.groupLabelEl.textContent !== label) m.groupLabelEl.textContent = label; m.groupLabelEl.style.display = label ? "" : "none"; }
    }
    this.updateLabel(m);
  }

  private updateLabel(m: MountedNode): void {
    if (!m.labelEl) return;
    let text = "";
    if (m.node.type === "file") {
      const folder = m.fileResult?.kind === "folder" ? m.fileResult.name : undefined;
      const base = folder ?? (stemOf(m.node.file) || m.node.file);
      text = m.node.subpath ? `${base} ${m.node.subpath}` : base;
    } else if (m.node.type === "link") text = linkLabel(m.node.url);
    if (m.labelEl.textContent !== text) m.labelEl.textContent = text;
  }

  private clearContent(m: MountedNode): void {
    m.editor?.destroy(); m.editor = null; m.inputControl?.destroy(); m.inputControl = null;
    for (const dispose of m.contentDisposers.splice(0)) dispose();
    m.contentEl.replaceChildren(); m.contentEl.className = "canvas-node-content"; m.contentEl.style.pointerEvents = "";
  }

  private renderContent(m: MountedNode): void {
    const editing = this.editingNodeId === m.id, lod = this.shouldLod(m, editing);
    this.clearContent(m); m.renderedEditing = editing; m.renderedLod = lod;
    if (lod) {
      const placeholder = el("div", "canvas-node-placeholder", "width:100%;height:100%;background-color:var(--sat-surface-2)");
      placeholder.setAttribute("aria-label", "Canvas card content not loaded"); m.contentEl.appendChild(placeholder); return;
    }
    const node = m.node;
    if (node.type === "text") this.renderText(m, node.text, editing);
    else if (node.type === "file") { this.startFileLoad(m); this.renderFile(m); }
    else if (node.type === "link") this.renderLink(m, node, editing);
    else this.renderGroup(m, node);
    this.updateLabel(m);
  }

  private renderText(m: MountedNode, text: string, editing: boolean): void {
    if (!editing) { renderCanvasCardPreview(m.contentEl, text); return; }
    const host = el("div", "canvas-card-editor", "width:100%;height:100%");
    m.contentEl.appendChild(host);
    m.editor = mountCanvasCardEditor(host, {
      initialText: text, onCommit: (value) => this.commitText(m.id, value), onCancel: () => this.finishEditing(m.id),
    });
  }

  private renderLink(m: MountedNode, node: LinkNode, editing: boolean): void {
    if (editing) {
      const inputControl = mountVanillaInput({
        defaultValue: node.url, ariaLabel: "Web page address", className: "canvas-link-input sat-type-compact",
        attributes: { type: "text", placeholder: "https://example.com" },
      });
      const input = inputControl.element as HTMLInputElement;
      input.value = node.url;
      css(input, "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:var(--sat-radius-md);border:1px solid var(--sat-accent-fill);background-color:var(--sat-editor-background);color:var(--sat-text-primary);outline:none;font-family:var(--sat-font-sans)");
      const wrap = el("div", "canvas-link-edit", "width:100%;height:100%;box-sizing:border-box;display:flex;align-items:center;padding:16px 20px");
      wrap.appendChild(input); m.contentEl.appendChild(wrap); m.inputControl = inputControl;
      let done = false;
      const commit = (): void => { if (done) return; done = true; this.commitUrl(m.id, input.value); };
      this.bind(input, "keydown", (event) => {
        event.stopPropagation();
        const key = (event as KeyboardEvent).key;
        if (key === "Enter" || key === "Escape") { event.preventDefault(); commit(); }
      }, m.contentDisposers);
      this.bind(input, "blur", commit, m.contentDisposers);
      this.bind(input, "pointerdown", (event) => event.stopPropagation(), m.contentDisposers);
      return;
    }
    if (hasValidUrl(node.url)) {
      const iframe = el("iframe", "canvas-link", "width:100%;height:100%;border:0;display:block");
      iframe.src = node.url; iframe.title = linkLabel(node.url);
      iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-presentation");
      iframe.setAttribute("loading", "lazy"); m.contentEl.appendChild(iframe); return;
    }
    const empty = el("div", "canvas-link-empty sat-type-compact", "width:100%;height:100%;display:flex;align-items:center;justify-content:center;background-color:var(--sat-surface-2);color:var(--sat-text-muted)");
    empty.textContent = "Double-click to set website URL"; m.contentEl.appendChild(empty);
  }

  private renderGroup(m: MountedNode, node: Extract<CanvasNode, { type: "group" }>): void {
    m.contentEl.style.pointerEvents = "none";
    const background = node.background?.trim();
    if (!background) return;
    const url = this.options.resolveAsset?.(background) ?? background;
    const bg = el("div", "canvas-group-background", `position:absolute;inset:0;pointer-events:none;border-radius:inherit;background-image:url("${url.replace(/"/g, '\\"')}");background-position:center`);
    const style = node.backgroundStyle ?? "cover";
    if (style === "repeat") { bg.style.backgroundRepeat = "repeat"; bg.style.backgroundSize = "auto"; }
    else if (style === "ratio") { bg.style.backgroundRepeat = "no-repeat"; bg.style.backgroundSize = "contain"; }
    else { bg.style.backgroundRepeat = "no-repeat"; bg.style.backgroundSize = "cover"; }
    m.contentEl.appendChild(bg);
  }

  private startFileLoad(m: MountedNode): void {
    const node = m.node;
    if (node.type !== "file") return;
    const key = `${node.file}|${node.subpath ?? ""}`;
    if (m.fileKey === key && m.loadToken > 0) return;
    m.fileKey = key; m.fileResult = undefined; m.fileKind = classifyFilePath(node.file);
    m.fitted = false; m.aspectSet = false; m.el.style.aspectRatio = ""; m.loadToken += 1;
    const token = m.loadToken, loader = this.options.loadFile;
    if (!loader) { m.fileResult = { kind: "unsupported", name: stemOf(node.file) || node.file }; return; }
    const applyResult = (result: CanvasFileLoadResult): boolean => {
      if (this.destroyed || m.loadToken !== token || this.mounted.get(m.id) !== m) return false;
      m.fileResult = result;
      if (result.kind === "media") m.fileKind = result.mediaType;
      else if (result.kind === "markdown") m.fileKind = "markdown";
      return true;
    };
    const finish = (result: CanvasFileLoadResult): void => {
      if (!applyResult(result)) return;
      this.updateLabel(m); this.renderContent(m); this.applyChrome(m);
    };
    try {
      const loaded = loader(node);
      if (isPromiseLike(loaded)) loaded.then(finish, (error: unknown) => finish({ kind: "error", message: String(error) }));
      else applyResult(loaded);
    } catch (error) { applyResult({ kind: "error", message: String(error) }); }
  }

  private renderFile(m: MountedNode): void {
    const node = m.node;
    if (node.type !== "file") return;
    const result = m.fileResult;
    if (!result) { this.renderFileMessage(m, "Loading..."); return; }
    if (result.kind === "markdown") { renderCanvasCardPreview(m.contentEl, result.content); return; }
    if (result.kind === "error") { this.renderFileMessage(m, `Could not load note (${result.message})`); return; }
    if (result.kind === "folder") { this.renderFileMessage(m, result.name); return; }
    if (result.kind === "unsupported") { this.renderFileMessage(m, result.name ?? (stemOf(node.file) || node.file)); return; }
    this.renderMedia(m, result);
  }

  private renderFileMessage(m: MountedNode, text: string): void {
    const msg = el("div", "canvas-file-message sat-type-compact", "width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;color:var(--sat-text-muted);text-align:center");
    msg.textContent = text; m.contentEl.appendChild(msg);
  }

  private renderMedia(m: MountedNode, result: Extract<CanvasFileLoadResult, { kind: "media" }>): void {
    const node = m.node;
    if (node.type !== "file") return;
    const name = result.name ?? (stemOf(node.file) || node.file);
    if (result.mediaType === "image") {
      const img = el("img", "canvas-file-image", "width:100%;height:100%;object-fit:contain;display:block;user-select:none");
      img.src = result.url; img.alt = name; img.draggable = false; img.loading = "lazy";
      this.bind(img, "load", () => this.handleMediaFit(m, img.naturalWidth, img.naturalHeight), m.contentDisposers);
      m.contentEl.appendChild(img); return;
    }
    if (result.mediaType === "video") {
      const video = el("video", "canvas-file-video", "width:100%;height:100%;object-fit:contain;display:block");
      video.src = result.url; video.controls = true; video.preload = "metadata";
      const track = document.createElement("track"); track.kind = "captions"; video.appendChild(track);
      this.bind(video, "loadedmetadata", () => this.handleMediaFit(m, video.videoWidth, video.videoHeight), m.contentDisposers);
      m.contentEl.appendChild(video); return;
    }
    if (result.mediaType === "audio") {
      const wrap = el("div", "canvas-file-audio-wrap", "width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:0 8px;box-sizing:border-box");
      const audio = el("audio", "canvas-file-audio", "width:100%");
      audio.src = result.url; audio.controls = true; audio.preload = "metadata";
      this.bind(audio, "loadedmetadata", () => this.handleAudioFit(m, audio), m.contentDisposers);
      wrap.appendChild(audio); m.contentEl.appendChild(wrap); return;
    }
    const iframe = el("iframe", "canvas-file-pdf", "width:100%;height:100%;border:0;display:block");
    iframe.src = result.url; iframe.title = name; m.contentEl.appendChild(iframe);
  }

  private handleMediaFit(m: MountedNode, naturalWidth: number, naturalHeight: number): void {
    if (m.node.type !== "file") return;
    if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) return;
    if (!m.aspectSet) { m.aspectSet = true; m.el.style.aspectRatio = String(naturalWidth / naturalHeight); }
    if (m.fitted) return;
    const node = m.node;
    if (Math.round(node.width) !== DEFAULT_MEDIA_SIZE || Math.round(node.height) !== DEFAULT_MEDIA_SIZE) return;
    const fit = fitMediaSize(naturalWidth, naturalHeight, node.width, node.height);
    if (!fit) return;
    m.fitted = true; this.options.onAutoResize?.(m.id, fit.width, fit.height);
  }

  private handleAudioFit(m: MountedNode, audio: HTMLAudioElement): void {
    if (m.fitted || m.node.type !== "file") return;
    m.fitted = true; this.options.onAutoResize?.(m.id, m.node.width, audio.clientHeight || COMPACT_AUDIO_HEIGHT);
  }

  private commitActiveEditing(): void {
    const id = this.editingNodeId;
    if (!id) return;
    const m = this.mounted.get(id);
    if (!m) { this.editingNodeId = null; return; }
    if (m.node.type === "text" && m.editor) { this.commitText(id, m.editor.getValue()); return; }
    if (m.node.type === "link" && m.inputControl) { this.commitUrl(id, (m.inputControl.element as HTMLInputElement).value); return; }
    if (m.node.type === "group" && m.groupLabelEl) { this.commitGroupLabel(id); return; }
    this.finishEditing(id);
  }

  private commitText(id: string, value: string): void {
    const m = this.mounted.get(id);
    if (!m || m.node.type !== "text") return;
    m.node = { ...m.node, text: value }; this.finishEditing(id); this.options.onTextCommit?.(id, value);
  }

  private commitUrl(id: string, raw: string): void {
    const m = this.mounted.get(id);
    if (!m || m.node.type !== "link") return;
    const url = normalizeUrl(raw);
    m.node = { ...m.node, url }; this.finishEditing(id); this.options.onUrlCommit?.(id, url);
  }

  private commitGroupLabel(id: string): void {
    const m = this.mounted.get(id);
    if (!m || m.node.type !== "group") return;
    const label = m.groupLabelEl?.textContent?.trim() ?? "";
    m.node = { ...m.node, label }; this.finishEditing(id); this.options.onGroupLabelCommit?.(id, label);
  }

  private finishEditing(id: string): void {
    if (this.editingNodeId !== id) return;
    this.editingNodeId = null; this.options.onEditingChange?.(null);
    const m = this.mounted.get(id);
    if (!m) return;
    this.applyChrome(m); this.renderContent(m);
  }

  private focusGroupLabel(labelEl: HTMLDivElement): void {
    labelEl.focus();
    try {
      const selection = window.getSelection();
      if (!selection) return;
      const range = document.createRange();
      range.selectNodeContents(labelEl); selection.removeAllRanges(); selection.addRange(range);
    } catch { return; }
  }
  private detachNode(id: string): void {
    const m = this.mounted.get(id);
    if (!m) return;
    this.mounted.delete(id); m.loadToken += 1; this.clearContent(m);
    for (const dispose of m.rootDisposers.splice(0)) dispose();
    m.labelControl?.destroy(); m.el.remove();
  }
}
