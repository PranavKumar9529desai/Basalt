/**
 * Basalt architecture enforcement rules for Oxlint (ESLint-compatible API).
 *
 * Encodes the four-layer dependency model from AGENTS.md as machine-checked
 * rules instead of documentation-only conventions:
 *
 *  1. no-cross-feature-imports  features/X must not import features/Y,
 *     except type-only imports from Y/types.ts.
 *  2. no-upward-layer-imports   features/ must not import upward into
 *     shared/, app-shell/, or routes/.
 *  3. packages-no-host-imports  packages/ primitives must never import the
 *     host runtime (electron) — ui/ stays backend-free.
 */

const SRC_FEATURES = "/apps/desktop/src/renderer/features/";
const FORBIDDEN_UPWARD = [
  "/apps/desktop/src/renderer/shared/",
  "/apps/desktop/src/renderer/app-shell/",
  "/apps/desktop/src/renderer/routes/",
];
const JS_EXT = /\.[cm]?[jt]sx?$/;

function toPosix(p) {
  return p.split("\\").join("/");
}

function featureOf(absPath) {
  const i = absPath.indexOf(SRC_FEATURES);
  if (i === -1) return null;
  const rest = absPath.slice(i + SRC_FEATURES.length);
  // Feature boundary is a slash OR end-of-path ("../tabs" barrel imports).
  const slash = rest.indexOf("/");
  return slash === -1 ? rest : rest.slice(0, slash);
}

function stripExtension(modulePath) {
  const withoutExt = modulePath.replace(JS_EXT, "");
  return withoutExt.replace(/\/index$/, "");
}

/** Resolve "./x/y" or "../../x/y" against the importing file's dir. */
function resolveRelative(specifier, importerAbsPath) {
  const segments = toPosix(importerAbsPath).split("/");
  segments.pop();
  for (const seg of specifier.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") {
      segments.pop();
    } else {
      segments.push(seg);
    }
  }
  return stripExtension(segments.join("/"));
}

function isTypeOnlyImport(node) {
  if (node.importKind === "type") return true;
  if (node.type === "ExportNamedDeclaration") return node.exportKind === "type";
  const specifiers = node.specifiers ?? [];
  return (
    specifiers.length > 0 &&
    specifiers.every(
      (s) => s.importKind === "type" || s.type === "ExportSpecifier",
    )
  );
}

function isTypesModuleOf(featureName, resolvedTarget) {
  return resolvedTarget.endsWith(`/features/${featureName}/types`);
}

const noCrossFeatureImports = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const fromFeature = featureOf(file);
    if (!fromFeature) return {};

    const check = (node, sourceValue) => {
      if (typeof sourceValue !== "string" || !sourceValue.startsWith("."))
        return;
      const target = resolveRelative(sourceValue, file);
      const toFeature = featureOf(target);
      if (!toFeature || toFeature === fromFeature) return;
      if (isTypesModuleOf(toFeature, target) && isTypeOnlyImport(node)) return;
      context.report({
        node,
        message:
          `Cross-feature import: features/${fromFeature} -> features/${toFeature}. ` +
          `Wiring must go through shared/ or app-shell/. Only type-only imports ` +
          `from features/${toFeature}/types.ts are allowed.`,
      });
    };

    return {
      ImportDeclaration(node) {
        check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value);
      },
    };
  },
};

const noUpwardLayerImports = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_FEATURES)) return {};

    const check = (node, sourceValue) => {
      if (typeof sourceValue !== "string" || !sourceValue.startsWith("."))
        return;
      const target = resolveRelative(sourceValue, file);
      const hit = FORBIDDEN_UPWARD.find(
        (layer) =>
          target.includes(layer) || target === layer.replace(/\/$/, ""),
      );
      if (!hit) return;
      const layerName = hit.split("/").filter(Boolean).pop();
      context.report({
        node,
        message: `Layer violation: features/ must not import ${layerName}/ (dependencies flow downward only).`,
      });
    };

    return {
      ImportDeclaration(node) {
        check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value);
      },
    };
  },
};

/**
 * Rule: no-deep-feature-imports
 *
 * Consumers OUTSIDE a feature must import only from that feature's barrel
 * (index.ts) — never from its internal directories (hooks/, lib/,
 * components/, store/, …). The barrel is the single legal public surface
 * (CONVENTIONS §1.5, AGENTS.md §3). The existing no-cross-feature-imports
 * rule fires only from INSIDE features; this closes the mirror direction
 * (shared/ → feature internals, routes/ → feature internals, …).
 *
 * Only the feature's types.ts (shared domain types) stays reachable for
 * type-only imports — the same carve-out no-cross-feature-imports uses.
 */
const FEATURE_INTERNAL_DIRS =
  /\/features\/[^/]+\/(?:hooks|lib|components|store|nodes|edges|state|canvas)\//;

const noDeepFeatureImports = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const fromFeature = featureOf(file);

    const check = (node, sourceValue) => {
      if (typeof sourceValue !== "string" || !sourceValue.startsWith("."))
        return;
      const target = resolveRelative(sourceValue, file);
      const toFeature = featureOf(target);
      if (!FEATURE_INTERNAL_DIRS.test(target)) return;
      // The importing file itself is inside the same feature: same-feature
      // internals are fine (hooks call each other, tests target modules).
      if (toFeature === fromFeature) return;
      if (isTypesModuleOf(toFeature, target) && isTypeOnlyImport(node)) return;
      context.report({
        node,
        message:
          `Deep import into features/${toFeature} internals from outside the ` +
          `feature. Import from features/${toFeature} (its index.ts barrel) ` +
          `instead — the barrel is the only legal public surface ` +
          `(CONVENTIONS §1.5). Type-only imports from its types.ts are the ` +
          `only carve-out.`,
      });
    };

    return {
      ImportDeclaration(node) {
        check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value);
      },
    };
  },
};

const packagesNoHostImports = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes("/packages/")) return {};

    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (typeof source !== "string" || source !== "electron") return;
        context.report({
          node,
          message: `packages/ must not import "electron" — primitives stay free of host-runtime/business state (AGENTS.md layer table).`,
        });
      },
    };
  },
};

/**
 * Rule: no-base-ui-imports-in-apps
 *
 * apps/desktop/src/renderer must never import @base-ui/react/* directly — all
 * headless primitives must flow through @workspace/ui/components/ui/*.
 * This prevents styling drift (CONVENTIONS §5.3 / ADR-002).
 */
const SRC_APPS = "/apps/desktop/src/renderer/";
const BASE_UI_IMPORT = /^@base-ui\/react/;

const noBaseUiImportsInApps = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_APPS)) return {};

    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (typeof source !== "string" || !BASE_UI_IMPORT.test(source)) return;
        context.report({
          node,
          message:
            `Direct @base-ui/react import in apps/. ` +
            `Use the shadcn wrapper from @workspace/ui/components/ui/ instead ` +
            `(CONVENTIONS §5.3). If the wrapper doesn't exist, add it to ` +
            `packages/ui/src/components/ui/ first.`,
        });
      },
    };
  },
};

/**
 * Rule: no-raw-button-in-apps
 *
 * Raw <button> elements in apps/desktop/src/renderer/ must use the shadcn Button
 * primitive instead (CONVENTIONS §5.3 / ADR-002).
 *
 * Exempt (add inline eslint-disable-next-line for these):
 *  - Modal backdrop buttons (aria-hidden="true", tabIndex={-1})
 *  - SplitPane resize sash
 *  - Editor-surface chrome (InlineTitle, ScrollContainer, StatusLine)
 */
const noRawButtonInApps = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_APPS)) return {};

    return {
      JSXElement(node) {
        const name = node.openingElement?.name;
        if (!name || name.type !== "JSXIdentifier" || name.name !== "button")
          return;
        context.report({
          node: node.openingElement,
          message:
            `Raw <button> element in apps/. ` +
            `Use the shadcn Button from @workspace/ui/components/ui/button ` +
            `instead (CONVENTIONS §5.3). ` +
            `For exempt sites (modal backdrops, SplitPane sash, editor chrome), ` +
            `add an inline disable comment.`,
        });
      },
    };
  },
};

/**
 * 6. no-sidebar-vocabulary / no-strip-vocabulary — vocabulary enforcement
 *    (CONVENTIONS §1.6 one-concept-one-word). "sidebar" and noun-"Strip"
 *    are banned synonyms for dock/view primitives. Written to catch NEW
 *    violations; existing identifiers were renamed during the v0.1.1
 *    refactor. ADR-043's canonical `DockGroupStrip` is exempt.
 */
function reportBannedIdentifiers(context, patterns, exempt) {
  const file = toPosix(context.filename);
  if (file.includes("/node_modules/")) return {};
  if (file.includes("/oxlint-plugins/")) return {};
  const checkName = (node, name) => {
    if (typeof name !== "string") return;
    for (const pat of patterns) {
      if (!pat.test(name)) continue;
      if (exempt.some((e) => e.test(name))) continue;
      context.report({
        node,
        message:
          `Banned vocabulary in identifier '${name}': use the dock/view lexicon ` +
          `(CONVENTIONS §1.6) — sidebar is a synonym for dock, strip for the ` +
          `dock-group strip.`,
      });
      return;
    }
  };
  const check = (node) => {
    if (node.id) checkName(node.id, node.id.name);
    if (node.name) checkName(node, node.name);
  };
  const isImport = (node) => {
    const p = node.parent;
    return (
      p &&
      (p.type === "ImportSpecifier" ||
        p.type === "ImportDefaultSpecifier" ||
        p.type === "ImportNamespaceSpecifier" ||
        p.type === "ExportSpecifier")
    );
  };
  return {
    Identifier(node) {
      if (!isImport(node)) check(node);
    },
    VariableDeclarator(node) {
      if (node.id.type === "Identifier") checkName(node.id, node.id.name);
    },
    FunctionDeclaration(node) {
      checkName(node.id, node.id.name);
    },
    ClassDeclaration(node) {
      checkName(node.id, node.id.name);
    },
  };
}

// Data-compat exemption: `leftSidebarOpen`/`rightSidebarOpen` are LEGACY
// persisted Tier-3 workspace keys that useTabPersistence still migrates
// (ADR-043). They must keep their historical spellings to read old state;
// new code must not introduce any other Sidebar identifier.
const LEGACY_PERSISTED_SIDEBAR_KEYS = /^(left|right)SidebarOpen$/;

// Third-party exemption: @tabler/icons-react ships `IconLayoutSidebar*` —
// foreign identifiers that cannot be renamed; the app wraps them in its own
// IconLayoutDock* aliases (see packages/commands/src/icons.ts).
const TABLER_SIDEBAR_ICONS = /^Icon[A-Za-z]*[Ss]idebar[A-Za-z]*$/;

const noSidebarVocabulary = {
  meta: { type: "problem" },
  create(context) {
    return reportBannedIdentifiers(
      context,
      [/[Ss]idebar/],
      [LEGACY_PERSISTED_SIDEBAR_KEYS, TABLER_SIDEBAR_ICONS],
    );
  },
};

const noStripVocabulary = {
  meta: { type: "problem" },
  create(context) {
    return reportBannedIdentifiers(
      context,
      [/^[A-Z][A-Za-z]*Strip$/],
      [/^DockGroupStrip$/],
    );
  },
};

/**
 * Rule: no-heavy-vendor-in-shell
 *
 * Shell, shared, and routes layers must NEVER statically import heavy vendor
 * libraries (@excalidraw/*, mermaid, @xyflow/*, katex). Heavy modules must stay
 * inside their isolated feature leaves and be dynamically imported (e.g.
 * await import()) so they do not leak into the entry chunk's modulepreload.
 *
 * Type-only imports (import type ...) are exempt because they are elided at build time.
 */
const FORBIDDEN_SHELL_LAYERS = [
  "/apps/desktop/src/renderer/shared/",
  "/apps/desktop/src/renderer/app-shell/",
  "/apps/desktop/src/renderer/routes/",
];
const HEAVY_VENDOR_PATTERNS = [
  /^@excalidraw\//,
  /^mermaid/,
  /^@xyflow\//,
  /^katex/,
];

const noHeavyVendorInShell = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const inShell = FORBIDDEN_SHELL_LAYERS.some((layer) =>
      file.includes(layer),
    );
    if (!inShell) return {};

    const check = (node, sourceValue) => {
      if (typeof sourceValue !== "string") return;
      if (isTypeOnlyImport(node)) return;
      const isHeavy = HEAVY_VENDOR_PATTERNS.some((pat) =>
        pat.test(sourceValue),
      );
      if (!isHeavy) return;
      context.report({
        node,
        message:
          `Heavy vendor import in shell/shared/routes: "${sourceValue}". ` +
          `Heavy libraries must never be statically imported by shell or shared services ` +
          `to protect startup TTI. Lazy-load via dynamic import() instead.`,
      });
    };

    return {
      ImportDeclaration(node) {
        check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value);
      },
    };
  },
};

/**
 * Rule: no-adhoc-path-parsing
 *
 * Catches ad-hoc path parsing in apps/desktop/src/renderer/ such as:
 *  - `.split("/").pop()` or `.split("\\").pop()`
 *  - `.lastIndexOf("/")` or `.lastIndexOf("\\")`
 *
 * Developers and agents must import canonical utilities from @workspace/ui
 * (`basename`, `dirname`, `stemOf`, `normalizePath`) instead (CONVENTIONS §3).
 */
const noAdhocPathParsing = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_APPS)) return {};
    if (/\.(test|spec|bench)\.[cm]?[jt]sx?$/.test(file)) return {};
    if (file.includes("/benchmarks/")) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (!callee || callee.type !== "MemberExpression") return;

        const propertyName = callee.property?.name;

        // Case 1: .split("/").pop()
        if (propertyName === "pop") {
          const innerCall = callee.object;
          if (
            innerCall &&
            innerCall.type === "CallExpression" &&
            innerCall.callee?.type === "MemberExpression" &&
            innerCall.callee.property?.name === "split"
          ) {
            const firstArg = innerCall.arguments?.[0];
            if (
              firstArg &&
              firstArg.type === "Literal" &&
              (firstArg.value === "/" || firstArg.value === "\\")
            ) {
              context.report({
                node,
                message:
                  `Ad-hoc path parsing detected (.split("${firstArg.value}").pop()). ` +
                  `Import basename() from @workspace/ui instead (CONVENTIONS §3).`,
              });
              return;
            }
          }
        }

        // Case 2: .lastIndexOf("/") or .lastIndexOf("\\")
        if (propertyName === "lastIndexOf") {
          const firstArg = node.arguments?.[0];
          if (
            firstArg &&
            firstArg.type === "Literal" &&
            (firstArg.value === "/" || firstArg.value === "\\")
          ) {
            context.report({
              node,
              message:
                `Ad-hoc path parsing detected (.lastIndexOf("${firstArg.value}")). ` +
                `Import basename() or dirname() from @workspace/ui instead (CONVENTIONS §3).`,
            });
          }
        }
      },
    };
  },
};


/**
 * Rule: no-adhoc-link-resolution
 *
 * Link identity has exactly one definition: `basalt_types::link_key::link_keys`
 * in Rust. The renderer receives it with the tree (`node.linkKeys` → BTRE v4 →
 * `VaultTreeIndex`), so resolving a wikilink here is a map lookup. Appending or
 * stripping a document suffix in TypeScript is how `![[sketch.excalidraw]]`
 * resolved in one surface and 404'd in another.
 *
 * Files exempted are *writing new names*, not resolving existing ones:
 * creating a note always targets `.md`, and benchmark/dev harnesses fabricate
 * paths that never correspond to vault files.
 */
const DOC_SUFFIXES = [
  ".md",
  ".markdown",
  ".canvas",
  ".excalidraw",
  ".drawing",
  ".kanban",
  ".calendar",
];

const LINK_RESOLUTION_EXEMPT = [
  "/shared/workspaceActions.ts", // createNoteFromQuery names a NEW note
  "/shared/commands/devBenchmarks.ts", // writes report artifacts
  "/shared/benchmarks/", // benchmark fixtures
  "/features/search/lib/benchmark/",
  "/features/canvas/lib/benchmark.ts",
  "/features/drawing/lib/benchmark.ts", // fixture harness creates drawing files
];

const isDocSuffix = (text) =>
  typeof text === "string" &&
  DOC_SUFFIXES.some((suffix) => text.toLowerCase() === suffix);

const noAdhocLinkResolution = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_APPS)) return {};
    if (/\.(test|spec|bench)\.[cm]?[jt]sx?$/.test(file)) return {};
    if (LINK_RESOLUTION_EXEMPT.some((entry) => file.includes(entry))) return {};

    const report = (node, suffix) =>
      context.report({
        node,
        message:
          `Ad-hoc link resolution (appending "${suffix}"). Link identity lives once in Rust ` +
          `(basalt_types::link_key); resolve through VaultTreeIndex.findLinkTarget / ws.findLinkTarget instead.`,
      });

    return {
      BinaryExpression(node) {
        if (node.operator !== "+") return;
        for (const side of [node.left, node.right]) {
          if (side?.type === "Literal" && isDocSuffix(side.value)) {
            report(node, side.value);
            return;
          }
        }
      },
      TemplateLiteral(node) {
        for (const quasi of node.quasis ?? []) {
          const cooked = quasi?.value?.cooked;
          if (typeof cooked === "string" && cooked.length > 0 && cooked.length < 16) {
            const match = DOC_SUFFIXES.find((suffix) =>
              cooked.toLowerCase().startsWith(suffix),
            );
            if (match) report(node, match);
          }
        }
      },
    };
  },
};

/**
 * no-window-chrome-in-panes
 *
 * Window-scoped chrome (dock toggles, caption gutters) must be rendered once by
 * the frame. Mounting it inside per-pane chrome multiplies it by the pane count:
 * a 2-pane split shipped two right-dock toggles and two caption gutters, both
 * driven by the same `docks.right.collapsed` boolean.
 *
 * A pane-level component therefore may not read dock state at all — the state
 * lives at the frame, and reading it here is what pulls the control in.
 */
const PANE_CHROME_SUFFIXES = [
  "/app-shell/PaneTopBar.tsx",
  "/features/tabs/components/TabsBar.tsx",
  "/features/tabs/components/PaneRenderer.tsx",
  "/shared/LeafHeader.tsx",
];

const noWindowChromeInPanes = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!PANE_CHROME_SUFFIXES.some((suffix) => file.endsWith(suffix))) return {};
    if (/\.(test|spec|bench)\.[cm]?[jt]sx?$/.test(file)) return {};

    const report = (node, what) =>
      context.report({
        node,
        message:
          `Per-pane chrome must not read window chrome state (${what}). ` +
          `Render window-owned controls once in WorkspaceFrame — see RightDockToggle / BandTrailingGap.`,
      });

    return {
      MemberExpression(node) {
        const name = node.property?.name;
        if (name === "docks" || name === "dockSetCollapsed") report(node, "." + name);
      },
      Identifier(node) {
        if (node.name === "dockSetCollapsed") report(node, node.name);
      },
    };
  },
};

export default {
  meta: { name: "basalt" },
  rules: {
    "no-cross-feature-imports": noCrossFeatureImports,
    "no-upward-layer-imports": noUpwardLayerImports,
    "packages-no-host-imports": packagesNoHostImports,
    "no-base-ui-imports-in-apps": noBaseUiImportsInApps,
    "no-raw-button-in-apps": noRawButtonInApps,
    "no-sidebar-vocabulary": noSidebarVocabulary,
    "no-strip-vocabulary": noStripVocabulary,
    "no-deep-feature-imports": noDeepFeatureImports,
    "no-heavy-vendor-in-shell": noHeavyVendorInShell,
    "no-adhoc-path-parsing": noAdhocPathParsing,
    "no-adhoc-link-resolution": noAdhocLinkResolution,
    "no-window-chrome-in-panes": noWindowChromeInPanes,
  },
};
