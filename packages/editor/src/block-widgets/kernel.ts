/**
 * Block-widget kernel (ADR-015 rule 14).
 *
 * A block widget replaces a syntax-node-matched block on screen while the
 * document text stays untouched. This module owns the lifecycle contributors
 * used to copy: construction, `eq`, `updateDOM`, `estimatedHeight`,
 * `ignoreEvent`, `destroy`, and invalidation.
 *
 * ## Why the state lives in a WeakMap keyed by the DOM element
 *
 * CodeMirror binds the *new* widget instance to the *old* DOM
 * (`@codemirror/view` dist `index.js:2547`) and never destroys a
 * `Reused.DOM` tile (`:3442-3449`), so instance-keyed state is wrong and
 * `destroy()` runs on an instance that was never registered. The element is
 * the only identity shared by both instances, therefore one
 * `WeakMap<Element, Controller>`.
 *
 * ## Why `updateDOM` validates the descriptor
 *
 * With one shared widget class, CM's reuse pass can offer *any* widget's DOM
 * in the same line bucket (`index.js:2527-2541` matches on `constructor ==`
 * then `updateDOM`). Adopting it without checking id + key + mode would put
 * the wrong content on screen.
 */
import {
  StateEffect,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
} from "@codemirror/view";
import {
  createEditorCapabilities,
  type EditorCapabilities,
} from "../capabilities";
import { rebuildStats } from "../perf/rebuild-stats";
import { ledgerEnabled, recordWidget } from "../perf/lens/ledger";
import { notePhaseSpan } from "../perf/lens/spans";
import {
  blockShellClassFacet,
  blockWidgetSpecsFacet,
  type AnyBlockWidgetSpec,
  type BlockUi,
  type BlockWidgetSpec,
} from "./contract";
import { BLOCK_WIDGET_FRAME_THEME } from "./frame-theme";
import {
  Controller,
  controllers,
  controllersByView,
  controllersFor,
  type Descriptor,
} from "./controller";
import { warnOnBlockFrameVerticalMargin } from "./root-geometry";
import { embedFieldsFor } from "../input/embed-utils";
import {
  setWidgetSpan,
  syncWidgetSelection,
} from "../input/widget-selection-overlay";
import { setObjectFocus } from "../input/object-focus";
import { setWidgetPlacement } from "../input/widget-placement";
import type { EmbedField } from "../input/embed-contract";
import {
  EMBED_MIN_WIDTH,
  EMBED_RESIZE_STEP,
  declaredEmbedWidth,
  resetEmbedSyntaxWidth,
  updateEmbedSyntaxWithWidth,
} from "../input/embed-resize";

export function blockWidgetsFor(
  state: EditorState,
): readonly AnyBlockWidgetSpec[] {
  return state.facet(blockWidgetSpecsFacet);
}

export function defineBlockWidget<T>(spec: BlockWidgetSpec<T>): Extension {
  const theme = spec.theme
    ? Array.isArray(spec.theme)
      ? spec.theme
      : [spec.theme]
    : [];
  return [
    blockWidgetSpecsFacet.of(spec),
    blockWidgetKernel,
    ...theme,
  ];
}

/** The plugin-runtime seam: `plugin-runtime.ts` registers plugin widgets
 *  through this name. Identical to `defineBlockWidget`; new code should use
 *  that. */
export function registerBlockWidget<T>(spec: BlockWidgetSpec<T>): Extension {
  return defineBlockWidget(spec);
}

/**
 * The widget instance mounted for a controller's DOM. Mapping a decoration set
 * moves ranges but keeps their widget instances, so the kernel plugin uses this
 * link to carry the remapped descriptor back onto the widget.
 */
const widgetByController = new WeakMap<Controller, BlockWidget>();

export class BlockWidget extends WidgetType {
  /** Kernel-widget half of the embed-interaction contract: only specs that
   *  opt in (`selectable`) become targets of `findEmbedWidget`. */
  readonly embedSelectable: boolean;
  /** Follows the mounted controller across mapped edits. Widget instances
   *  survive `DecorationSet.map`, so without this their `from`/`to` (and
   *  source offsets) stay at the pre-edit values forever. */
  descriptor: Descriptor;
  constructor(descriptor: Descriptor) {
    super();
    this.descriptor = descriptor;
    this.embedSelectable =
      typeof descriptor.spec.selectable === "function"
        ? descriptor.spec.selectable(descriptor.source)
        : descriptor.spec.selectable === true;
    recordWidget(
      "construct",
      descriptor.specId,
      descriptor.key,
      descriptor.mode,
      descriptor.source.from,
      0,
    );
  }

  get from(): number {
    return this.descriptor.span.from;
  }

  get to(): number {
    return this.descriptor.span.to;
  }

  /** Source segments Enter/Tab select (`url`, `alias`, `width`). */
  fields(state: EditorState): EmbedField[] {
    if (!this.embedSelectable) return [];
    return embedFieldsFor(state, this.from, this.to);
  }

  /** Space on a selected image opens the same viewer the click path does.
   *  Resolve the controller by span: a reused DOM keeps the old widget
   *  instance's controller reference unset, so the instance cannot own it. */
  open(view: EditorView): void {
    if (!this.embedSelectable) return;
    for (const controller of controllersFor(view)) {
      if (controller.descriptor.span.from === this.from) {
        controller.openImage(this.mediaTarget());
        return;
      }
    }
  }

  /** `+`/`-`: rewrite the size suffix on the 25px grid the drag path snaps to. */
  resize(view: EditorView, steps: number): boolean {
    if (!this.embedSelectable) return false;
    const current = view.state.doc.sliceString(this.from, this.to);
    const width = declaredEmbedWidth(current);
    const next =
      steps > 0
        ? EMBED_RESIZE_STEP * (Math.floor(width / EMBED_RESIZE_STEP) + steps)
        : EMBED_RESIZE_STEP * (Math.ceil(width / EMBED_RESIZE_STEP) + steps);
    return this.rewrite(view, current, updateEmbedSyntaxWithWidth(
      current,
      Math.max(EMBED_MIN_WIDTH, next),
    ));
  }

  /** `0`: drop the size suffix, restoring the natural size. */
  resetSize(view: EditorView): boolean {
    if (!this.embedSelectable) return false;
    const current = view.state.doc.sliceString(this.from, this.to);
    return this.rewrite(view, current, resetEmbedSyntaxWidth(current));
  }

  private rewrite(view: EditorView, before: string, after: string): boolean {
    if (before === after) return false;
    view.dispatch({
      changes: { from: this.from, to: this.to, insert: after },
      selection: { anchor: this.from },
      effects: [
        setObjectFocus.of({ from: this.from, to: this.from + after.length }),
        EditorView.scrollIntoView(this.from, { y: "nearest" }),
      ],
      userEvent: "resize.media",
    });
    return true;
  }

  /** `probe.info` carries `!target` for embeds; markdown images carry the
   *  target bare. */
  private mediaTarget(): string {
    const info = this.descriptor.source.info;
    return info.startsWith("!") ? info.slice(1) : info;
  }

  eq(other: WidgetType): boolean {
    const same =
      other instanceof BlockWidget &&
      other.descriptor.specId === this.descriptor.specId &&
      other.descriptor.key === this.descriptor.key &&
      other.descriptor.mode === this.descriptor.mode &&
      // The beside-source copy has different chrome (no reveal chip, hidden
      // from screen readers): never reuse the collapsed widget's DOM for it.
      other.descriptor.source.revealed === this.descriptor.source.revealed &&
      // Its click selection is computed from the raw text, and the data key is
      // the trimmed LaTeX: a whitespace-only edit keeps the key but moves the
      // content span, so the descriptor must still be adopted.
      (!this.descriptor.source.revealed ||
        other.descriptor.source.text === this.descriptor.source.text);
    // Identity is the reuse contract: a hit means CM kept the existing DOM,
    // a miss forces a redraw decision (updateDOM may still adopt). Counting
    // here is what turns `toDom/widgets` into an attributable number.
    if (same) rebuildStats.eqHits += 1;
    else rebuildStats.eqMisses += 1;
    recordWidget(
      same ? "eqHit" : "eqMiss",
      this.descriptor.specId,
      this.descriptor.key,
      this.descriptor.mode,
      this.descriptor.source.from,
      0,
    );
    return same;
  }

  get estimatedHeight(): number {
    return this.descriptor.height;
  }

  ignoreEvent(): boolean {
    // A beside-source preview is not editable text: its click is handled by
    // the controller (select the source), so the editor keeps its hands off.
    return (
      this.descriptor.source.revealed || this.descriptor.events === "own"
    );
  }

  toDOM(view: EditorView): HTMLElement {
    rebuildStats.toDom += 1;
    // Wall time of the expensive span only. V8 self-time cannot attribute this
    // per spec: every widget shares one class, so the profiler reports the
    // shared function and a per-spec CPU table would be fiction.
    const startedAt = ledgerEnabled() ? performance.now() : 0;
    const controller = new Controller(view, this.descriptor);
    widgetByController.set(controller, this);
    const shellClass =
      view.state.facet(blockShellClassFacet)?.(
        view.state,
        this.descriptor.source.from,
        this.descriptor.source.to,
      ) ?? null;
    const el = controller.mount(shellClass);
    this.stampPlacement(el, view);
    if (this.embedSelectable) el.dataset.embedFrom = String(this.from);
    if (import.meta.env.DEV) {
      // The controller always returns the kernel frame; a theme or container
      // that puts a vertical margin on it shifts the height map.
      warnOnBlockFrameVerticalMargin(el, this.descriptor.specId);
    }
    const ms = startedAt ? performance.now() - startedAt : 0;
    notePhaseSpan("widget-dom", ms);
    recordWidget(
      "toDom",
      this.descriptor.specId,
      this.descriptor.key,
      this.descriptor.mode,
      this.descriptor.source.from,
      ms,
    );
    return el;
  }

  /** Only replacement widgets carry a source-span stamp; a beside-source
   *  preview is a mirror and stays out of pointer/selection geometry. */
  private stampPlacement(dom: HTMLElement, view?: EditorView): void {
    const preview = this.descriptor.source.revealed;
    setWidgetPlacement(dom, preview ? "preview" : "replace");
    if (preview) {
      setWidgetSpan(dom, undefined, undefined);
      return;
    }
    setWidgetSpan(dom, this.descriptor.span.from, this.descriptor.span.to);
    if (view) {
      syncWidgetSelection(
        dom,
        view.state,
        this.descriptor.span.from,
        this.descriptor.span.to,
      );
    }
  }

  updateDOM(dom: HTMLElement): boolean {
    const controller = controllers.get(dom);
    if (!controller) return false;
    if (this.embedSelectable) dom.dataset.embedFrom = String(this.from);
    if (
      controller.descriptor.specId !== this.descriptor.specId ||
      controller.descriptor.mode !== this.descriptor.mode ||
      controller.descriptor.source.revealed !==
        this.descriptor.source.revealed ||
      // A beside-source preview keeps its DOM across edits so the rendered
      // equation is patched, not destroyed and rebuilt per keystroke. Other
      // widgets key DOM identity on the content: a new key means new content.
      (controller.descriptor.key !== this.descriptor.key &&
        !this.descriptor.source.revealed)
    ) {
      // Identity is specId + key + mode. A live-only DOM (reveal button, table
      // chrome) must never be adopted by a reading-mode widget.
      return false;
    }
    const startedAt = ledgerEnabled() ? performance.now() : 0;
    controller.adopt(this.descriptor);
    widgetByController.set(controller, this);
    this.stampPlacement(dom);
    recordWidget(
      "updateDOM",
      this.descriptor.specId,
      this.descriptor.key,
      this.descriptor.mode,
      this.descriptor.source.from,
      startedAt ? performance.now() - startedAt : 0,
    );
    return true;
  }

  destroy(dom: HTMLElement): void {
    const controller = controllers.get(dom);
    if (!controller) return;
    widgetByController.delete(controller);
    const startedAt = ledgerEnabled() ? performance.now() : 0;
    controller.dispose();
    recordWidget(
      "destroy",
      controller.descriptor.specId,
      controller.descriptor.key,
      controller.descriptor.mode,
      controller.descriptor.source.from,
      startedAt ? performance.now() - startedAt : 0,
    );
  }
}

// ---------------------------------------------------------------------------
// Invalidation
// ---------------------------------------------------------------------------

const invalidateBlockWidgetsEffect = StateEffect.define<
  readonly string[] | null
>();

/** Re-run every mounted data request of this view. A dispatch (precedent:
 *  `requestPreviewRebuild`), never a module-level instance registry. */
export function invalidateBlockWidgets(view: EditorView): void {
  view.dispatch({ effects: invalidateBlockWidgetsEffect.of(null) });
}

/** Re-run only the data requests of widgets that display one of `paths`.
 *  Path-only buffer invalidation uses this so an edit to one embedded note
 *  does not re-run every mounted embed/query in the view. */
export function invalidateBlockWidgetsForPaths(
  view: EditorView,
  paths: Iterable<string>,
): void {
  const changed = [...paths];
  if (changed.length === 0) return;
  view.dispatch({ effects: invalidateBlockWidgetsEffect.of(changed) });
}

class KernelPlugin {
  constructor(readonly view: EditorView) {
    controllersFor(view);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) {
      // CM reuses a tile when `eq` holds and does not call `updateDOM` in that
      // path, so the mounted controller must follow the mapped span itself.
      const live = controllersByView.get(this.view);
      if (live) {
        for (const controller of live) {
          controller.remap(update.changes);
          const widget = widgetByController.get(controller);
          if (widget) widget.descriptor = controller.descriptor;
          if (controller.element) {
            setWidgetSpan(
              controller.element,
              controller.descriptor.span.from,
              controller.descriptor.span.to,
            );
            if (widget?.embedSelectable) {
              controller.element.dataset.embedFrom = String(
                controller.descriptor.span.from,
              );
            }
          } else {
            // The edit consumed the block; `remap` disposed the controller.
            widgetByController.delete(controller);
          }
        }
      }
    }
    let invalidated = false;
    const changedPaths = new Set<string>();
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (!effect.is(invalidateBlockWidgetsEffect)) continue;
        if (effect.value === null) {
          invalidated = true;
        } else {
          for (const path of effect.value) changedPaths.add(path);
        }
      }
    }
    if (!invalidated && changedPaths.size === 0) return;
    const set = controllersByView.get(this.view);
    if (!set) return;
    // Snapshot: `refresh` can synchronously remount, and a remount failure
    // removes the controller from this set.
    for (const controller of Array.from(set)) {
      if (invalidated || controller.displaysAnyPath(changedPaths)) {
        controller.refresh();
      }
    }
  }

  destroy(): void {
    const set = controllersByView.get(this.view);
    controllersByView.delete(this.view);
    if (!set) return;
    // Snapshot: `dispose` deletes from this set.
    for (const controller of Array.from(set)) controller.dispose();
  }
}

/** The frame theme travels with the kernel so every surface that mounts
 *  widgets — and every plugin that calls `defineBlockWidget` — gets the one
 *  measured box. */
const blockWidgetKernel = [
  BLOCK_WIDGET_FRAME_THEME,
  ViewPlugin.fromClass(KernelPlugin),
];

export { blockWidgetKernel };

/** The document capabilities of the view a widget is mounted in — internal,
 *  not part of the public barrel.
 *
 *  Consumption: the frontmatter panel (surgical property edits) and the table
 *  `</>` toggle (scroll snapshot + collapse). Both need the document, neither
 *  needs the view, so they receive the same capability bundle the composer
 *  uses instead of a hole into `EditorView` (ADR-099 §2). Do not add callers;
 *  contributors use `ui.edit` / `ui.reveal` / `ui.measure` / `ui.lineAt`. */
export function internalBlockCapabilities(
  ui: BlockUi<unknown>,
): EditorCapabilities {
  // Controller is the only implementation of BlockUi (constructed only by
  // this module), so the downcast is checked at its single construction site.
  const controller = ui as Controller;
  return createEditorCapabilities(controller.view);
}
