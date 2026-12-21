import type { GlyphName } from "@workspace/ui/components/icons";
import type { ComposerStepSurface } from "../composer/types";
import type { OnPasteImageFn } from "../types";
import type { WriteChange } from "../write";

/** How an insert was triggered. A future trigger (the `+` gutter button)
 *  adds a kind here without touching entries. */
export type InsertInvocation =
  | { readonly kind: "slash"; readonly token: { readonly from: number; readonly to: number } }
  | { readonly kind: "menu" };

/** Host callbacks the engine may need, injected through `insertHostFacet`
 *  (seeded from `EditorConfig`) so the engine needs only the view. */
export interface InsertHostCapabilities {
  /** Open the host file picker; resolves with the chosen file's bytes, or
   *  `null` when the user cancels. */
  readonly pickImage?: () => Promise<{
    readonly data: Uint8Array;
    readonly filename: string;
  } | null>;
  /** Save picked bytes into the vault (the existing paste-image path). */
  readonly saveImage?: OnPasteImageFn;
}

/** Data the engine resolved about the invocation site. Pure recipe input —
 *  recipes never receive the view. */
export interface InsertRecipeContext {
  readonly invocation: InsertInvocation;
  /** The prompt answer (`"3x3"` for the table size picker), the saved image
   *  path, or `undefined` for entries that need neither. */
  readonly answer?: string;
  /** Whole-document text, materialized lazily on first read and cached for
   *  the rest of the recipe. Only full-document recipes (footnote numbering)
   *  read it; everything else works from the line/range fields. */
  readonly docText: string;
  /** Slash token range (mapped through edits while a prompt was open), or
   *  the caret for a menu invocation. */
  readonly insertFrom: number;
  readonly insertTo: number;
  /** Text the insert range must still contain (`expect` check). */
  readonly insertExpect?: string;
  readonly lineFrom: number;
  readonly lineTo: number;
  readonly lineText: string;
  /** Blockquote/indent prefix of the invocation line, without block markers. */
  readonly prefix: string;
  /** Line text between the block markers and the token/caret, marker-free. */
  readonly bodyBefore: string;
  /** True when only block markers (and the token) precede the insert point. */
  readonly isBare: boolean;
}

/** A pure description of the write an entry wants. The engine compiles it to
 *  one `applyWrite` plan; an explicit `changes` recipe (footnote) computes
 *  its positions from the context data itself. */
export type InsertRecipe =
  | { readonly kind: "block"; readonly text: string; readonly caretOffset: number }
  | {
      readonly kind: "inline";
      readonly text: string;
      readonly caretOffset: number;
      /** Start the wikilink completion after writing (Link entry). */
      readonly startCompletion?: boolean;
    }
  | { readonly kind: "paragraph" }
  | {
      readonly kind: "changes";
      readonly changes: readonly WriteChange[];
      readonly selectionAnchor: number;
    };

/** Data for a generic prompt step (ADR-0141): a future parameterized insert
 *  declares this and reuses the composer prompt host and overlay surfaces —
 *  no bespoke flow. */
export interface InsertPromptDescriptor {
  readonly surface: Exclude<ComposerStepSurface, "calendar" | "list" | "swatches">;
  readonly title: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly defaultValue?: string;
  /** Grid columns for the overlay's `grid` surface. */
  readonly gridColumns?: number;
}

export interface InsertMenuMetadata {
  readonly order: number;
  readonly label?: string;
  readonly separatorBefore?: boolean;
}

export type InsertGroup = "basic" | "common";

export interface InsertEntry {
  readonly id: string;
  readonly label: string;
  readonly aliases: readonly string[];
  readonly icon: GlyphName;
  readonly groups: readonly InsertGroup[];
  /** Right-aligned Markdown hint in list rows (`#`, `- [ ]`, `$$`). */
  readonly hint?: string;
  readonly menu?: InsertMenuMetadata;
  readonly prompt?: InsertPromptDescriptor;
  readonly requires?: readonly (keyof InsertHostCapabilities)[];
  recipe(ctx: InsertRecipeContext): InsertRecipe;
}
