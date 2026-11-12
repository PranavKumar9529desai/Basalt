import type {
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { HighlightColorId } from "../input/formatting";

/**
 * One trigger source for the composer's single autocompletion `override`.
 *
 * Providers at the same caret position are tried in descending `priority`
 * order; the first non-null result wins and a `null` (or a rejected provider
 * being absent) falls through to the next. This is what lets an independent
 * plug-in add its own trigger without replacing the built-in wikilink/tag
 * sources (the `obsidian-tasks` #2780 failure mode).
 */
export interface ComposerProvider {
  /** Stable identity for diagnostics and registration bookkeeping. */
  readonly id: string;
  /** Higher runs first. Negative priorities run after the built-ins. */
  readonly priority: number;
  provide(context: CompletionContext): ComposerResult;
}

export type ComposerResult =
  | CompletionResult
  | null
  | Promise<CompletionResult | null>;

/**
 * How a flow commits. Eager writes every pick immediately (annotating an
 * existing line); staged accumulates picks and writes once (generating
 * content). The policy belongs to the flow because the two are good at
 * different things — and a staged session is plain data, which is the only
 * shape a plugin-authored flow can express (ADR-099 §3).
 */
export type ComposerPolicy = "eager" | "staged";

/**
 * How a step is drawn by the host overlay. `calendar` and `grid` are the
 * structure steps `@codemirror/autocomplete` cannot express; `list` is a
 * one-column grid with the same keyboard model.
 */
export type ComposerStepSurface = "calendar" | "grid" | "list" | "swatches";

/** Monochrome icon token for a pick. Hosts map it to their icon set; an
 *  unknown token renders nothing. Deliberately abstract — `packages/editor`
 *  has no UI dependency, and emoji signifiers stay in `insert` (the text that
 *  reaches the document). */
export type ComposerOptionIcon =
  | "chevrons-up"
  | "chevron-up"
  | "minus"
  | "chevron-down"
  | "chevrons-down";

/** One pick a step offers. `insert` is the Markdown text it contributes; an
 *  empty string means "skip this step". */
export interface ComposerOption {
  /** Value handed back to the resolver. */
  readonly id: string;
  readonly label: string;
  /** Leading monochrome icon; the host's presentation choice. */
  readonly icon?: ComposerOptionIcon;
  /** Color dot for a `swatches` step, from the shared highlight palette. */
  readonly swatch?: HighlightColorId;
  readonly insert: string;
}

export interface ComposerStep {
  readonly id: string;
  readonly title: string;
  readonly surface: ComposerStepSurface;
  readonly options: readonly ComposerOption[];
  /** Current value for `calendar` steps: the highlighted ISO date. */
  readonly value?: string;
}

/**
 * The document position a composer is anchored to, never a screen point: a
 * stored coordinate is stale after the first edit or scroll. `to` is where the
 * flow writes, and it is re-derived from the live line on every transaction.
 */
export interface ComposerAnchor {
  readonly from: number;
  readonly to: number;
  /** Which side of an insertion at `from` the anchor stays on. */
  readonly assoc: -1 | 1;
}

/** What the host overlay receives for one step. */
export interface ComposerStepRequest {
  readonly sessionId: number;
  readonly flowId: string;
  readonly policy: ComposerPolicy;
  readonly step: ComposerStep;
  /** The anchor as it was when this step opened. The live position is the
   *  one `observeRect` measures — report from that, never from these offsets
   *  (the user may type on the line while the step is open). */
  readonly anchor: ComposerAnchor;
  /** 1-based position of this step in the flow. */
  readonly index: number;
  /** Labels of the picks already accepted (staged flows; eager picks are in
   *  the document instead). */
  readonly draft: readonly string[];
  /**
   * Measure the anchor's screen rect. Fires once immediately, then on every
   * scroll, window resize, geometry change and document edit until
   * unsubscribed. `null` means the anchor is outside the viewport — the host
   * must not keep showing the overlay at a stale position.
   */
  observeRect(listener: (rect: DOMRect | null) => void): () => void;
}

/**
 * Accept a pick, or cancel the step with `null`. Eager flows leave earlier
 * picks in the document; staged flows roll the draft back. A stale resolver
 * (a click on a step the user already left) is ignored.
 */
export type ComposerResolve = (value: string | null) => void;

/** Why a session ended. `resolved` = the flow completed, `cancel` = the user
 *  dismissed it, `invalid` = the anchor line stopped being a valid target,
 *  `replaced` = another editor took the single composer slot. */
export type ComposerCloseReason =
  | "resolved"
  | "cancel"
  | "invalid"
  | "replaced";

/** Host callbacks for the body-level overlay. `packages/editor` never imports
 *  React; the app shell owns the pixels (ADR-099 §1). */
export interface ComposerHost {
  onComposerStep?(
    request: ComposerStepRequest,
    resolve: ComposerResolve,
  ): void;
  onComposerClose?(sessionId: number, reason: ComposerCloseReason): void;
}
