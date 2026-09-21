/**
 * Declarative CM6 Extension Runtime (ADR-056 / Gap E1).
 *
 * Reconstructs real CM6 Extensions from JSON specs emitted by WASM plugins
 * via `editor::register-extension`.
 */
import { Facet, RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  keymap,
} from "@codemirror/view";
import { registerBlockWidget } from "./block-widgets/registry";
import { pluginBlockWidgetSpec } from "./block-widgets/plugin-block-widget";

export { pluginBlockWidgetSpec } from "./block-widgets/plugin-block-widget";

export type SpecRange = [from: number, to: number];

export interface DecorationSpec {
  kind: "decoration";
  ranges: SpecRange[];
  class?: string;
  widget?: {
    tag: string;
    html: string;
    width?: number;
  };
  side?: -1 | 1;
}

export interface KeymapSpec {
  kind: "keymap";
  bindings: Array<{
    key: string;
    command: string;
    when?: string;
  }>;
}

export interface StateFieldSpec {
  kind: "state-field";
  id: string;
  initial?: unknown;
  decorations?: {
    lineClass?: string;
    linePattern?: string;
  };
}

export interface ViewPluginSpec {
  kind: "view-plugin";
  id: string;
  events?: Array<{
    on: "update" | "create" | "destroy";
  }>;
}

export interface PluginBlockWidgetSpec {
  kind: "block-widget";
  /** Fence info token this widget claims, e.g. "x-name" (backtick fences only). */
  tag: string;
  /** Optional scoping class on the widget container. */
  className?: string;
  /** Optional sanitized HTML wrapper; `{{body}}` is replaced by the escaped body. */
  template?: string;
}

export type ExtensionSpec =
  | DecorationSpec
  | KeymapSpec
  | StateFieldSpec
  | ViewPluginSpec
  | PluginBlockWidgetSpec;

export interface PluginExtensionBundle {
  pluginId: string;
  extensions: ExtensionSpec[];
}

export interface PluginExtensionOptions {
  onCommand?: (commandId: string) => void;
}

class PluginDomWidget extends WidgetType {
  constructor(
    private readonly html: string,
    private readonly tag: string,
    private readonly width?: number,
  ) {
    super();
  }

  toDOM() {
    const el = document.createElement(this.tag);
    el.innerHTML = this.html;
    if (this.width) el.style.width = `${this.width}px`;
    return el;
  }

  eq(other: PluginDomWidget) {
    return (
      this.html === other.html &&
      this.tag === other.tag &&
      this.width === other.width
    );
  }
}

const pluginDecorationFacet = Facet.define<DecorationSpec[], DecorationSpec[]>({
  combine: (values) => values.flat(),
});

function decorationSpecToExtension(spec: DecorationSpec): Extension {
  if (spec.widget) {
    const widgetConfig = spec.widget;
    const side = spec.side ?? 1;
    return EditorView.decorations.compute([pluginDecorationFacet], (state) => {
      const specs = state.facet(pluginDecorationFacet);
      const builder = new RangeSetBuilder<Decoration>();
      for (const s of specs) {
        if (s !== spec || !s.widget) continue;
        for (const [from] of s.ranges) {
          const deco = Decoration.widget({
            widget: new PluginDomWidget(
              widgetConfig.html,
              widgetConfig.tag,
              widgetConfig.width,
            ),
            side,
          });
          builder.add(from, from, deco);
        }
      }
      return builder.finish();
    });
  }

  return EditorView.decorations.compute([pluginDecorationFacet], (state) => {
    const specs = state.facet(pluginDecorationFacet);
    const builder = new RangeSetBuilder<Decoration>();
    for (const s of specs) {
      if (s !== spec || !s.class) continue;
      for (const [from, to] of s.ranges) {
        const deco = Decoration.mark({
          class: s.class,
          inclusive: s.side === 1,
        });
        builder.add(from, to, deco);
      }
    }
    return builder.finish();
  });
}

function keymapSpecToExtension(
  spec: KeymapSpec,
  options?: PluginExtensionOptions,
): Extension {
  return keymap.of(
    spec.bindings.map((b) => ({
      key: b.key,
      run: (_view: EditorView) => {
        if (options?.onCommand) {
          options.onCommand(b.command);
        }
        return true;
      },
      preventDefault: true,
    })),
  );
}

function stateFieldSpecToExtension(spec: StateFieldSpec): Extension {
  if (spec.decorations?.linePattern && spec.decorations.lineClass) {
    const pattern = spec.decorations.linePattern;
    const lineClass = spec.decorations.lineClass;
    return EditorView.decorations.compute([], (state) => {
      let regex: RegExp;
      try {
        regex = new RegExp(pattern, "gm");
      } catch {
        return Decoration.none;
      }
      const builder = new RangeSetBuilder<Decoration>();
      const doc = state.doc;
      for (let i = 1; i <= doc.lines; i++) {
        const line = doc.line(i);
        regex.lastIndex = 0;
        if (regex.test(line.text)) {
          builder.add(
            line.from,
            line.from,
            Decoration.line({ class: lineClass }),
          );
        }
      }
      return builder.finish();
    });
  }
  return [];
}

function viewPluginSpecToExtension(spec: ViewPluginSpec): Extension {
  if (!spec.events?.length) return [];
  return ViewPlugin.fromClass(
    class {
      constructor(_view: EditorView) {}
      update(_update: ViewUpdate) {}
      destroy() {}
    },
  );
}

/**
 * Reconstruct real CM6 extensions from a plugin extension bundle or list of specs.
 */
export function buildPluginExtensions(
  bundleOrSpecs: PluginExtensionBundle | ExtensionSpec[],
  options?: PluginExtensionOptions,
): Extension[] {
  const specs = Array.isArray(bundleOrSpecs)
    ? bundleOrSpecs
    : bundleOrSpecs.extensions;

  const decoSpecs = specs.filter(
    (e): e is DecorationSpec => e.kind === "decoration",
  );
  const exts: Extension[] = [];

  for (const spec of specs) {
    switch (spec.kind) {
      case "decoration":
        exts.push(decorationSpecToExtension(spec));
        break;
      case "keymap":
        exts.push(keymapSpecToExtension(spec, options));
        break;
      case "state-field":
        exts.push(stateFieldSpecToExtension(spec));
        break;
      case "view-plugin":
        exts.push(viewPluginSpecToExtension(spec));
        break;
      case "block-widget":
        if (typeof spec.tag === "string" && spec.tag.trim()) {
          exts.push(
            registerBlockWidget(
              pluginBlockWidgetSpec({
                tag: spec.tag,
                className: spec.className,
                template: spec.template,
              }),
            ),
          );
        }
        break;
      default:
        break;
    }
  }

  if (decoSpecs.length > 0) {
    exts.push(pluginDecorationFacet.of(decoSpecs));
  }

  return exts;
}

/**
 * Parses raw JSON payload into typed ExtensionSpec.
 */
export function parsePluginExtension(
  specKind: string,
  jsonPayload: string,
): ExtensionSpec | null {
  try {
    const parsed = JSON.parse(jsonPayload);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      kind: specKind as ExtensionSpec["kind"],
      ...parsed,
    };
  } catch {
    return null;
  }
}
