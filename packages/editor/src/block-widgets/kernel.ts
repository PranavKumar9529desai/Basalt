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
import {
  blockWidgetSpecsFacet,
  type AnyBlockWidgetSpec,
  type BlockUi,
  type BlockWidgetSpec,
} from "./contract";
import {
  Controller,
  controllers,
  controllersByView,
  controllersFor,
  type Descriptor,
} from "./controller";
import { blockRootClassFacet } from "./contract";
import { warnOnBlockRootVerticalMargin } from "./root-geometry";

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

export class BlockWidget extends WidgetType {
  constructor(readonly descriptor: Descriptor) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof BlockWidget &&
      other.descriptor.specId === this.descriptor.specId &&
      other.descriptor.key === this.descriptor.key &&
      other.descriptor.mode === this.descriptor.mode
    );
  }

  get estimatedHeight(): number {
    return this.descriptor.height;
  }

  ignoreEvent(): boolean {
    return this.descriptor.events === "own";
  }

  toDOM(view: EditorView): HTMLElement {
    rebuildStats.toDom += 1;
    const el = new Controller(view, this.descriptor).mount();
    const rootClass = view.state.facet(blockRootClassFacet)?.(
      view.state,
      this.descriptor.source.from,
    );
    if (rootClass) el.classList.add(...rootClass.split(/\s+/));
    if (import.meta.env.DEV) {
      warnOnBlockRootVerticalMargin(el, this.descriptor.specId);
    }
    return el;
  }

  updateDOM(dom: HTMLElement): boolean {
    const controller = controllers.get(dom);
    if (!controller) return false;
    if (
      controller.descriptor.specId !== this.descriptor.specId ||
      controller.descriptor.key !== this.descriptor.key ||
      controller.descriptor.mode !== this.descriptor.mode
    ) {
      // Identity is specId + key + mode. A live-only DOM (reveal button, table
      // chrome) must never be adopted by a reading-mode widget.
      return false;
    }
    controller.adopt(this.descriptor);
    return true;
  }

  destroy(dom: HTMLElement): void {
    controllers.get(dom)?.dispose();
  }
}

// ---------------------------------------------------------------------------
// Invalidation
// ---------------------------------------------------------------------------

const invalidateBlockWidgetsEffect = StateEffect.define<null>();

/** Re-run every mounted data request of this view. A dispatch (precedent:
 *  `requestPreviewRebuild`), never a module-level instance registry. */
export function invalidateBlockWidgets(view: EditorView): void {
  view.dispatch({ effects: invalidateBlockWidgetsEffect.of(null) });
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
      if (live) for (const controller of live) controller.remap(update.changes);
    }
    let invalidated = false;
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (effect.is(invalidateBlockWidgetsEffect)) invalidated = true;
      }
    }
    if (!invalidated) return;
    const set = controllersByView.get(this.view);
    if (!set) return;
    // Snapshot: `refresh` can synchronously remount, and a remount failure
    // removes the controller from this set.
    for (const controller of Array.from(set)) controller.refresh();
  }

  destroy(): void {
    const set = controllersByView.get(this.view);
    controllersByView.delete(this.view);
    if (!set) return;
    // Snapshot: `dispose` deletes from this set.
    for (const controller of Array.from(set)) controller.dispose();
  }
}

const blockWidgetKernel = ViewPlugin.fromClass(KernelPlugin);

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
