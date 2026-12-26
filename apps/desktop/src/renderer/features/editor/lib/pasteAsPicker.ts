import { Emitter } from "@workspace/ui";
import type {
  AmbiguousPasteRequest,
  AmbiguousPasteResolver,
  PasteRichChoice,
} from "@workspace/editor/paste-extension";

// Paste-As chooser state (VS Code PostEditWidget). Owned by the editor
// feature: the CM6 paste extension emits an ambiguous-paste request, the
// controller records it here, and the app-shell-rendered <PasteAsPicker/>
// resolves it. A plain module store + subscriber set — this is an event,
// not feature state that warrants a zustand store.
//
// The same store also carries what the paste *became* (`PasteOutcome`): the
// provenance line, the lane, and the non-blocking warnings. They share one
// surface on purpose — a paste has exactly one anchor, so a second
// notification system would double it.

export interface PendingPasteAs {
  request: AmbiguousPasteRequest;
  resolve: AmbiguousPasteResolver;
}

/** Lanes `basalt-paste::classify` can return. */
export type PasteLane = "markdown" | "inlineHtml" | "svgAsset" | "widgetAsset";

/** What the last paste actually became. Replaced by every new paste. */
export interface PasteOutcome {
  /** Page the copied HTML came from (advisory clipboard metadata). */
  sourceUrl: string | null;
  /** Normalizer lane; `null` until `normalize_paste` answers. */
  lane: PasteLane | null;
  /** Images the paste referenced that could not be written to the vault. */
  failedMedia: number;
  /** Interactive markup that had to be kept as Markdown. */
  widgetUnsupported: boolean;
}

/** Warnings are identified by kind so one dismissal clears all of them. */
export type PasteWarningId = "media" | "widget";

export interface PasteWarning {
  id: PasteWarningId;
  text: string;
}

export interface PasteChooserOption {
  id: PasteRichChoice;
  label: string;
  isDefault: boolean;
}

export interface PasteAsPickerStore {
  show(request: AmbiguousPasteRequest, resolve: AmbiguousPasteResolver): void;
  getPending(): PendingPasteAs | null;
  dismiss(): void;
  choose(choice: PasteRichChoice): void;
  subscribe(listener: () => void): () => void;
  begin(sourceUrl: string | null): number;
  recordOutcome(
    token: number,
    patch: Partial<Omit<PasteOutcome, "sourceUrl">>,
  ): void;
  isCurrent(token: number): boolean;
  getOutcome(): PasteOutcome | null;
  visibleWarnings(): PasteWarning[];
  dismissWarning(id: PasteWarningId): void;
  reset(): void;
  dispose(): void;
}

/** Owns one pending Paste-As request, provenance outcome, and warning set. */
export function createPasteAsPickerStore(): PasteAsPickerStore {
  let current: PendingPasteAs | null = null;
  let outcome: PasteOutcome | null = null;
  const dismissed = new Set<PasteWarningId>();
  let pasteToken = 0;
  const changeEmitter = new Emitter<void>();
  let disposed = false;

  const publish = () => {
    if (!disposed) changeEmitter.fire();
  };

  const store: PasteAsPickerStore = {
    show(request, resolve) {
      if (disposed) return;
      current = { request, resolve };
      publish();
    },
    getPending() {
      return disposed ? null : current;
    },
    dismiss() {
      if (disposed || !current) return;
      const { resolve } = current;
      current = null;
      publish();
      resolve(null);
    },
    choose(choice) {
      if (disposed || !current) return;
      const { resolve } = current;
      current = null;
      publish();
      resolve(choice);
    },
    subscribe(listener) {
      if (disposed) return () => {};
      const sub = changeEmitter.event(listener);
      return () => sub.dispose();
    },
    begin(sourceUrl) {
      pasteToken += 1;
      if (disposed) return pasteToken;
      outcome = {
        sourceUrl,
        lane: null,
        failedMedia: 0,
        widgetUnsupported: false,
      };
      dismissed.clear();
      publish();
      return pasteToken;
    },
    recordOutcome(token, patch) {
      if (disposed || token !== pasteToken || !outcome) return;
      outcome = { ...outcome, ...patch };
      publish();
    },
    isCurrent(token) {
      return !disposed && token === pasteToken;
    },
    getOutcome() {
      return disposed ? null : outcome;
    },
    visibleWarnings() {
      if (disposed) return [];
      return pasteWarnings(outcome).filter((warning) => !dismissed.has(warning.id));
    },
    dismissWarning(id) {
      if (disposed || dismissed.has(id)) return;
      dismissed.add(id);
      publish();
    },
    reset() {
      const pending = current;
      current = null;
      outcome = null;
      dismissed.clear();
      pasteToken += 1;
      publish();
      pending?.resolve(null);
    },
    dispose() {
      if (disposed) return;
      const pending = current;
      disposed = true;
      current = null;
      outcome = null;
      dismissed.clear();
      changeEmitter.dispose();
      pending?.resolve(null);
    },
  };
  return store;
}

let activePasteStore: PasteAsPickerStore | null = createPasteAsPickerStore();

/** Install the active vault runtime's paste-chooser store; null clears it. */
export function installPasteAsPickerStore(store: PasteAsPickerStore | null): void {
  activePasteStore = store;
}

/** Record the pending ambiguous paste. `resolve(null)` keeps the default;
 *  any PasteRichChoice swaps the just-inserted text for that flavor. */
export function showPasteAsPicker(
  request: AmbiguousPasteRequest,
  resolve: AmbiguousPasteResolver,
) {
  activePasteStore?.show(request, resolve);
}

/** Nothing pending — safe no-op. */
export function getPendingPasteAs(): PendingPasteAs | null {
  return activePasteStore?.getPending() ?? null;
}

/** Close without picking — the inserted default text stays. */
export function dismissPasteAsPicker() {
  activePasteStore?.dismiss();
}

/** Pick a flavor: swap the inserted text to that alternative. */
export function choosePasteAs(choice: PasteRichChoice) {
  activePasteStore?.choose(choice);
}

export function subscribePasteAsPicker(listener: () => void): () => void {
  return activePasteStore?.subscribe(listener) ?? (() => {});
}

const VENDOR_BY_HOST: Readonly<Record<string, string>> = {
  "claude.ai": "Claude",
  "chatgpt.com": "ChatGPT",
  "chat.openai.com": "ChatGPT",
  "gemini.google.com": "Gemini",
  "chat.deepseek.com": "DeepSeek",
  "perplexity.ai": "Perplexity",
};

/** Vendor display name for an exact host, else `null` (never substring).
 *  A leading `www.` is the only normalization — the rest must match whole. */
export function vendorForHost(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return VENDOR_BY_HOST[host] ?? null;
}

/** "Pasted from Claude", "Pasted from a web page", or `null` when nothing is
 *  known (no source URL, unparseable, or not http(s)). */
export function pasteProvenanceLabel(
  sourceUrl: string | null | undefined,
): string | null {
  if (!sourceUrl) return null;
  let url: URL;
  try {
    url = new URL(sourceUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const vendor = vendorForHost(url.hostname);
  return vendor ? `Pasted from ${vendor}` : "Pasted from a web page";
}

// // ── Chooser.

/** How the rich flavour is named once the lane is known. */
const RICH_LABEL: Readonly<Record<PasteLane, string>> = Object.freeze({
  markdown: "Markdown (cleaned)",
  inlineHtml: "Inline HTML",
  svgAsset: "SVG image",
  widgetAsset: "Keep interactive",
});

/**
 * The options this paste can actually honour. The request supplies the
 * resolvable ids (that is the fixpoint of the paste pipeline); the outcome
 * only relabels them and drops the ones it can no longer deliver — an option
 * that cannot apply is omitted, never shown disabled.
 */
export function pasteChooserOptions(
  request: AmbiguousPasteRequest,
  result: PasteOutcome | null,
): PasteChooserOption[] {
  const lane = result?.lane ?? null;
  const options: PasteChooserOption[] = [];
  const seen = new Set<PasteRichChoice>();
  for (const option of request.options) {
    if (seen.has(option.id)) continue;
    seen.add(option.id);
    // The widget lane has no save path yet, so "keep interactive" cannot be
    // honoured: the paste is kept as Markdown and only that is offered.
    if (option.id === "keep-formatting" && result?.widgetUnsupported) continue;
    const label =
      option.id === "keep-formatting" && lane ? RICH_LABEL[lane] : option.label;
    options.push({ id: option.id, label, isDefault: option.id === request.defaultId });
  }
  return options;
}


export function beginPaste(sourceUrl: string | null): number {
  return activePasteStore?.begin(sourceUrl) ?? 0;
}

/** Merge what the paste turned into. A stale token is a previous paste's
 *  leftovers and is dropped. */
export function recordPasteOutcome(
  token: number,
  patch: Partial<Omit<PasteOutcome, "sourceUrl">>,
): void {
  activePasteStore?.recordOutcome(token, patch);
}

/// True while `token` still belongs to the newest paste. Detached work (image
/// materialization) checks this before touching the document.
export function isPasteCurrent(token: number): boolean {
  return activePasteStore?.isCurrent(token) ?? false;
}

export function getPasteOutcome(): PasteOutcome | null {
  return activePasteStore?.getOutcome() ?? null;
}

export function pasteWarnings(result: PasteOutcome | null): PasteWarning[] {
  if (!result) return [];
  const warnings: PasteWarning[] = [];
  if (result.failedMedia > 0) {
    const count = result.failedMedia;
    warnings.push({
      id: "media",
      text: `${count} image${count === 1 ? "" : "s"} could not be saved — they may expire`,
    });
  }
  if (result.widgetUnsupported) {
    warnings.push({
      id: "widget",
      text: "Interactive content can't be embedded from a paste yet — kept as Markdown.",
    });
  }
  return warnings;
}

/** Warnings the user has not dismissed for the current paste. */
export function visiblePasteWarnings(): PasteWarning[] {
  return activePasteStore?.visibleWarnings() ?? [];
}

export function dismissPasteWarning(id: PasteWarningId): void {
  activePasteStore?.dismissWarning(id);
}
