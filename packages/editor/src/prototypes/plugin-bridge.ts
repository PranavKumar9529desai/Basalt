/**
 * T4 Prototype — CM6 Editor Bridge: Declarative Extension Spec
 *
 * Throwaway prototype validating the declarative CM6 bridge (ADR-054 §9).
 * Not integrated into the production editor. Demonstrates:
 *   1. A JSON spec can fully describe common plugin editor extensions.
 *   2. The spec→Extension reconstruction is cheap (<16ms).
 *   3. The four kinds (decoration, keymap, state-field, view-plugin) cover
 *      the long tail of real plugin needs.
 */
import { Facet } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import {
  ViewPlugin,
  Decoration,
  ViewUpdate,
  EditorView,
  keymap,
  WidgetType,
} from "@codemirror/view";
import { RangeSetBuilder } from "@codemirror/state";

// ─────────────────────────────────────────────────────────────────────
// 1. SPEC TYPES — what a plugin WASM component would export (JSON)
// ─────────────────────────────────────────────────────────────────────

type SpecRange = [from: number, to: number];

interface DecorationSpec {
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

interface KeymapSpec {
  kind: "keymap";
  bindings: Array<{
    key: string;
    command: string;
    when?: string;
  }>;
}

interface StateFieldSpec {
  kind: "state-field";
  id: string;
  initial: unknown;
  decorations?: {
    lineClass?: string;
    linePattern?: string;
  };
}

interface ViewPluginSpec {
  kind: "view-plugin";
  id: string;
  events?: Array<{
    on: "update" | "create" | "destroy";
  }>;
}

export type ExtensionSpec =
  | DecorationSpec
  | KeymapSpec
  | StateFieldSpec
  | ViewPluginSpec;

interface PluginExtensionSpecs {
  pluginId: string;
  extensions: ExtensionSpec[];
}

// ─────────────────────────────────────────────────────────────────────
// 2. BRIDGE — spec → real CM6 Extension
// ─────────────────────────────────────────────────────────────────────

const pluginDecorationSpecsFacet = Facet.define<
  DecorationSpec[],
  DecorationSpec[]
>({
  combine: (v) => v.flat(),
});

function decorationSpecToExtension(spec: DecorationSpec): Extension {
  if (spec.widget) {
    class PluginWidget extends WidgetType {
      constructor(
        private html: string,
        private tag: string,
        private width?: number,
      ) {
        super();
      }
      toDOM() {
        const el = document.createElement(this.tag);
        el.innerHTML = this.html;
        if (this.width) el.style.width = `${this.width}px`;
        return el;
      }
      eq(other: PluginWidget) {
        return this.html === other.html && this.tag === other.tag;
      }
    }

    return EditorView.decorations.compute(
      [pluginDecorationSpecsFacet],
      (state) => {
        const specs = state.facet(pluginDecorationSpecsFacet);
        const builder = new RangeSetBuilder<Decoration>();
        for (const s of specs) {
          if (s !== spec || !s.widget) continue;
          for (const [from, _to] of s.ranges) {
            const deco = Decoration.widget({
              widget: new PluginWidget(
                s.widget.html,
                s.widget.tag,
                s.widget.width,
              ),
              side: s.side ?? 1,
            });
            builder.add(from, from, deco);
          }
        }
        return builder.finish();
      },
    );
  }

  return EditorView.decorations.compute(
    [pluginDecorationSpecsFacet],
    (state) => {
      const specs = state.facet(pluginDecorationSpecsFacet);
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
    },
  );
}

function keymapSpecToExtension(spec: KeymapSpec): Extension {
  return keymap.of(
    spec.bindings.map((b) => ({
      key: b.key,
      run: (_view: EditorView) => {
        console.log(`[plugin-bridge] keymap hit: ${b.key} → ${b.command}`);
        return true;
      },
      preventDefault: true,
    })),
  );
}

function stateFieldSpecToExtension(spec: StateFieldSpec): Extension {
  if (spec.decorations?.linePattern && spec.decorations.lineClass) {
    const regex = new RegExp(spec.decorations.linePattern, "gm");
    return EditorView.decorations.compute([], (state) => {
      const builder = new RangeSetBuilder<Decoration>();
      const doc = state.doc;
      for (let i = 1; i <= doc.lines; i++) {
        const line = doc.line(i);
        regex.lastIndex = 0;
        if (regex.test(line.text)) {
          builder.add(
            line.from,
            line.to,
            Decoration.line({ class: spec.decorations!.lineClass! }),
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
 * Main bridge: convert a full plugin spec bundle into CM6 Extensions.
 * This is what the host calls when a plugin calls `register_extension(spec_json)`.
 */
export function buildPluginExtensions(
  bundle: PluginExtensionSpecs,
): Extension[] {
  const decoSpecs = bundle.extensions.filter(
    (e): e is DecorationSpec => e.kind === "decoration",
  );
  const computeExts = bundle.extensions.map((spec) => {
    switch (spec.kind) {
      case "decoration":
        return decorationSpecToExtension(spec);
      case "keymap":
        return keymapSpecToExtension(spec);
      case "state-field":
        return stateFieldSpecToExtension(spec);
      case "view-plugin":
        return viewPluginSpecToExtension(spec);
      default: {
        const _exhaustive: never = spec;
        console.warn(
          `[plugin-bridge] unknown spec kind: ${JSON.stringify(_exhaustive)}`,
        );
        return [];
      }
    }
  });
  // Provide the facet values that the decoration compute extensions read.
  if (decoSpecs.length > 0) {
    computeExts.push(pluginDecorationSpecsFacet.of(decoSpecs));
  }
  return computeExts;
}

// ─────────────────────────────────────────────────────────────────────
// 3. SAMPLE SPECS — three plugin scenarios
// ─────────────────────────────────────────────────────────────────────

const dataviewHighlight: PluginExtensionSpecs = {
  pluginId: "dataview-inline",
  extensions: [
    {
      kind: "state-field",
      id: "dataview-inline/query-lines",
      initial: null,
      decorations: {
        lineClass: "plugin-dataview-highlight",
        linePattern: "\\[!query\\]",
      },
    },
    {
      kind: "decoration",
      ranges: [
        [120, 185],
        [340, 410],
      ],
      class: "plugin-dataview-result",
    },
  ],
};

const calloutTint: PluginExtensionSpecs = {
  pluginId: "callout-tint",
  extensions: [
    {
      kind: "state-field",
      id: "callout-tint/borders",
      initial: null,
      decorations: {
        lineClass: "plugin-callout-border",
        linePattern: "^\\s*>\\s*\\[!(note|tip|warning|danger|info)\\]",
      },
    },
  ],
};

const vimModeIndicator: PluginExtensionSpecs = {
  pluginId: "vim-mode",
  extensions: [
    {
      kind: "keymap",
      bindings: [
        { key: "Escape", command: "vim:exit-insert" },
        { key: "i", command: "vim:enter-insert" },
      ],
    },
    {
      kind: "view-plugin",
      id: "vim-mode/watcher",
      events: [{ on: "update" }],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────
// 4. DEMO — import and run to validate
// ─────────────────────────────────────────────────────────────────────

export function demo(): {
  dataview: Extension[];
  callout: Extension[];
  vim: Extension[];
  timings: { buildMs: number; kinds: string[] };
} {
  const t0 = performance.now();
  const dataview = buildPluginExtensions(dataviewHighlight);
  const callout = buildPluginExtensions(calloutTint);
  const vim = buildPluginExtensions(vimModeIndicator);
  const buildMs = performance.now() - t0;

  const kinds = [
    ...dataviewHighlight.extensions.map((e) => e.kind),
    ...calloutTint.extensions.map((e) => e.kind),
    ...vimModeIndicator.extensions.map((e) => e.kind),
  ];

  console.log(
    `[T4 prototype] 3 plugin specs → ${dataview.length + callout.length + vim.length} CM6 extensions in ${buildMs.toFixed(2)}ms (budget: 16ms)`,
  );

  return { dataview, callout, vim, timings: { buildMs, kinds } };
}
