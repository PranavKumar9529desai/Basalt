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
 *
 * Data-flow rules encode ADR-0139: one `App` hub (`shared/app/`) owns reads and
 * invalidation, leaf views pull on mount, and mirror stores are forbidden. The
 * imperative workspace shell (`features/workspace/core|dnd|persistence`) is a
 * sanctioned DOM-construction boundary: its raw-element rules never fire there
 * because those modules author DOM imperatively, not JSX, and its gesture
 * modules own frame-wide listeners through one DisposableStore.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

/** Test/spec modules are fixtures, not shipped UI: policy rules skip them. */
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
function isTestFile(file) {
  return TEST_FILE.test(file);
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
const noDeepFeatureImports = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const fromFeature = featureOf(file);

    /**
     * A target is a feature internal when it lives in any directory under a
     * feature (`features/<f>/<dir>/…`). Derived, not enumerated: the previous
     * hardcoded `hooks|lib|components|store|…` list silently left
     * `templates/periodic/` and `drawing/transclusion/` importable from outside.
     * Public feature entries stay reachable: `<f>/types.ts` (type-only) and
     * the boot-safe `<f>/runtime.ts` entry (ADR-0150; matches the feature
     * entrypoints gate).
     */
    const isFeatureInternal = (target) => {
      const marker = `/features/`;
      const start = target.indexOf(marker);
      if (start === -1) return false;
      const rest = target.slice(start + marker.length);
      const slash = rest.indexOf("/");
      if (slash === -1) return false; // `features/<f>` — the barrel itself
      const entry = rest.slice(slash + 1);
      if (entry === "types" || entry === "runtime") return false;
      return true;
    };

    const check = (node, sourceValue) => {
      if (typeof sourceValue !== "string" || !sourceValue.startsWith("."))
        return;
      const target = resolveRelative(sourceValue, file);
      const toFeature = featureOf(target);
      if (!isFeatureInternal(target)) return;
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
 * Rule: no-ui-sdk-imports-in-apps
 *
 * Vendor primitive imports live only behind the @workspace/ui seam
 * (ADR-0130): apps/desktop/src never imports @ui-sdk/*, @base-ui/*,
 * @radix-ui/* or react-day-picker directly, and packages/ui outside its
 * adapter modules is under the same ban. Everywhere else the caller
 * consumes a @workspace/ui adapter that bakes in --sat-* tokens.
 *
 * The workspace shell is imperative (ADR-0139), so `features/workspace/core|
 * dnd|persistence` has no adapter to import: it authors DOM and styles through
 * `--sat-*` tokens. React leaf views — including `portal/LeafPortalHost` — stay
 * under this rule and keep using @workspace/ui adapters.
 */
const SRC_APPS = "/apps/desktop/src/";
const SRC_PACKAGES = "/packages/";
const SRC_UI = "/packages/ui/src/";
const UI_ADAPTERS = "/packages/ui/src/components/ui/";
const UI_COMPONENTS = "/packages/ui/src/components/";
/** Non-adapter packages/ui components: the shipped surface raw-element rules cover. */
const isUiComponentFile = (file) =>
  file.includes(UI_COMPONENTS) && !file.includes(UI_ADAPTERS);
const DIRECT_PRIMITIVE_IMPORT =
  /^(@base-ui(\/|$)|@radix-ui(\/|$)|@ui-sdk(\/|$)|react-day-picker(\/|$))/;

const noUiSdkImportsInApps = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const inApps = file.includes(SRC_APPS);
    const inUiNonAdapter = file.includes(SRC_UI) && !file.includes(UI_ADAPTERS);
    if (!inApps && !inUiNonAdapter) return {};
    const pattern = DIRECT_PRIMITIVE_IMPORT;

    // One extractor for every module-specifier shape: string literals and
    // template literals. For a template the leading quasi is returned even
    // with interpolations, since the runtime specifier necessarily begins
    // with that literal segment and the pattern above prefix-matches it.
    const sourceString = (expr) => {
      if (!expr || typeof expr !== "object") return undefined;
      if (typeof expr.value === "string") return expr.value;
      if (
        expr.type === "TemplateLiteral" &&
        Array.isArray(expr.quasis) &&
        expr.quasis.length >= 1
      ) {
        const cooked = expr.quasis[0]?.value?.cooked;
        return typeof cooked === "string" ? cooked : undefined;
      }
      return undefined;
    };

    const reportDirectImport = (node, expr) => {
      const source = sourceString(expr);
      if (typeof source !== "string" || !pattern.test(source)) return;
      const pkg = source.split("/").slice(0, 2).join("/");
      context.report({
        node,
        message: inApps
          ? `Direct ${pkg} import in apps/. ` +
            `Use a @workspace/ui module instead (CONVENTIONS §5.3) — primitives ` +
            `live behind @workspace/ui/components/ui/. If the wrapper doesn't ` +
            `exist, add it to packages/ui/src/components/ui/ first.`
          : `Direct ${pkg} import in packages/ui outside the adapters. ` +
            `Direct primitive imports (@ui-sdk/*, @base-ui/*, @radix-ui/*, ` +
            `react-day-picker) live only in adapter modules under ` +
            `packages/ui/src/components/ui/ (ADR-0130); move the import into ` +
            `an adapter, or consume the adapter from @workspace/ui.`,
      });
    };

    const onExport = (node) => {
      reportDirectImport(node, node.source);
    };

    return {
      ImportDeclaration(node) {
        reportDirectImport(node, node.source);
      },
      ExportAllDeclaration: onExport,
      ExportNamedDeclaration: onExport,
      ImportExpression(node) {
        reportDirectImport(node, node.source);
      },
      TSImportType(node) {
        reportDirectImport(node, node.parameter ?? node.source);
      },
      CallExpression(node) {
        if (
          node.callee?.type !== "Identifier" ||
          node.callee.name !== "require"
        )
          return;
        reportDirectImport(node, node.arguments?.[0]);
      },
    };
  },
};

/**
 * Rule: no-raw-button-in-apps
 *
 * Raw <button> elements in apps/desktop/src/renderer/ must use the shadcn Button
 * primitive instead (CONVENTIONS §5.3 / ADR-001).
 *
 * Exempt (add inline eslint-disable-next-line for these):
 *  - Modal backdrop buttons (aria-hidden="true", tabIndex={-1})
 *  - SplitPane resize sash
 *  - Editor-surface chrome (InlineTitle, ScrollContainer, StatusLine)
 *
 * Imperative workspace chrome (ADR-0139) creates `<button>` with
 * `document.createElement`, which a JSX rule never inspects — the contract
 * there is the same one: real button semantics, `aria-label`, `--sat-*`
 * styling, no clickable `div`. JSX anywhere in apps/ stays bound to this rule.
 */
const isVendorIslandFile = (file) =>
  file.includes("/apps/desktop/src/renderer/features/canvas/") ||
  file.includes("/apps/desktop/src/renderer/features/drawing/");

const noRawButtonInApps = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const inApps = file.includes(SRC_APPS);
    const inUiComponents = isUiComponentFile(file);
    if ((!inApps && !inUiComponents) || isTestFile(file) || isVendorIslandFile(file)) return {};

    return {
      JSXElement(node) {
        const name = node.openingElement?.name;
        if (!name || name.type !== "JSXIdentifier" || name.name !== "button")
          return;
        context.report({
          node: node.openingElement,
          message: inApps
            ? `Raw <button> element in apps/. ` +
              `Use the shadcn Button from @workspace/ui/components/ui/button ` +
              `instead (CONVENTIONS §5.3). ` +
              `For exempt sites (modal backdrops, SplitPane sash, editor chrome), ` +
              `add an inline disable comment.`
            : `Raw <button> element in packages/ui components. ` +
              `Use the Button adapter from @workspace/ui/components/ui/button ` +
              `instead (CONVENTIONS §5.3). For exempt sites (modal backdrop, ` +
              `hit-surface overlay, virtualized-row adjunct), add an inline ` +
              `disable comment naming the category.`,
        });
      },
    };
  },
};

const noRawInputInApps = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const inApps = file.includes(SRC_APPS);
    const inUiComponents = isUiComponentFile(file);
    if ((!inApps && !inUiComponents) || isTestFile(file) || isVendorIslandFile(file)) return {};

    return {
      JSXElement(node) {
        const name = node.openingElement?.name;
        if (!name || name.type !== "JSXIdentifier") return;
        if (name.name !== "input" && name.name !== "textarea") return;
        const typeAttr = node.openingElement.attributes?.find(
          (attr) => attr.type === "JSXAttribute" && attr.name?.name === "type",
        );
        const rawType = typeAttr?.value;
        const typeValue =
          rawType?.type === "Literal"
            ? rawType.value
            : rawType?.type === "JSXExpressionContainer" &&
                rawType.expression?.type === "Literal"
              ? rawType.expression.value
              : undefined;
        if (
          typeValue === "hidden" ||
          typeValue === "color" ||
          typeValue === "date" ||
          typeValue === "datetime-local"
        )
          return;
        context.report({
          node: node.openingElement,
          message: inApps
            ? `Raw <${name.name}> element in apps/. ` +
              `Use the shared Input/Textarea/SearchInput from @workspace/ui ` +
              `components instead (CONVENTIONS §5). For exempt sites ` +
              `(editor-surface chrome), add an inline disable comment ` +
              `with a reason.`
            : `Raw <${name.name}> element in packages/ui components. ` +
              `Use the shared Input/Textarea/SearchInput adapter from ` +
              `@workspace/ui/components/ui instead (CONVENTIONS §5). For ` +
              `exempt sites, add an inline disable comment naming the ` +
              `category.`,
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
 *    refactor. ADR-043's canonical `DockGroupStrip` is exempt, as is
 *    `TabStrip`: the glossary's canonical name for a pane's tab container.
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
      [/^DockGroupStrip$/, /^TabStrip$/],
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
 * Catches ad-hoc path parsing across the renderer *and* `packages/`, where the
 * same drift went unnoticed because the rule used to scan only the app tree:
 *  - `.split("/").pop()` or `.split("\\").pop()`
 *  - `.lastIndexOf("/")` or `.lastIndexOf("\\")`
 *  - `.endsWith(".md")` / `.endsWith(".excalidraw.md")` — leaf-kind spelling
 *  - `.replace(/\.md$/, "")` — suffix stripping by hand
 *
 * The canonical spelling lives in one place: `@workspace/utils` (`basename`,
 * `dirname`, `stemOf`, `basenameWithoutMd`, `pathWithoutExt`, `normalizePath`,
 * `is<Kind>Path`), re-exported by `@workspace/ui`. `packages/utils/src/paths.ts`
 * is the implementation and is therefore exempt.
 */
const ADHOC_PATH_ALLOWLIST = new Set(["/packages/utils/src/paths.ts"]);

/** Leaf extension → the predicate that answers the same question. */
const LEAF_SUFFIX_NAMES = {
  ".md": "isMarkdownPath",
  ".markdown": "isMarkdownPath",
  ".canvas": "isCanvasPath",
  ".excalidraw": "isDrawingPath",
  ".drawing.md": "isDrawingPath",
  ".excalidraw.md": "isDrawingPath",
  ".kanban": "isKanbanPath",
  ".kanban.md": "isKanbanPath",
  ".calendar.md": "isCalendarPath",
};

function leafSuffixPredicate(suffix) {
  return LEAF_SUFFIX_NAMES[suffix.toLowerCase()];
}

/** `/\.md$/i` → `.md`; returns null when the regex is not a leaf suffix. */
function suffixOfRegex(regexNode) {
  const pattern = regexNode?.regex?.pattern;
  if (typeof pattern !== "string") return null;
  const match = /^\\(\.[a-z.]+)\$$/i.exec(pattern);
  return match ? match[1].toLowerCase() : null;
}

const noAdhocPathParsing = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_APPS) && !file.includes(SRC_PACKAGES)) return {};
    if (/\.(test|spec|bench)\.[cm]?[jt]sx?$/.test(file)) return {};
    if (file.includes("/benchmarks/")) return {};
    for (const allowed of ADHOC_PATH_ALLOWLIST) {
      if (file.endsWith(allowed)) return {};
    }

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
                  `Import basename() from @workspace/utils instead (CONVENTIONS §3).`,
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
                `Import basename() or dirname() from @workspace/utils instead (CONVENTIONS §3).`,
            });
          }
        }

        // Case 3: .endsWith(".md") and friends — the leaf-kind contract lives
        // in one table (`LEAF_EXTENSIONS`), so a hand-written suffix check
        // silently answers differently from `is<Kind>Path`.
        if (propertyName === "endsWith" || propertyName === "startsWith") {
          const firstArg = node.arguments?.[0];
          if (
            firstArg?.type !== "Literal" ||
            typeof firstArg.value !== "string"
          ) {
            return;
          }
          const predicate = leafSuffixPredicate(firstArg.value);
          if (!predicate) return;
          context.report({
            node,
            message:
              `Ad-hoc leaf-extension check (.${propertyName}("${firstArg.value}")). ` +
              `Import ${predicate}() from @workspace/utils instead (CONVENTIONS §3).`,
          });
          return;
        }

        // Case 4: .replace(/\.md$/, "") — suffix stripping by hand.
        if (propertyName === "replace") {
          const suffix = suffixOfRegex(node.arguments?.[0]);
          if (!suffix) return;
          context.report({
            node,
            message:
              `Ad-hoc extension stripping (.replace(/\\.${suffix.slice(1)}$/)). ` +
              `Import basenameWithoutMd() or pathWithoutExt() from @workspace/utils instead (CONVENTIONS §3).`,
          });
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
  "/shared/actions/workspaceActions.ts", // createNoteFromQuery names a NEW note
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
          `(basalt_types::link_key); resolve through VaultTreeIndex.findLinkTarget / app.vault.findLinkTarget instead.`,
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
          if (
            typeof cooked === "string" &&
            cooked.length > 0 &&
            cooked.length < 16
          ) {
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
 * Rule: no-side-effects-in-barrels
 *
 * Importing a barrel (`index.ts`) or a route entry must not execute code.
 * A bare `import "./lib/commands"` makes module evaluation an action: boot
 * order becomes emergent, tests are no longer isolated, and "which commands
 * exist" is ungreppable. Registration belongs in an explicit manifest
 * (`app-shell/contributions.ts`), mirroring VS Code's `*.contribution.ts`.
 *
 * `*.contribution.ts(x)` is the one sanctioned target for a bare import: those
 * modules exist only to be imported for their registrations, and the manifest is
 * their single importer. Two further exemptions: CSS (styling, not behaviour) and
 * `…/index` (a nested barrel is itself subject to this rule, so importing it
 * cannot execute anything the manifest does not already list).
 */
const RENDERER = "/apps/desktop/src/renderer/";

function bareImportTargetAllowed(specifier) {
  return (
    specifier.endsWith(".css") ||
    specifier === "index" ||
    specifier.endsWith("/index") ||
    specifier.endsWith(".contribution") ||
    specifier.endsWith(".contribution.ts") ||
    specifier.endsWith(".contribution.tsx")
  );
}

const noSideEffectsInBarrels = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(RENDERER)) return {};
    const isBarrel = /\/index\.tsx?$/.test(file);
    const isRouteEntry =
      file.includes(`${RENDERER}routes/`) ||
      file.endsWith("/renderer/main.tsx");
    if (!isBarrel && !isRouteEntry) return {};

    return {
      ImportDeclaration(node) {
        // Only bare `import "x"` — a named/default import is a value import.
        if (node.specifiers.length > 0) return;
        const specifier = node.source.value;
        if (typeof specifier !== "string") return;
        if (!specifier.startsWith(".")) return;
        if (bareImportTargetAllowed(specifier)) return;
        context.report({
          node,
          message:
            `Side-effect import "${specifier}" in ${isBarrel ? "a barrel" : "a route entry"}. ` +
            `Importing this module must not execute code: export an explicit ` +
            `register*() function and call it from app-shell/contributions.ts ` +
            `(CONVENTIONS §2.6).`,
        });
      },
    };
  },
};

function isFunctionNode(node) {
  return (
    node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "FunctionDeclaration"
  );
}

/**
 * True when the *body* of `fnNode` calls `<something>.getState()` at the
 * top level of that body. Nested function expressions are skipped: a callback
 * created during render does not read the store during render, so
 * `getState()` inside it is the recommended pattern, not a bug.
 */
function bodyCallsGetState(fnNode) {
  const body = fnNode?.body;
  if (!body) return false;

  const scan = (node) => {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some(scan);
    if (typeof node.type !== "string") return false;
    if (isFunctionNode(node)) return false;
    if (
      node.type === "CallExpression" &&
      node.callee?.type === "MemberExpression" &&
      node.callee.property?.name === "getState"
    ) {
      return true;
    }
    for (const key of Object.keys(node)) {
      if (key === "parent") continue;
      if (scan(node[key])) return true;
    }
    return false;
  };

  return scan(body);
}

/**
 * Rule: no-getstate-in-getter
 *
 * An object-literal or class `get` that calls `store.getState()` performs an
 * untracked read while React renders: the component subscribes to nothing, so
 * the value is stale until an unrelated store change happens to re-render it.
 * Read a selector (`useStore(s => s.x)`) or a `useShallow` slice instead.
 */
const noGetStateInGetter = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(RENDERER)) return {};

    const report = (node) => {
      context.report({
        node,
        message:
          "`getState()` inside a getter reads a store during render without subscribing — " +
          "the value goes stale. Use a selector hook, or `useShallow` for a slice.",
      });
    };

    return {
      Property(node) {
        if (node.kind !== "get") return;
        if (bodyCallsGetState(node.value)) report(node);
      },
      MethodDefinition(node) {
        if (node.kind !== "get") return;
        if (bodyCallsGetState(node.value)) report(node);
      },
    };
  },
};

/**
 * Rule: no-getstate-in-memo
 *
 * `getState()` inside a `useMemo` is the same untracked read as a getter.
 *
 * `useCallback` is deliberately NOT included: reading `getState()` inside a
 * callback is the officially recommended way to avoid re-creating handlers and
 * is used throughout this app (Overlays.tsx, PaneTopBar.tsx, …). Flagging it
 * would be wrong and the rule would be switched off within a week.
 */
const noGetStateInMemo = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(RENDERER)) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee?.type !== "Identifier" || callee.name !== "useMemo") return;
        const [factory] = node.arguments;
        if (!factory || !bodyCallsGetState(factory)) return;
        context.report({
          node,
          message:
            "`getState()` inside useMemo is an untracked store read: the memo never " +
            "recomputes when the value changes. Use a selector hook.",
        });
      },
    };
  },
};

/**
 * Rule: no-unregistered-listeners
 *
 * Catches *unpaired* global listeners — the actual leak. Per `(target, event)`
 * pair, a file that adds more listeners than it removes leaves the difference
 * alive after unmount; the callback keeps running and usually keeps a whole
 * store or controller alive with it.
 *
 * `{ once: true }` additions are exempt: the browser detaches them after the
 * first dispatch, so they cannot accumulate. They are the right tool for
 * "swallow exactly the next click", and treating them as leaks pushed this rule
 * into flagging correct code (which then got "fixed" into a real regression).
 *
 * The check is intentionally syntactic and file-local — it cannot prove handler
 * identity, so it compares counts per (target, event). That is enough to catch
 * "added in createPanels(), never removed" while never firing on correctly
 * paired code.
 *
 * Preferred fixes, in order:
 *   - React components: `useEventListener` from `@workspace/utils`
 *   - imperative classes: `DisposableStore#addEventListener`
 *   - app-level shortcuts: `useKeybindingScope` from `@workspace/keybindings`
 *
 * Workspace gesture modules are the one exemption: `WorkspaceSplit` sashes,
 * dock resizes and `DragController` attach frame-wide pointer listeners on
 * gesture start and dispose the whole set on gesture end through a single
 * `DisposableStore`. The add/remove pairing lives in that store, not in a
 * literal `window.removeEventListener("…")` per event, so the count check cannot
 * see it — while every other renderer module stays enforced.
 */
const LISTENER_ALLOWLIST = new Map([
  [
    "/shared/PluginIframeLeaf.tsx",
    "cross-origin iframe `message` channel; parent listener is long-lived by design",
  ],
]);

const WORKSPACE_GESTURE_OWNER_DIRS = [
  "/features/workspace/core/",
  "/features/workspace/dnd/",
];

function isWorkspaceGestureOwner(file) {
  return WORKSPACE_GESTURE_OWNER_DIRS.some((dir) => file.includes(dir));
}

function isGlobalListenerTarget(object) {
  if (!object) return false;
  if (object.type === "Identifier") {
    return object.name === "window" || object.name === "document";
  }
  // `window.win.addEventListener(...)`-style indirection used by plugin hosts.
  if (object.type === "MemberExpression") {
    return (
      object.property?.name === "window" || object.property?.name === "win"
    );
  }
  return false;
}

/** `addEventListener(type, fn, { once: true })` — self-detaching, not a leak. */
function isOnceListener(optionsNode) {
  if (optionsNode?.type !== "ObjectExpression") return false;
  return optionsNode.properties.some(
    (prop) =>
      prop.type === "Property" &&
      !prop.computed &&
      (prop.key?.name === "once" || prop.key?.value === "once") &&
      prop.value?.type === "Literal" &&
      prop.value.value === true,
  );
}

function listenerKey(target, typeNode) {
  const eventName = typeNode?.type === "Literal" ? String(typeNode.value) : "?";
  return `${target?.name ?? target?.property?.name ?? "?"}:${eventName}`;
}

const noUnregisteredListeners = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(RENDERER)) return {};
    if (isWorkspaceGestureOwner(file)) return {};
    for (const allowed of LISTENER_ALLOWLIST.keys()) {
      if (file.endsWith(allowed)) return {};
    }

    const additions = new Map();

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee?.type !== "MemberExpression") return;
        const method = callee.property?.name;
        if (method !== "addEventListener") return;
        if (!isGlobalListenerTarget(callee.object)) return;

        const [typeNode, , optionsNode] = node.arguments;
        if (isOnceListener(optionsNode)) return;

        const key = listenerKey(callee.object, typeNode);
        const entry = additions.get(key) ?? { count: 0, first: node };
        entry.count += 1;
        additions.set(key, entry);
      },
      "Program:exit"() {
        if (additions.size === 0) return;
        // Count removals per (target, event) in the same file, then compare.
        const source = context.sourceCode ?? context.getSourceCode?.();
        const text = source?.getText?.() ?? "";
        const removals = new Map();
        for (const match of text.matchAll(
          /\b(window|document)(?:\s*\.\s*win)?\s*\.\s*removeEventListener\(\s*["'`]([^"'`]+)["'`]/g,
        )) {
          const key = `${match[1]}:${match[2]}`;
          removals.set(key, (removals.get(key) ?? 0) + 1);
        }

        for (const [key, { count, first }] of additions) {
          const removed = removals.get(key) ?? 0;
          if (count <= removed) continue;
          context.report({
            node: first,
            message:
              `Adds ${count} \`${key}\` listener(s) but removes ${removed}, so ${count - removed} ` +
              `outlive their owner. Use \`useEventListener\` (@workspace/utils), ` +
              `\`DisposableStore#addEventListener\`, or \`useKeybindingScope\` ` +
              `(@workspace/keybindings) (CONVENTIONS §2.7).`,
          });
        }
      },
    };
  },
};

/**
 * Rule: max-file-lines
 *
 * Keeps god-files visible. `warn` on purpose: an oxlint JS plugin sees ONE file
 * per invocation, so a cross-file "ledger may only shrink" invariant cannot be
 * enforced here — that lives in `scripts/checks/check-file-budget.mjs`, which runs from
 * `bun run lint`. Entries in the JSON ledger are pinned at their audited size
 * and must be deleted as the files are split (Phase A).
 */
const FILE_BUDGET_LINES = 500;
// Ledger lives in scripts/checks/file-budget.ledger.json (one source for this
// rule and check-file-budget.mjs). Pinned entries, deleted as files split:
// 1503 → 1505: `BlockHost.isIndexing` plumbing (ADR-099 §4 — queries must not
// run against a partially hydrated index). 1505 → 1509: the composer host
// handoff (ADR-099 §1) — four unavoidable lines; splitting this controller is
// its own change, not a side effect of the composer. 1510 → 1570: Obsidian
// fold settings + per-file memento persistence (foldIndent/foldHeading). The
// scheduler and settings application belong beside the fold-ref restore.
// Live EditorView/EditorState ownership; the properties-collapsed authority
// is part of the same per-document view-state restore path.
// 1647 → 1727: the 3-doc hot LRU, serialized history ring and 64 KB body
// cache belong beside the existing LRU and dirty-document bookkeeping.
const FILE_BUDGET_LEDGER = new Map(
  Object.entries(
    JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL("../scripts/checks/file-budget.ledger.json", import.meta.url),
        ),
        "utf8",
      ),
    ),
  ),
);

const maxFileLines = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(RENDERER) || /\.test\.[cm]?[jt]sx?$/.test(file))
      return {};

    return {
      Program(node) {
        const lines = node.loc.end.line;
        if (lines <= FILE_BUDGET_LINES) return;
        for (const [entry, budget] of FILE_BUDGET_LEDGER) {
          if (file.endsWith(entry) && lines <= budget) return;
        }
        context.report({
          node,
          message:
            `File is ${lines} lines (budget ${FILE_BUDGET_LINES}). ` +
            `Split it by responsibility, or add a pinned ledger entry in ` +
            `scripts/checks/file-budget.ledger.json with the reason it cannot be split yet.`,
        });
      },
    };
  },
};

/**
 * Rule: no-adhoc-font-size
 *
 * Typography is a closed scale (CONVENTIONS §5, ADR-009). A literal size in a
 * Tailwind arbitrary value or an inline style re-introduces the 12-step mess the
 * scale exists to prevent: 188 call sites across 12 sizes.
 *
 * Use `text-[var(--sat-type-<step>)]` (steps: xs sm md lg xl display).
 */
/**
 * Absolute sizes in a className — the token/role name carries the tracking.
 * Tailwind's named scale (`text-xs` = 12px, `text-sm` = 14px, `text-base` = 16px)
 * is a second, invisible ramp; it is rejected too.
 */
const TYPE_LITERAL =
  /(?:\btext-\[(?:[0-9.]+(?:px|rem|em)|length:var\(--sat-type-[a-z]+-size\))\]|\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b)/;
/** `em`/`%` are context-relative by design; px, rem and raw numbers are absolute. */
const ABSOLUTE_FONT_SIZE = /^[0-9.]+(?:px|rem)$/;

const noAdhocFontSize = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!/\.[cm]?[jt]sx?$/.test(file)) return {};
    if (/\.(test|spec|bench)\.[cm]?[jt]sx?$/.test(file)) return {};
    if (!file.includes(SRC_APPS) && !file.includes("/packages/")) return {};
    // PDF export sizes are print points, Excalidraw text carries a numeric
    // canvas size, and generated settings schema values are Rust-owned numeric
    // settings — none is CSS type, so the UI scale does not apply.
    if (
      file.includes("/features/export/") ||
      file.includes("/features/drawing/") ||
      /\.(?:gen|generated)\.ts$/.test(file) ||
      file.includes("/packages/platform/src/generated/")
    )
      return {};

    const check = (node, value) => {
      if (typeof value !== "string" || !TYPE_LITERAL.test(value)) return;
      context.report({
        node,
        message:
          "Ad-hoc font size. Use a role class (sat-type-micro|label|compact|body|title|display) or var(--sat-type-*) (ADR-009).",
      });
    };

    const report = (node) => {
      context.report({
        node,
        message:
          "Ad-hoc font size. Use a role class (sat-type-micro|label|compact|body|title|display) or var(--sat-type-*) (ADR-009).",
      });
    };

    return {
      Literal(node) {
        check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value?.cooked);
      },
      JSXText(node) {
        check(node, node.value);
      },
      // style={{ fontSize: "12px" }} / { fontSize: 12 } — the key carries the
      // meaning, so the value alone can never be matched by the class regex.
      Property(node) {
        const key = node.key;
        const name =
          key?.type === "Identifier"
            ? key.name
            : key?.type === "Literal"
              ? key.value
              : undefined;
        if (name !== "fontSize") return;
        const value = node.value;
        const literal = value?.type === "Literal" ? value.value : undefined;
        const absolute =
          typeof literal === "number" ||
          (typeof literal === "string" && ABSOLUTE_FONT_SIZE.test(literal));
        if (absolute) report(value);
      },
    };
  },
};

/**
 * Rule: no-adhoc-markdown-renderer
 *
 * The editor has exactly one markdown→DOM path outside CodeMirror: the static
 * inline renderer in `packages/editor/src/markdown/` (table cells). Every
 * hand-rolled `innerHTML` markdown renderer that came before it drifted from
 * the grammar (math, highlight, strike, links, footnotes vanished in table
 * cells and callout bodies).
 *
 * This rule fails a new `innerHTML =` sink in `packages/editor/src` unless the
 * file is on the allowlist below with a reason. The allowlist entries are the
 * HTML sinks that are NOT markdown renderers (static icon SVG, KaTeX/Mermaid
 * engine output, sanitized raw HTML, query-result HTML). Build DOM with
 * `markdown/` (inline) or make the construct a block widget instead.
 */
const EDITOR_SRC = "/packages/editor/src/";
const INNER_HTML_ALLOWLIST = new Map([
  ["/block-widgets/code-card-widget.ts", "static copy icon SVG"],
  ["/block-widgets/code-toggle-button.ts", "static icon SVG"],
  ["/block-widgets/dql-widget.ts", "query-result HTML from dql-html"],
  ["/block-widgets/drawing-widget.ts", "host-provided drawing SVG"],
  ["/block-widgets/html-block.ts", "sanitized raw HTML block"],
  ["/block-widgets/math-widget.ts", "KaTeX HTML cache"],
  ["/block-widgets/media-widget.ts", "static chrome icon SVG"],
  ["/block-widgets/mermaid-widget.ts", "Mermaid SVG"],
  ["/block-widgets/plugin-block-widget.ts", "sanitized plugin HTML template"],
  ["/block-widgets/table-chrome.ts", "static icon SVG"],
  [
    "/block-widgets/task-query-widget.ts",
    "query-result HTML from task-query-html",
  ],
  ["/block-widgets/widget-dom.ts", "static icon SVG"],
  ["/frontmatter/widget.ts", "escaped property-editor DOM"],
  ["/input/floating-toolbar.ts", "static icon SVG"],
  ["/input/task-list.ts", "static checkbox SVG"],
  ["/math/engine.ts", "KaTeX HTML cache"],
  ["/preview/callout-header.ts", "static callout icon SVG"],
  ["/preview/callout-chrome.ts", "static source-chip icon SVG"],
  ["/preview/code-blocks.ts", "static code-block chrome icon"],
  ["/search/find-dom.ts", "static find-panel icon"],
  [
    "/suggestions/slash-menu.ts",
    "static icon SVG from the shared glyph registry",
  ],
]);

const noAdhocMarkdownRenderer = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const at = file.indexOf(EDITOR_SRC);
    if (at === -1) return {};
    const rel = file.slice(at + EDITOR_SRC.length - 1);
    if (INNER_HTML_ALLOWLIST.has(rel)) return {};

    return {
      AssignmentExpression(node) {
        const left = node.left;
        if (left?.type !== "MemberExpression") return;
        const prop = left.property;
        const name =
          prop?.type === "Identifier"
            ? prop.name
            : prop?.type === "Literal"
              ? prop.value
              : null;
        if (name !== "innerHTML") return;
        context.report({
          node: left,
          message:
            "Ad-hoc innerHTML markdown renderer. Use packages/editor/src/markdown for inline markdown, or a block widget. If this sink is not a markdown renderer, add the file to INNER_HTML_ALLOWLIST with a reason.",
        });
      },
    };
  },
};

/**
 * Rule: no-direct-vault-reads (ADR-107, read side per ADR-0139)
 *
 * A view that calls a vault-derived read endpoint directly owns a snapshot it
 * has no way to invalidate — the original "tag pane needs a restart" bug.
 * Reads belong to the `App` hub data clients (`app.vault` / `app.metadata` in
 * `shared/app/`), whose results views pull on mount and after a targeted
 * `app.events` invalidation; only those clients may call the endpoint.
 *
 * This map is the single source of truth for endpoint ownership.
 */
const DERIVED_READS = new Map([
  [
    "get_vault_tree",
    [
      "/features/vault/lib/refreshTree.ts",
      "/routes/index.tsx",
      "/shared/hooks/usePeriodicNotes.ts",
    ],
  ],
  ["get_graph", ["/features/graph/hooks/use-graph-engine/loader.ts"]],
  ["get_tag_counts", ["/shared/app/MetadataClient.ts"]],
  ["get_backlinks", ["/shared/app/MetadataClient.ts"]],
  ["get_assets", ["/features/assets/lib/assetIPC.ts"]],
]);

const APP_HUB = "/apps/desktop/src/renderer/shared/app/";
const DATAFLOW_SCOPE = [SRC_APPS];
const isAppHubFile = (file) => file.includes(APP_HUB);
const isDataflowFile = (file) =>
  DATAFLOW_SCOPE.some((scope) => file.includes(scope)) &&
  !/\.(test|spec|bench)\.[cm]?[jt]sx?$/.test(file);

const noDirectVaultReads = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isDataflowFile(file)) return {};
    if (isAppHubFile(file)) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;
        const name = callee?.type === "Identifier" ? callee.name : null;
        if (name !== "invoke" && name !== "coreBulk") return;
        const command = node.arguments?.[0];
        if (command?.type !== "Literal" || typeof command.value !== "string") {
          return;
        }
        const owners = DERIVED_READS.get(command.value);
        if (!owners) return;
        if (owners.some((owner) => file.endsWith(owner))) return;
        context.report({
          node,
          message:
            `Direct vault read "${command.value}" outside its owner. ` +
            `Derived reads belong to ${owners.join(", ")} and the App hub ` +
            `clients; views pull the result on mount and on a targeted ` +
            `app.events invalidation (ADR-0139).`,
        });
      },
    };
  },
};

/**
 * Rule: no-app-context
 *
 * Application data belongs to the `App` hub and owner stores, not React
 * context: the old `AppContext` broadcast every state change to every consumer
 * (ADR-0088), and `App` itself is a plain object by design (ADR-0139). Only
 * local UI contexts that do not carry vault/workspace data are allowed.
 */
const LOCAL_CONTEXT_ALLOWLIST = [
  "/features/graph/store/graphLeafStore.ts",
  "/features/canvas/lib/CanvasContext.ts",
  "/features/settings/lib/communityPluginContext.ts",
];

const noAppContext = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isDataflowFile(file)) return {};
    if (LOCAL_CONTEXT_ALLOWLIST.some((allowed) => file.endsWith(allowed))) {
      return {};
    }
    if (isVendorIslandFile(file)) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;
        const isCreateContext =
          (callee?.type === "Identifier" && callee.name === "createContext") ||
          (callee?.type === "MemberExpression" &&
            callee.property?.name === "createContext");
        if (!isCreateContext) return;
        context.report({
          node,
          message:
            "createContext outside the local-context allowlist. Application " +
            "data uses the App hub (app.vault / app.metadata / app.events); " +
            "only local UI contexts are allowlisted (ADR-0139).",
        });
      },
    };
  },
};

/**
 * Rule: no-raw-vault-listeners
 *
 * Exactly one host-event ingress: the `App` hub's event bus (`app.events` in
 * `shared/app/`, ADR-0139). A second raw `listen("vault:…")` gets its own
 * generation/revision handling, so vault switches and dropped batches diverge
 * between panes (ADR-107).
 */

const noRawVaultListeners = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isDataflowFile(file)) return {};
    if (isAppHubFile(file)) return {};

    return {
      CallExpression(node) {
        if (
          node.callee?.type !== "Identifier" ||
          node.callee.name !== "listen"
        ) {
          return;
        }
        const topic = node.arguments?.[0];
        if (topic?.type !== "Literal" || typeof topic.value !== "string") {
          return;
        }
        if (!topic.value.startsWith("vault:")) return;
        context.report({
          node,
          message:
            `Raw vault event listener "${topic.value}". Subscribe through ` +
            `app.events (ADR-0139) so generation resets and dropped-batch ` +
            `recovery have one owner.`,
        });
      },
    };
  },
};

/**
 * Rule: no-mirror-store-fields
 *
 * A store must not copy a field owned by another store: the two copies update
 * on different schedules, so one pane shows the previous note/tag/sort order.
 * Read the owner store through its selector instead (ADR-107); vault-derived
 * facts are pulled from the `App` hub rather than mirrored (ADR-0139).
 */
const MIRROR_FIELD_OWNERS = new Map([
  ["activeNote", ["/shared/app/"]],
  ["activeNoteBacklinks", ["/shared/app/"]],
  ["vaultPath", ["/shared/app/"]],
  ["sortOrder", ["/features/settings/"]],
]);

const MIRROR_PROPERTY_NODES = new Set([
  "Property",
  "PropertyDefinition",
  "TSPropertySignature",
]);

function propertyKeyName(node) {
  if (!node || node.computed) return null;
  const key = node.key;
  if (key?.type === "Identifier") return key.name;
  if (key?.type === "Literal") return String(key.value);
  return null;
}

const noMirrorStoreFields = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isDataflowFile(file)) return {};
    if (!/features\/.*(?:store|activeNote)/.test(file)) return {};

    const forbidden = new Set(
      [...MIRROR_FIELD_OWNERS]
        .filter(([, owners]) => !owners.some((owner) => file.includes(owner)))
        .map(([field]) => field),
    );
    if (forbidden.size === 0) return {};

    return {
      Program(node) {
        const scan = (current) => {
          if (!current || typeof current !== "object") return;
          if (Array.isArray(current)) {
            for (const child of current) scan(child);
            return;
          }
          if (typeof current.type !== "string") return;
          if (MIRROR_PROPERTY_NODES.has(current.type)) {
            const field = propertyKeyName(current);
            if (field && forbidden.has(field)) {
              const owners = MIRROR_FIELD_OWNERS.get(field) ?? [];
              const label = owners
                .map((owner) => owner.replace(/^\/|\/$/g, ""))
                .join(", ");
              context.report({
                node: current,
                message:
                  `Store declares mirror field '${field}'; its owner is ` +
                  `${label}. Read the owner store through a selector, or pull ` +
                  `the value from the App hub, instead (ADR-0139).`,
              });
            }
          }
          for (const key of Object.keys(current)) {
            if (key === "parent") continue;
            scan(current[key]);
          }
        };
        scan(node);
      },
    };
  },
};

/**
 * Rule: no-native-title-tooltip
 *
 * Native title= is OS chrome (grey box, OS font, ~1 s delay); interactive
 * controls use the themed Tooltip / ToolbarIconButton instead (CONVENTIONS
 * §5, §7). Fires only when the title-bearing JSX element is interactive:
 * a DOM interactive tag, an interactive adapter, a literal interactive
 * role=, or a click handler. Readouts (span/div without a role or handler,
 * role="img") never fire, so the sweep fixes those sites rather than
 * suppressing the rule.
 *
 * Exempt first: iframe titles (accessible frame names) and components that
 * drill a `title` prop through to their own chrome (DialogFrame,
 * ConfirmDialog, EmptyState, ViewHeader, DeferredView, PluginViewHost).
 * Tests/specs are not shipped UI and are skipped.
 *
 * Escape hatch: an inline disable is acceptable only for a non-interactive
 * data readout, with the reason starting "Non-interactive data readout:".
 *
 * Accepted limits (JSX-only): spread-carried titles are invisible to this
 * rule, and imperative `.title =` assignments / HTML strings (CM6 popovers)
 * are out of scope.
 */
const INTERACTIVE_DOM_TAGS = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "a",
  "label",
  "summary",
]);
const INTERACTIVE_COMPONENTS = new Set([
  "Button",
  "UnstyledButton",
  "Input",
  "SearchInput",
  "ToolbarIconButton",
  "Switch",
  "Checkbox",
]);
const INTERACTIVE_ROLE =
  /^(?:button|tab|option|menuitem[a-z]*|checkbox|switch|radio|link|textbox|searchbox|combobox|slider|spinbutton|treeitem)$/;
const TITLE_PROP_DRILLING_COMPONENTS = new Set([
  "DialogFrame",
  "ConfirmDialog",
  "EmptyState",
  "ViewHeader",
  "DeferredView",
  "PluginViewHost",
]);

/** Root identifier of a JSX name: Switch.Root -> Switch. */
function jsxRootName(name) {
  let current = name;
  while (current?.type === "JSXMemberExpression") current = current.object;
  return current?.type === "JSXIdentifier" ? current.name : undefined;
}

function jsxAttributeName(attribute) {
  return attribute?.type === "JSXAttribute" &&
    attribute.name?.type === "JSXIdentifier"
    ? attribute.name.name
    : undefined;
}

/** String value of a literal attribute (role="tab" / role={"tab"}). */
function jsxAttributeString(attribute) {
  const value = attribute?.value;
  if (value?.type === "Literal" && typeof value.value === "string")
    return value.value;
  if (
    value?.type === "JSXExpressionContainer" &&
    value.expression?.type === "Literal" &&
    typeof value.expression.value === "string"
  )
    return value.expression.value;
  return undefined;
}

const NATIVE_TITLE_MESSAGE =
  "Native title= used as a tooltip on an interactive control. Use Tooltip " +
  "from @workspace/ui/components/ui/tooltip (or ToolbarIconButton for " +
  "icon-only controls) instead (CONVENTIONS §5, §7). Delete-only when " +
  "aria-label already states the action. iframe title attributes and " +
  "prop-drilling title props (DialogFrame/EmptyState/ViewHeader) are exempt.";

const noNativeTitleTooltip = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const inScope = file.includes(SRC_APPS) || file.includes(SRC_UI);
    if (!inScope || isTestFile(file)) return {};

    return {
      JSXOpeningElement(node) {
        const rootName = jsxRootName(node.name);
        if (!rootName) return;
        const attributes = node.attributes ?? [];
        const titleAttribute = attributes.find(
          (attribute) => jsxAttributeName(attribute) === "title",
        );
        if (!titleAttribute) return;
        if (rootName === "iframe") return;
        if (TITLE_PROP_DRILLING_COMPONENTS.has(rootName)) return;

        const interactive =
          INTERACTIVE_DOM_TAGS.has(rootName) ||
          INTERACTIVE_COMPONENTS.has(rootName) ||
          attributes.some((attribute) => {
            const name = jsxAttributeName(attribute);
            if (name === "onClick" || name === "onDoubleClick") return true;
            if (name !== "role") return false;
            const role = jsxAttributeString(attribute);
            return typeof role === "string" && INTERACTIVE_ROLE.test(role);
          });
        if (!interactive) return;

        context.report({ node, message: NATIVE_TITLE_MESSAGE });
      },
    };
  },
};

// no-bridge-token-classes rule — bans shadcn token classes in ui adapter components.
// Matches a banned class as a token inside any string or template quasi, so
// cn("bg-muted", x), className={"bg-primary"}, hover:bg-primary and later cva
// quasis are all covered; a whole-literal equality check missed every one.
const noBridgeTokenClasses = {
  meta: { type: "problem" },
  create(context) {
    const file = context.filename;
    // Only check in packages/ui/src/components/ui/ (tests exempt)
    if (!file.includes("/packages/ui/src/components/ui/")) return {};
    if (/\.test\.[cm]?[jt]sx?$/.test(file)) return {};

    const bannedTokenClasses = new Set([
      "bg-primary",
      "bg-muted",
      "border-input",
      "text-muted-foreground",
      "bg-popover",
      "ring-ring",
      "border-ring",
      "bg-background",
      "text-foreground",
      "bg-border",
      "bg-destructive",
      "bg-secondary",
      "bg-white",
    ]);

    // A utility may carry a variant prefix (hover:) and an opacity modifier (/50).
    const bannedToken = (value) => {
      for (const raw of value.split(/\s+/)) {
        if (raw.length === 0) continue;
        const token = raw
          .replace(/^.*:/, "")
          .replace(/^!/, "")
          .replace(/\/\d+$/, "");
        if (bannedTokenClasses.has(token)) return token;
      }
      return null;
    };

    const check = (node, value, where) => {
      if (typeof value !== "string") return;
      const token = bannedToken(value);
      if (token !== null) {
        context.report({
          node,
          message: `Ad-hoc shadcn token class "${token}"${where}. Use --sat-* tokens instead.`,
        });
      }
    };

    return {
      Literal(node) {
        check(node, node.value, "");
      },
      TemplateElement(node) {
        check(node, node.value?.cooked, " in template");
      },
    };
  },
};

// no-aria-pressed-on-button rule — the Button component must not carry aria-pressed.
// The Toggle adapter owns press semantics; ToolbarIconButton is the one component
// whose job is forwarding `pressed` to Button, so its own definition is exempt.
function ariaPressedRootName(name) {
  if (!name) return null;
  if (name.type === "JSXIdentifier") return name.name;
  if (name.type === "JSXMemberExpression")
    return ariaPressedRootName(name.object);
  return null;
}

const noAriaPressedOnButton = {
  meta: { type: "problem" },
  create(context) {
    const file = context.filename ?? "";
    // The wrapper that implements the pressed pass-through; every other Button
    // site must use Toggle (or a reasoned inline disable).
    const isPressedWrapper = file.endsWith(
      "/components/toolbar-icon-button.tsx",
    );

    return {
      JSXElement(node) {
        if (isPressedWrapper) return;
        if (ariaPressedRootName(node.openingElement?.name) !== "Button") return;

        const hasAriaPressed = node.openingElement.attributes?.some(
          (attr) =>
            attr.type === "JSXAttribute" &&
            (attr.name === "aria-pressed" ||
              attr.name?.name === "aria-pressed"),
        );

        if (hasAriaPressed) {
          context.report({
            node: node.openingElement,
            message:
              "Button must not have aria-pressed. Use the Toggle adapter, or ToolbarIconButton with pressed, or an inline disable with a reason.",
          });
        }
      },
    };
  },
};

/**
 * Rule: no-react-in-workspace-core
 *
 * The workspace shell (`features/workspace/core|dnd|persistence`) is imperative
 * DOM (ADR-0139): it owns geometry, portals and gesture state and must stay
 * React-free so a move reparents nodes instead of remounting subtrees. Value
 * imports of React, state stores, gesture/editor libraries and UI adapters
 * re-introduce the rendering model the shell replaces.
 *
 * Type-only imports are erased at build time and stay legal. Three
 * `@workspace/ui` subpaths are pure SVG/string helpers that render no React:
 * icons, brand marks and sash borders — the explicit exemptions below.
 */
const WORKSPACE_SCOPE = `${RENDERER}features/workspace/`;
const WORKSPACE_SHELL_SCOPE =
  /\/features\/workspace\/(?:core|dnd|persistence)\//;
const WORKSPACE_CORE_BANNED_MODULES = [
  /^react(?:\/|$)/,
  /^react-dom(?:\/|$)/,
  /^zustand(?:\/|$)/,
  /^@dnd-kit(?:\/|$)/,
  /^@codemirror(?:\/|$)/,
  /^@workspace\/editor(?:\/|$)/,
];
const WORKSPACE_CORE_UI_ALLOWED = [
  /^@workspace\/ui\/components\/icons(?:\/|$)/,
  /^@workspace\/ui\/components\/brand(?:\/|$)/,
  /^@workspace\/ui\/components\/sash(?:\/|$)/,
];

function isBannedWorkspaceCoreModule(source) {
  if (typeof source !== "string") return false;
  if (WORKSPACE_CORE_BANNED_MODULES.some((pattern) => pattern.test(source))) {
    return true;
  }
  if (source === "@workspace/ui" || source.startsWith("@workspace/ui/")) {
    return !WORKSPACE_CORE_UI_ALLOWED.some((pattern) => pattern.test(source));
  }
  return false;
}

/**
 * Module declarations that bind no runtime value: `import type`, `export type`,
 * `export type * from`, and specifier-level `{ type Foo }` lists. Oxlint's AST
 * carries the flag as `importKind` on imports and `exportKind` on exports.
 */
function isTypeOnlyModuleDeclaration(node) {
  if (node.importKind === "type" || node.exportKind === "type") return true;
  const specifiers = node.specifiers ?? [];
  if (specifiers.length === 0) return false;
  return specifiers.every(
    (specifier) =>
      specifier.importKind === "type" || specifier.exportKind === "type",
  );
}

const noReactInWorkspaceCore = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (
      !file.includes(RENDERER) ||
      !WORKSPACE_SHELL_SCOPE.test(file) ||
      isTestFile(file)
    ) {
      return {};
    }

    const check = (node, sourceValue, declaration) => {
      if (isTypeOnlyModuleDeclaration(declaration)) return;
      if (!isBannedWorkspaceCoreModule(sourceValue)) return;
      context.report({
        node,
        message:
          `React/UI runtime import "${sourceValue}" in the imperative ` +
          `workspace shell. features/workspace/{core,dnd,persistence} must ` +
          `stay React-free (ADR-0139); leaf UI lives in portal/ and React ` +
          `views. Allowed @workspace/ui subpaths: components/icons, ` +
          `components/brand, components/sash. Type-only imports are exempt.`,
      });
    };

    return {
      ImportDeclaration(node) {
        check(node, node.source?.value, node);
      },
      ExportNamedDeclaration(node) {
        if (!node.source) return;
        check(node, node.source.value, node);
      },
      ExportAllDeclaration(node) {
        check(node, node.source?.value, node);
      },
      ImportExpression(node) {
        if (node.source?.type === "Literal") {
          check(node, node.source.value, node);
        }
      },
    };
  },
};

/**
 * Rule: no-wildcard-dom-walk-in-workspace
 *
 * `querySelectorAll("*")` / `getElementsByTagName("*")` materialize every node
 * in a subtree and then usually filter it with `matches()` — an O(nodes) walk
 * on every gesture or persistence tick. The shell keeps direct child handles
 * and a tab index instead. Wave 5 activates this rule after the remaining call
 * sites migrate.
 */
function isWildcardDomSelector(node) {
  if (!node) return false;
  if (node.type === "Literal" && node.value === "*") return true;
  if (node.type !== "TemplateLiteral") return false;
  if ((node.expressions?.length ?? 0) !== 0) return false;
  if ((node.quasis?.length ?? 0) !== 1) return false;
  const value = node.quasis[0]?.value;
  return (value?.cooked ?? value?.raw) === "*";
}

const noWildcardDomWalkInWorkspace = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(WORKSPACE_SCOPE) || isTestFile(file)) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee?.type !== "MemberExpression") return;
        const method = callee.property?.name;
        if (
          method !== "querySelectorAll" &&
          method !== "getElementsByTagName"
        ) {
          return;
        }
        if (!isWildcardDomSelector(node.arguments?.[0])) return;
        context.report({
          node,
          message:
            `Wildcard DOM walk (.${method}("*")) in features/workspace. ` +
            `Keep direct element handles or a tab index instead of scanning ` +
            `every descendant; the shell runs on every gesture frame.`,
        });
      },
    };
  },
};

/**
 * Rule: no-workspace-tree-mutation-outside-core
 *
 * Workspace tree invariants (parent links, tab ownership, split sizes) are
 * owned by `features/workspace/core`. DnD and view code call the public
 * Workspace API, never class internals. `removeChild` is also a common
 * DOM method, so the call half only fires in a file that imports a workspace
 * tree class — unrelated DOM removals in React or editor code stay clean.
 */
const WORKSPACE_TREE_IMPORTS = new Set([
  "Workspace",
  "WorkspaceSplit",
  "WorkspaceRoot",
  "WorkspaceSidedock",
  "WorkspaceTabs",
  "WorkspaceLeaf",
  "WorkspaceParent",
  "WorkspaceItem",
]);
const WORKSPACE_TREE_CONSTRUCTORS = new Set([
  "WorkspaceSplit",
  "WorkspaceRoot",
  "WorkspaceSidedock",
  "WorkspaceTabs",
  "WorkspaceLeaf",
]);
const WORKSPACE_TREE_MUTATORS = new Set([
  "insertChild",
  "moveChild",
  "removeChild",
  "replaceChild",
]);

function memberPropertyName(member) {
  const property = member?.property;
  if (!property) return null;
  if (property.type === "Identifier") return property.name;
  if (property.type === "Literal") return String(property.value);
  return null;
}

const noWorkspaceTreeMutationOutsideCore = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(RENDERER)) return {};
    if (file.includes("/features/workspace/core/")) return {};
    if (isTestFile(file)) return {};

    const treeImports = new Set();
    const constructorAliases = new Set(WORKSPACE_TREE_CONSTRUCTORS);

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers ?? []) {
          const imported = specifier.imported?.name ?? specifier.local?.name;
          const local = specifier.local?.name ?? imported;
          if (WORKSPACE_TREE_IMPORTS.has(imported)) treeImports.add(imported);
          if (WORKSPACE_TREE_CONSTRUCTORS.has(imported) && local) {
            constructorAliases.add(local);
          }
        }
      },
      NewExpression(node) {
        if (node.callee?.type !== "Identifier") return;
        if (!constructorAliases.has(node.callee.name)) return;
        context.report({
          node,
          message:
            `Constructs ${node.callee.name} outside features/workspace/core. ` +
            `Tree nodes are built by core and the persisted workspace; call ` +
            `the public Workspace API instead (ADR-0139).`,
        });
      },
      CallExpression(node) {
        if (treeImports.size === 0) return;
        const callee = node.callee;
        if (callee?.type !== "MemberExpression") return;
        const property = memberPropertyName(callee);
        if (!WORKSPACE_TREE_MUTATORS.has(property)) return;
        context.report({
          node,
          message:
            `Mutates the workspace tree (${property}) outside ` +
            `features/workspace/core. Parent/child links are owned by core; ` +
            `route the change through the public Workspace API (ADR-0139).`,
        });
      },
    };
  },
};

/**
 * Rule: no-json-stringify-in-portal-render
 *
 * `LeafPortalHost` renders every leaf on workspace changes; JSON.stringify in
 * that render path serializes leaf state on each pass and is the cheapest way
 * to regress the typing/interaction frame. Compare state by reference or
 * memoize the derived string outside render. Wave 5 activates this rule after
 * the remaining call sites migrate.
 */
const PORTAL_SCOPE = `${WORKSPACE_SCOPE}portal/`;

const noJsonStringifyInPortalRender = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(PORTAL_SCOPE) || isTestFile(file)) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee?.type !== "MemberExpression") return;
        if (
          callee.object?.type !== "Identifier" ||
          callee.object.name !== "JSON"
        ) {
          return;
        }
        if (memberPropertyName(callee) !== "stringify") return;
        context.report({
          node,
          message:
            "JSON.stringify in the leaf portal render path. Serializing leaf " +
            "state on every render breaks the typing frame; pass the value by " +
            "reference or memoize the string outside render.",
        });
      },
    };
  },
};

/**
 * Rule: no-duplicate-view-metadata
 *
 * View metadata has one owner: the shared view registry (`appViews` /
 * `app.views`). A per-feature `VIEW_TYPE_GLYPHS` map or a local
 * `NON_NAVIGATION_*` set drifts from the registry and answers icon/navigation
 * questions differently per surface. Wave 5 activates this rule after the
 * duplicates collapse into the registry.
 */
const DUPLICATE_VIEW_METADATA_NAMES = [
  /^VIEW_TYPE_GLYPHS$/,
  /^NON_NAVIGATION_/,
  /^DEFAULT_NON_NAVIGATION_/,
];

const noDuplicateViewMetadata = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    const inScope =
      file.includes(WORKSPACE_SCOPE) || file.endsWith("/app-shell/appViews.ts");
    if (!inScope || isTestFile(file)) return {};

    return {
      VariableDeclarator(node) {
        if (node.id?.type !== "Identifier") return;
        const name = node.id.name;
        if (
          !DUPLICATE_VIEW_METADATA_NAMES.some((pattern) => pattern.test(name))
        )
          return;
        context.report({
          node,
          message:
            `Duplicate view metadata '${name}' in the workspace shell. View ` +
            `type, glyph and navigation facts belong to the one view registry; ` +
            `derive them there instead of keeping a local copy.`,
        });
      },
    };
  },
};


/**
 * Rule: no-react-in-imperative-prompt
 *
 * The prompt stack (`packages/ui/src/components/prompt|file-picker|command-palette`)
 * is imperative DOM driven by vanilla primitive mounts (ADR-0136 amendment).
 * ReactNode props forced a hand-rolled React renderer into imperative rows;
 * the stack now consumes semantic icon names and the DOM icon adapter. Only
 * the named thin React hosts may import React/JSX or the React icon adapter;
 * the framework-free icon implementation files stay React-free as well.
 */
const PROMPT_STACK_SCOPES = [
  "/packages/ui/src/components/prompt/",
  "/packages/ui/src/components/file-picker/",
  "/packages/ui/src/components/command-palette/",
];
const PROMPT_REACT_HOST_SUFFIXES = [
  "/packages/ui/src/components/prompt/PromptHeaderHost.tsx",
  "/packages/ui/src/components/file-picker/FilePicker.tsx",
];
const REACT_FREE_ICON_SUFFIXES = [
  "/packages/ui/src/components/icons/dom.ts",
  "/packages/ui/src/components/icons/target.ts",
  "/packages/ui/src/components/icons/customIcons.ts",
  "/packages/ui/src/components/icons/geometry.ts",
  "/packages/ui/src/components/icons/special.ts",
];
const REACT_FREE_ICON_GLYPHS_SCOPE = "/packages/ui/src/components/icons/glyphs/";
const PROMPT_REACT_MODULE = /^(?:react(?:\/|$)|react-dom(?:\/|$))/;
const PROMPT_REACT_ICON_MODULE =
  /(?:^|\/)icons\/(?:Icon|ObsidianIcons)(?:\.tsx?)?$/;
const PROMPT_ICON_BARREL_SOURCE = /(?:^|\/)icons(?:\/index(?:\.ts)?)?$/;

function inPromptStackScope(file) {
  return !isTestFile(file) && PROMPT_STACK_SCOPES.some((scope) => file.includes(scope));
}

function isImperativePromptFile(file) {
  if (!inPromptStackScope(file)) return false;
  if (PROMPT_REACT_HOST_SUFFIXES.some((suffix) => file.endsWith(suffix))) {
    return false;
  }
  return true;
}

function isReactFreeIconFile(file) {
  if (isTestFile(file)) return false;
  if (file.includes(REACT_FREE_ICON_GLYPHS_SCOPE)) return true;
  return REACT_FREE_ICON_SUFFIXES.some((suffix) => file.endsWith(suffix));
}

function promptModuleSourceString(expr) {
  if (!expr || typeof expr !== "object") return undefined;
  if (typeof expr.value === "string") return expr.value;
  if (
    expr.type === "TemplateLiteral" &&
    Array.isArray(expr.quasis) &&
    expr.quasis.length >= 1
  ) {
    const cooked = expr.quasis[0]?.value?.cooked;
    return typeof cooked === "string" ? cooked : undefined;
  }
  return undefined;
}

const noReactInImperativePrompt = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isImperativePromptFile(file) && !isReactFreeIconFile(file)) return {};

    const reportModule = (node, expr) => {
      const source = promptModuleSourceString(expr);
      if (typeof source !== "string" || !PROMPT_REACT_MODULE.test(source)) {
        return;
      }
      context.report({
        node,
        message:
          `React import "${source}" in the imperative prompt stack. ` +
          `These modules stay framework-free DOM (ADR-0136 amendment); ` +
          `pass semantic icon names and use the DOM icon adapter. Only ` +
          `PromptHeaderHost.tsx and FilePicker.tsx are React hosts. Type-only ` +
          `React imports are banned too — ReactNode props are the contract ` +
          `this seam replaced.`,
      });
    };

    const reportReactIconImport = (node, source) => {
      if (!isImperativePromptFile(file) || typeof source !== "string") return;
      const importsIcon = (node.specifiers ?? []).some((specifier) => {
        const name =
          specifier.imported?.name ??
          specifier.imported?.value ??
          specifier.local?.name;
        return name === "Icon";
      });
      if (
        PROMPT_REACT_ICON_MODULE.test(source) ||
        (PROMPT_ICON_BARREL_SOURCE.test(source) && importsIcon)
      ) {
        context.report({
          node,
          message:
            `React icon adapter in the imperative prompt stack. ` +
            `These modules stay framework-free DOM (ADR-0136 amendment); ` +
            `use createIconSvg from the icons module instead.`,
        });
      }
    };

    const reportJsx = (node) => {
      context.report({
        node,
        message:
          `JSX in the imperative prompt stack. These modules stay ` +
          `framework-free DOM (ADR-0136 amendment); React JSX belongs in ` +
          `the named thin hosts only.`,
      });
    };

    return {
      ImportDeclaration(node) {
        reportModule(node, node.source);
        reportReactIconImport(node, promptModuleSourceString(node.source));
      },
      ExportNamedDeclaration(node) {
        if (node.source) reportModule(node, node.source);
      },
      ExportAllDeclaration(node) {
        reportModule(node, node.source);
      },
      ImportExpression(node) {
        reportModule(node, node.source);
      },
      TSImportType(node) {
        reportModule(node, node.parameter ?? node.source);
      },
      CallExpression(node) {
        if (
          node.callee?.type !== "Identifier" ||
          node.callee.name !== "require"
        ) {
          return;
        }
        reportModule(node, node.arguments?.[0]);
      },
      JSXElement: reportJsx,
      JSXFragment: reportJsx,
    };
  },
};

/**
 * Rule: no-adhoc-icon-dom
 *
 * Every app/package source renders icons through the shared icon module:
 * semantic names plus the React or DOM adapter. Hand-built SVG markup, raw
 * SVG DOM construction, and legacy icon helpers bypass the one resolver and
 * geometry table. The icon module, brand module, and a small allowlist of
 * genuine structural/illustrative SVG are exempt.
 */
const REMOVED_ICON_SYMBOLS = new Set([
  "glyphSvg",
  "glyphMarkup",
  "OBSIDIAN_GLYPH_MARKUP",
  "obsidianIconSvg",
  "dockToggleSvg",
  "basaltMarkSvg",
  "IconDescriptor",
  "renderIconDescriptor",
  "createGlyphSvg",
  "GlyphIconDescriptor",
  "NodeIconDescriptor",
]);
const NON_ICON_SVG_ALLOWLIST = [
  "/apps/desktop/src/renderer/features/canvas/components/CanvasPreviewStage.tsx",
  "/apps/desktop/src/renderer/features/canvas/components/GuidelineLines.tsx",
  "/apps/desktop/src/renderer/features/canvas/nodes/GhostCardNode.tsx",
  "/apps/desktop/src/renderer/features/folder-view/components/FolderShape.ts",
  "/packages/editor/src/perf/fixtures.ts",
  "/packages/editor/src/preview/inline-marks.ts",
  "/packages/ui/src/components/preview.ts",
];

function isIconImplementationFile(file) {
  return (
    file.includes("/packages/ui/src/components/icons/") ||
    file.includes("/packages/ui/src/components/brand/")
  );
}

function isIconDomRuleFile(file) {
  if (isTestFile(file) || isIconImplementationFile(file)) return false;
  if (file.includes("/apps/plugins/examples/")) return false;
  if (!file.includes("/apps/") && !file.includes("/packages/")) return false;
  return !NON_ICON_SVG_ALLOWLIST.some((suffix) => file.endsWith(suffix));
}

function hasSvgMarkupText(value) {
  return typeof value === "string" && /<\s*svg\b/i.test(value);
}

const noAdhocIconDom = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isIconDomRuleFile(file)) return {};

    const report = (node, label) => {
      context.report({
        node,
        message:
          `Ad-hoc icon SVG (${label}). Use a semantic icon name with ` +
          `createIconSvg from @workspace/ui/components/icons; ` +
          `raw SVG DOM, markup strings and legacy helpers bypass the shared ` +
          `resolver and geometry table.`,
      });
    };

    const inspectImport = (node) => {
      for (const specifier of node.specifiers ?? []) {
        const name =
          specifier.imported?.name ??
          specifier.imported?.value ??
          specifier.local?.name;
        if (typeof name === "string" && REMOVED_ICON_SYMBOLS.has(name)) {
          report(specifier, `removed icon helper "${name}"`);
          return;
        }
      }
    };

    return {
      ImportDeclaration: inspectImport,
      ExportNamedDeclaration(node) {
        if (node.source) inspectImport(node);
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee?.type === "Identifier" && REMOVED_ICON_SYMBOLS.has(callee.name)) {
          report(node, `removed icon helper "${callee.name}"`);
          return;
        }
        if (callee?.type !== "MemberExpression") return;
        const method = memberPropertyName(callee);
        if (method === "createElementNS") {
          report(node, "createElementNS");
          return;
        }
        if (method === "createElement") {
          const tag = node.arguments?.[0];
          if (tag?.type === "Literal" && tag.value === "svg") {
            report(node, 'createElement("svg")');
            return;
          }
        }
        if (method === "insertAdjacentHTML") {
          const html = node.arguments?.[1];
          if (html?.type === "Literal" && hasSvgMarkupText(html.value)) {
            report(node, "insertAdjacentHTML with SVG markup");
          }
        }
      },
      Literal(node) {
        if (hasSvgMarkupText(node.value)) report(node, "SVG markup string");
      },
      TemplateLiteral(node) {
        const hasSvg = (node.quasis ?? []).some((quasi) =>
          hasSvgMarkupText(quasi.value?.cooked) ||
          hasSvgMarkupText(quasi.value?.raw),
        );
        if (hasSvg) report(node, "SVG markup template");
      },
      JSXOpeningElement(node) {
        if (
          node.name?.type === "JSXIdentifier" &&
          node.name.name === "svg"
        ) {
          report(node, "inline <svg>");
        }
      },
    };
  },
};

/**
 * Rule: no-adhoc-prompt-virtualizer
 *
 * `PromptList.ts` owns prompt list windowing through the framework-free
 * `@tanstack/virtual-core` Virtualizer. A parallel virtualizer, a second
 * wrapper module, or `@tanstack/react-virtual` in the imperative prompt stack
 * reintroduces the drift the migration removed.
 */
const PROMPT_LIST_SUFFIX = "/packages/ui/src/components/prompt/PromptList.ts";
const BANNED_VIRTUALIZER_MODULES =
  /^(?:@tanstack\/react-virtual|react-window|react-virtuoso)(?:\/|$)/;
const CANONICAL_VIRTUALIZER_MODULE = "@tanstack/virtual-core";

const noAdhocPromptVirtualizer = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!inPromptStackScope(file)) return {};
    const isCanonicalList = file.endsWith(PROMPT_LIST_SUFFIX);
    let programNode = null;
    let importsCanonicalVirtualizer = false;

    const report = (node, label) => {
      context.report({
        node,
        message:
          `Parallel prompt virtualization (${label}). PromptList.ts owns ` +
          `prompt list windowing via @tanstack/virtual-core directly ` +
          `(ADR-0136 amendment); add list behavior to PromptList instead of ` +
          `a second virtualizer, wrapper module, or @tanstack/react-virtual ` +
          `in the imperative stack.`,
      });
    };

    const inspectModule = (node, expr) => {
      const source = promptModuleSourceString(expr);
      if (typeof source !== "string") return;
      if (source === CANONICAL_VIRTUALIZER_MODULE) {
        if (!isCanonicalList) {
          report(node, `"${source}" import outside PromptList.ts`);
          return;
        }
        for (const specifier of node.specifiers ?? []) {
          const imported = specifier.imported?.name ?? specifier.imported?.value;
          if (
            imported === "Virtualizer" &&
            specifier.importKind !== "type" &&
            node.importKind !== "type"
          ) {
            importsCanonicalVirtualizer = true;
          }
        }
        return;
      }
      if (BANNED_VIRTUALIZER_MODULES.test(source)) {
        report(node, `"${source}"`);
      }
    };

    return {
      Program(node) {
        programNode = node;
      },
      ImportDeclaration(node) {
        inspectModule(node, node.source);
      },
      ExportNamedDeclaration(node) {
        if (node.source) inspectModule(node, node.source);
      },
      ExportAllDeclaration(node) {
        inspectModule(node, node.source);
      },
      ImportExpression(node) {
        inspectModule(node, node.source);
      },
      TSImportType(node) {
        inspectModule(node, node.parameter ?? node.source);
      },
      CallExpression(node) {
        if (
          node.callee?.type !== "Identifier" ||
          node.callee.name !== "require"
        ) {
          return;
        }
        inspectModule(node, node.arguments?.[0]);
      },
      ClassDeclaration(node) {
        if (isCanonicalList || node.id?.type !== "Identifier") return;
        if (/virtuali[sz]er/i.test(node.id.name)) {
          report(node, `class ${node.id.name}`);
        }
      },
      FunctionDeclaration(node) {
        if (isCanonicalList || node.id?.type !== "Identifier") return;
        if (/virtuali[sz]er/i.test(node.id.name)) {
          report(node, `function ${node.id.name}`);
        }
      },
      VariableDeclarator(node) {
        if (isCanonicalList || node.id?.type !== "Identifier") return;
        if (/virtuali[sz]er/i.test(node.id.name)) {
          report(node, `variable ${node.id.name}`);
        }
      },
      "Program:exit"() {
        if (!isCanonicalList || importsCanonicalVirtualizer) return;
        report(
          programNode ?? { type: "Program" },
          "PromptList.ts missing canonical @tanstack/virtual-core Virtualizer import",
        );
      },
    };
  },
};

/**
 * Rule: no-react-in-runtime-layers (G1, final Stage 4 contract)
 *
 * All first-party Basalt code is Vanilla TS/JSX-free after Stage 4. React,
 * React DOM, @ui-sdk/react, removed @workspace/views and removed React hook
 * subpaths may be imported only by the quarantined vendor islands
 * (`features/canvas/**`, `features/drawing/**`) and the single host-owned
 * escape root (`app-shell/vendorEscapeRoot.tsx`). First-party source may not
 * author JSX outside those files either; type-only React imports are banned
 * so interfaces do not smuggle React back in.
 *
 * Tests are skipped (test-only React renderers stay for vendor islands);
 * there is no first-party source allowlist, so recreated legacy paths cannot
 * bypass the rule.
 */
const FIRST_PARTY_REACT_IMPORT =
  /^(?:react|react-dom|scheduler)(?:\/|$)|^@ui-sdk\/react(?:\/|$)|^@workspace\/views(?:\/|$)|^@workspace\/(?:utils|commands|keybindings)\/react(?:-entry)?$/;

function isFirstPartyReactExempt(file) {
  if (isTestFile(file)) return true;
  return (
    file.endsWith("/apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx") ||
    isVendorIslandFile(file)
  );
}

const noReactInRuntimeLayers = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!file.includes(SRC_APPS) && !file.includes(SRC_PACKAGES)) return {};
    if (isFirstPartyReactExempt(file)) return {};

    const sourceString = (expr) => {
      if (!expr || typeof expr !== "object") return undefined;
      if (typeof expr.value === "string") return expr.value;
      if (expr.type === "StringLiteral") return expr.text;
      return undefined;
    };
    const check = (node, expr) => {
      const source = sourceString(expr);
      if (typeof source !== "string" || !FIRST_PARTY_REACT_IMPORT.test(source)) {
        return;
      }
      context.report({
        node,
        message:
          `First-party React import "${source}" outside the vendor islands/` +
          `escape root. After Stage 4 only features/canvas/**, ` +
          `features/drawing/**, and app-shell/vendorEscapeRoot.tsx may ` +
          `import React or @ui-sdk/react (ADR-0151).`,
      });
    };
    return {
      ImportDeclaration(node) {
        check(node, node.source);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source);
      },
      ExportAllDeclaration(node) {
        check(node, node.source);
      },
      ImportExpression(node) {
        check(node, node.source);
      },
      TSImportType(node) {
        check(node, node.parameter ?? node.source);
      },
      CallExpression(node) {
        if (node.callee?.type !== "Identifier" || node.callee.name !== "require") {
          return;
        }
        check(node, node.arguments?.[0]);
      },
      JSXElement(node) {
        context.report({
          node,
          message:
            `First-party JSX in ${file} outside the vendor islands / escape ` +
            `root. First-party UI is vanilla DOM (ADR-0151).`,
        });
      },
      JSXFragment(node) {
        context.report({
          node,
          message:
            `First-party JSX fragment in ${file} outside the vendor islands / ` +
            `escape root. First-party UI is vanilla DOM (ADR-0151).`,
        });
      },
    };
  },
};

/**
 * Rule: no-module-mutable-singleton (G2)
 *
 * No module-level mutable state outside a host or vault owner. Covers the
 * host/shared/app-shell runtime layers, ALL non-test feature source, and the
 * first-party packages (`app-api`, `utils`, `platform`, `commands`,
 * `keybindings`, `icons`, `ui`). Banned top-level shapes:
 *   - `let` / `var` declarations
 *   - mutable `Map`/`Set`/`WeakMap`/`WeakSet`, emitters, or store/signal/
 *     controller/service/manager/cache/registry singletons (even typed
 *     `Readonly*`; a `new Map()/new Set()` is still mutable)
 *   - mutable object/array initializers not frozen (`Object.freeze`) or
 *     declared `as const` / `Readonly*`
 *   - `Object.freeze` is accepted only for literal objects/arrays; frozen
 *     factory calls, `Object.fromEntries`/`Object.assign`, and frozen
 *     `new Map()/new Set()` are rejected
 *   - unfrozen method calls returning fresh mutable state (`themes.map(...)`,
 *     `Object.values(...)`, ...)
 *   - class static mutable fields
 *   - top-level mutation statements (assignments, updates, top-level loops or
 *     side-effect calls evaluated at module load)
 *   - state-creating factory calls beyond only `create*`/`make*` prefixes
 *     (`build*`, `install*`, `configure*`, `register*`, `open*`, `start*`,
 *     `get*`, `assemble*`, `signal()`, `computed()`, ...)
 *
 * `main.ts`/`earlyIpc.ts` are the single boot bootstrap and are exempt.
 * Generated contract files and the jsdom test harness setup are not
 * hand-owned state. Only documented single-owner refs (the active runtime/
 * host refs, the canonical signal scheduler), and dev/bench-only
 * instrumentation modules are allowlisted with explicit reasons — never
 * whole store families. Symbol-level allowlist entries apply only to
 * `let`/`var` owner refs initialized to `null`; they never exempt a fresh
 * mutable initializer or `const` state.
 */
const G2_ALLOWED_MODULE_STATE = new Map([
  [
    "apps/desktop/src/renderer/shared/actions/appRuntimeRef.ts",
    "documented active vault-runtime reference (single host/vault owner seam)",
  ],
  [
    "apps/desktop/src/renderer/shared/session/hostRef.ts",
    "documented active host reference (single host owner seam)",
  ],
  [
    "packages/utils/src/signal.ts",
    "synchronous signal evaluation scheduler state of the single signal primitive",
  ],
  [
    "apps/desktop/src/renderer/shared/commands/testUtils.ts",
    "test-only command/keybinding fixture harness",
  ],
  [
    "apps/desktop/src/renderer/shared/benchmarks/tti/marks.ts",
    "boot TTI mark recorder for the single boot measurement session",
  ],
  [
    "apps/desktop/src/renderer/shared/benchmarks/tti/report.ts",
    "single-write TTI report latch for the boot measurement session",
  ],
  [
    "apps/desktop/src/renderer/shared/benchmarks/noteOpen.ts",
    "dev/bench-only note-open harness run counters",
  ],
  [
    "apps/desktop/src/renderer/shared/benchmarks/services.ts",
    "dev/bench-only bench pane and trace latches",
  ],
  [
    "apps/desktop/src/renderer/shared/benchmarks/editorBench.ts",
    "dev/bench-only editor benchmark fixture latch",
  ],
  [
    "apps/desktop/src/renderer/shared/benchmarks/previewBench.ts",
    "dev/bench-only preview benchmark fixture latch",
  ],
  [
    "apps/desktop/src/renderer/shared/commands/devBenchmarks.ts",
    "dev/bench-only command watchdog and re-entrancy latches",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/bridge.ts",
    "dev/bench-only UI SDK agent bridge singleton",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/tools/probe.ts",
    "dev/bench-only frame probe session state",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/tools/probe-ipc.ts",
    "dev/bench-only probe IPC timeline buffer",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/tools/probe-snapshot.ts",
    "dev/bench-only probe input identity map",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/tools/probe-surfaces.ts",
    "dev/bench-only probe surface open/restore state",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/tools/layoutAudit.ts",
    "dev/bench-only layout audit clipping diagnostics",
  ],
  [
    "apps/desktop/src/renderer/shared/agent/tools/vaultFixture.ts",
    "dev/bench-only agent fixture seed tracker",
  ],
  [
    "apps/desktop/src/renderer/features/bases/lib/benchHook.ts",
    "dev/bench-only bases ready-waiter hook",
  ],
  [
    "apps/desktop/src/renderer/features/bases/lib/benchmark.ts",
    "dev/bench-only bases benchmark run state",
  ],
  [
    "apps/desktop/src/renderer/features/bases/lib/benchmarkFixtures.ts",
    "dev/bench-only bases benchmark fixture counters",
  ],
  [
    "apps/desktop/src/renderer/features/canvas/lib/benchHook.ts",
    "dev/bench-only canvas ready-waiter hook",
  ],
  [
    "apps/desktop/src/renderer/features/canvas/lib/benchmark.ts",
    "dev/bench-only canvas benchmark run state",
  ],
  [
    "apps/desktop/src/renderer/features/drawing/lib/benchHook.ts",
    "dev/bench-only drawing ready-waiter hook",
  ],
  [
    "apps/desktop/src/renderer/features/drawing/lib/benchmark.ts",
    "dev/bench-only drawing benchmark run state",
  ],
  [
    "apps/desktop/src/renderer/features/search/lib/benchmark/spec.ts",
    "dev/bench-only search benchmark fixture latch",
  ],
  [
    "apps/desktop/src/renderer/features/graph/lib/benchState.ts",
    "dev/bench-only graph frame/error bench latch",
  ],
  [
    "apps/desktop/src/renderer/features/graph/lib/benchmark.ts",
    "dev/bench-only graph benchmark endpoints/rep state",
  ],
  [
    "apps/desktop/src/renderer/features/graph/parity/harness.ts",
    "dev-only graph parity harness page bootstrap",
  ],
  [
    "packages/ui/src/test/setup.ts",
    "test-only jsdom DOM API stubs",
  ],
  [
    "apps/desktop/src/renderer/features/editor/lib/controller/wordStats.worker.ts",
    "dedicated Web Worker entrypoint owning its worker-global message handler",
  ],
]);

/** Narrow symbol-level allowances for single-owner refs inside otherwise
 * checked files. Key: file rel path → Map(symbol name → reason). */
const G2_ALLOWED_SYMBOLS = new Map([
  [
    "apps/desktop/src/renderer/features/editor/lib/pasteAsPicker.ts",
    new Map([
      [
        "activePasteStore",
        "single-owner active vault editor paste-chooser store ref; null-initialized and installed/cleared by appRuntime disposal with reset on vault reset",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/editor/lib/composerOverlay.ts",
    new Map([
      [
        "activeComposerStore",
        "single-owner active vault composer overlay store ref; null-initialized and installed/cleared by appRuntime disposal with reset on vault reset",
      ],
    ]),
  ],


  [
    "apps/desktop/src/renderer/features/canvas/lib/canvasFeatureState.ts",
    new Map([
      [
        "activeCanvasState",
        "single-owner active vault canvas interaction state ref; null-initialized and installed/cleared by appRuntime disposal with reset on vault reset",
      ],
    ]),
  ],

  [
    "apps/desktop/src/renderer/features/drawing/lib/drawingFeatureState.ts",
    new Map([
      [
        "activeDrawingState",
        "single-owner active vault drawing interaction state ref; null-initialized and installed/cleared by appRuntime disposal with reset on vault reset",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/editor/lib/frontmatter-wasm.ts",
    new Map([
      [
        "boundRuntime",
        "single-owner host WasmRuntimeService binding for the lazy editor chunk; null-initialized, bound by hostServices loader, and cleared with bindEditorWasmRuntime(null) on host dispose",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/editor/lib/registry.ts",
    new Map([
      [
        "activeRegistry",
        "single-owner active vault editor-controller registry ref; installed/cleared by appRuntime disposal",
      ],
      [
        "testRegistryOverride",
        "test-only editor-controller registry override installed/cleared by shared test harness",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/editor/lib/pluginRuntime.ts",
    new Map([
      [
        "runtime",
        "single-owner lazy editor chunk plugin-extension builder binding (static pure builder functions installed once when the editor chunk evaluates)",
      ],
    ]),
  ],
  [
    "packages/commands/src/pinned.ts",
    new Map([
      [
        "activeAdapter",
        "documented active vault pinned-command storage adapter ref; installed/released by runtime-owned workspace pins controller",
      ],
    ]),
  ],
  [
    "packages/commands/src/recents.ts",
    new Map([
      [
        "activeAdapter",
        "documented active vault recent-command storage adapter ref; installed/released by runtime-owned workspace recents controller",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/tasks/lib/tasksFeatureState.ts",
    new Map([
      [
        "activeTasksState",
        "single-owner active vault task context/row-service state ref; null-initialized and installed/cleared by appRuntime disposal with reset on vault reset",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/bases/lib/basesFeatureState.ts",
    new Map([
      [
        "activeBasesState",
        "single-owner active vault bases host/click/warning state ref; null-initialized and installed/cleared by appRuntime disposal with reset on vault reset",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/plugins/lib/pluginClientRef.ts",
    new Map([
      [
        "activeState",
        "single-owner active vault plugin-host client binding state ref; null-initialized, created on bind, and reset/cleared on vault runtime disposal",
      ],
    ]),
  ],
  [
    "apps/desktop/src/renderer/features/plugins/lib/pluginEventBus.ts",
    new Map([
      [
        "activeBus",
        "single-owner active vault plugin event broker ref; null-initialized, created/installed by appRuntime plugin binding, and cleared/uninstalled on disposal",
      ],
    ]),
  ],
]);

function g2Relative(file) {
  for (const marker of ["/apps/", "/packages/"]) {
    const index = file.indexOf(marker);
    if (index !== -1) return file.slice(index + 1);
  }
  return file;
}

function isG2ScopedFile(file) {
  const rel = g2Relative(file);
  if (
    rel === "apps/desktop/src/renderer/main.ts" ||
    rel === "apps/desktop/src/renderer/earlyIpc.ts"
  ) {
    return false;
  }
  if (rel.includes("/generated/") || /\.generated\.[cm]?[jt]sx?$/.test(rel)) {
    return false;
  }
  return (
    rel.startsWith("apps/desktop/src/renderer/app-shell/") ||
    rel.startsWith("apps/desktop/src/renderer/shared/") ||
    rel.startsWith("apps/desktop/src/renderer/features/") ||
    rel.startsWith("packages/app-api/src/") ||
    rel.startsWith("packages/utils/src/") ||
    rel.startsWith("packages/platform/src/") ||
    rel.startsWith("packages/commands/src/") ||
    rel.startsWith("packages/keybindings/src/") ||
    rel.startsWith("packages/icons/src/") ||
    rel.startsWith("packages/ui/src/")
  );
}

function isTopLevelDeclaration(node) {
  const parent = node.parent;
  if (!parent) return true;
  if (parent.type === "Program") return true;
  return (
    parent.type === "ExportNamedDeclaration" &&
    (parent.parent === undefined || parent.parent?.type === "Program")
  );
}

function isTopLevelStatement(node) {
  const parent = node.parent;
  if (!parent) return true;
  if (parent.type === "Program") return true;
  return (
    parent.type === "ExportNamedDeclaration" &&
    (parent.parent === undefined || parent.parent?.type === "Program")
  );
}

function isReadonlyTypeAnnotation(id) {
  const annotation = id?.typeAnnotation?.typeAnnotation ?? id?.typeAnnotation;
  if (!annotation) return false;
  if (
    annotation.type === "TSTypeOperator" &&
    annotation.operator === "readonly"
  ) {
    return true;
  }
  if (
    annotation.type === "TSTypeReference" &&
    annotation.typeName?.name === "ReadonlyArray"
  ) {
    return true;
  }
  let name;
  if (annotation.type === "TSTypeReference") {
    name = annotation.typeName?.name ?? annotation.typeName?.right?.name;
  } else if (annotation.type === "Identifier") {
    name = annotation.name;
  }
  return (
    typeof name === "string" &&
    /^(?:ReadonlySet|ReadonlyMap|ReadonlyArray|Readonly)$/.test(name)
  );
}

function g2Unwrap(node) {
  let current = node;
  while (
    current &&
    (current.type === "TSAsExpression" ||
      current.type === "TSSatisfiesExpression" ||
      current.type === "TSNonNullExpression" ||
      current.type === "ParenthesizedExpression" ||
      current.type === "TypeAssertionExpression")
  ) {
    current = current.expression;
  }
  return current;
}

function isConstAssertion(node) {
  if (!node) return false;
  if (node.type !== "TSAsExpression") return false;
  const annotation = node.typeAnnotation;
  if (!annotation) return false;
  if (annotation.type === "TSTypeReference") {
    return annotation.typeName?.name === "const";
  }
  return annotation.kind === "const" || annotation.type === "TSConstKeyword";
}

function g2CalleeName(callee) {
  if (!callee) return undefined;
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" || callee.type === "OptionalMemberExpression") {
    return callee.property?.name;
  }
  return undefined;
}

function isObjectFreezeCall(node) {
  const call = g2Unwrap(node);
  if (!call || call.type !== "CallExpression") return false;
  const callee = call.callee;
  if (
    callee?.type === "MemberExpression" &&
    callee.object?.type === "Identifier" &&
    callee.object.name === "Object" &&
    callee.property?.name === "freeze"
  ) {
    return true;
  }
  return false;
}

const G2_MUTABLE_CONTAINERS = new Set([
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "EventEmitter",
  "Emitter",
  "EventBus",
  "EventTarget",
  "Subject",
  "BehaviorSubject",
  "ReplaySubject",
]);
const G2_STATELESS_CONSTRUCTORS = new Set([
  "AbortController",
  "AbortSignal",
  "Date",
  "Error",
  "RegExp",
  "TextDecoder",
  "TextEncoder",
  "URL",
  "URLSearchParams",
  "Uint8Array",
  "Uint16Array",
  "Uint32Array",
  "Int32Array",
  "Float32Array",
  "Float64Array",
]);
const G2_SINGLETON_CONSTRUCTOR =
  /(?:Store|Signal|Emitter|EventBus|Bus|Core|Registry|Cache|Controller|Manager|Service|Ref|Probe|Sampler|Client|Session|History|State|Queue|Tracker|Mapper|Adapter)$/;
const G2_STATEFUL_CALL =
  /^(?:(?:create|make|build|install|configure|register|open|start|begin|init|setup|attach|acquire|load|seed|assemble|ensure|get|bind)[A-Z]|signal$|computed$)/;
const G2_STATELESS_CALLS = new Set([
  "memo",
  "lazy",
  "forwardRef",
  "createContext",
  "Symbol",
  "deepEqual",
]);
/** Calls returning a fresh mutable array/record that were previously missed by
 * only matching factory prefixes (`themes.map(...)`, `Object.values(...)`). */
const G2_MUTABLE_RETURN_METHODS = new Set([
  "map",
  "filter",
  "slice",
  "splice",
  "concat",
  "flatMap",
  "flat",
  "split",
  "match",
  "matchAll",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
  "toSorted",
  "toReversed",
  "toSpliced",
  "with",
  "keys",
  "values",
  "entries",
  "getOwnPropertyNames",
  "getOwnPropertySymbols",
]);

function g2NewExpressionViolation(init) {
  if (!init || init.type !== "NewExpression") return null;
  const name = g2CalleeName(init.callee);
  if (typeof name !== "string") return null;
  if (G2_STATELESS_CONSTRUCTORS.has(name)) return null;
  if (G2_MUTABLE_CONTAINERS.has(name) || G2_SINGLETON_CONSTRUCTOR.test(name)) {
    return `singleton instance "new ${name}()"`;
  }
  return null;
}

function g2CallExpressionViolation(node) {
  const name = g2CalleeName(node.callee);
  if (typeof name !== "string") return null;
  if (G2_STATELESS_CALLS.has(name)) return null;
  const isObjectFactory =
    node.callee?.type === "MemberExpression" &&
    node.callee.object?.type === "Identifier" &&
    node.callee.object.name === "Object" &&
    (name === "assign" || name === "fromEntries" || name === "create");
  if (isObjectFactory) return `Object.${name}()`;
  if (G2_STATEFUL_CALL.test(name)) return `factory singleton "${name}()"`;
  if (
    (node.callee?.type === "MemberExpression" ||
      node.callee?.type === "OptionalMemberExpression") &&
    G2_MUTABLE_RETURN_METHODS.has(name)
  ) {
    return `mutable result from ".${name}()"`;
  }
  if (
    node.callee?.type === "MemberExpression" &&
    node.callee.object?.type === "Identifier" &&
    node.callee.object.name === "Array" &&
    (name === "from" || name === "of")
  ) {
    return `mutable result from "Array.${name}()"`;
  }
  return null;
}

function g2FrozenValueViolation(node) {
  const inner = g2Unwrap(node.arguments?.[0]);
  if (!inner) return "Object.freeze() without a literal argument";
  if (inner.type === "ObjectExpression" || inner.type === "ArrayExpression") {
    return null;
  }
  if (inner.type === "NewExpression") {
    return (
      g2NewExpressionViolation(inner) ??
      "Object.freeze() argument is not an object/array literal"
    );
  }
  if (inner.type === "CallExpression") {
    if (isObjectFreezeCall(inner)) {
      return g2FrozenValueViolation(inner);
    }
    const reason = g2CallExpressionViolation(inner);
    if (reason) return `frozen ${reason}`;
    const name = g2CalleeName(inner.callee);
    return `frozen call "${name ?? "anonymous"}()" is not a literal`;
  }
  return "Object.freeze() argument is not an object/array literal";
}

function g2InitializerViolation(init, id) {
  if (!init) return null;
  const constAsserted = isConstAssertion(init);
  const outer = init;
  const node = g2Unwrap(init);
  if (!node) return null;

  if (isObjectFreezeCall(outer) || isObjectFreezeCall(node)) {
    return g2FrozenValueViolation(node);
  }

  if (node.type === "ObjectExpression" || node.type === "ArrayExpression") {
    if (constAsserted) return null;
    if (isReadonlyTypeAnnotation(id)) return null;
    const shape = node.type === "ObjectExpression" ? "object" : "array";
    return `mutable ${shape} initializer`;
  }

  if (node.type === "NewExpression") {
    return g2NewExpressionViolation(node);
  }

  if (node.type === "CallExpression") {
    return g2CallExpressionViolation(node);
  }
  return null;
}

function g2IsNullishOwnerInit(init) {
  if (!init) return true;
  const node = g2Unwrap(init);
  return (
    (node?.type === "Literal" && node.value === null) ||
    (node?.type === "Identifier" && node.name === "undefined")
  );
}

const noModuleMutableSingleton = {
  meta: { type: "problem" },
  create(context) {
    const file = toPosix(context.filename);
    if (!isG2ScopedFile(file)) return {};
    if (isTestFile(file)) return {};
    const rel = g2Relative(file);
    if (G2_ALLOWED_MODULE_STATE.has(rel)) return {};
    const allowedSymbols = G2_ALLOWED_SYMBOLS.get(rel);

    const report = (node, what) => {
      context.report({
        node,
        message:
          `G2 module-mutable-singleton: top-level ${what} in ${rel}. ` +
          `Module-level mutable state must live on the host/vault owner ` +
          `(App/BasaltHost/VaultPresentation) and be injected/disposed; ` +
          `only documented single-owner refs or dev/bench instrumentation ` +
          `are allowlisted with a reason.`,
      });
    };

    return {
      VariableDeclaration(node) {
        if (!isTopLevelDeclaration(node)) return;
        for (const decl of node.declarations) {
          const name = decl.id?.name ?? "<binding>";
          if (node.kind === "let" || node.kind === "var") {
            if (
              allowedSymbols?.has(name) &&
              g2IsNullishOwnerInit(decl.init)
            ) {
              continue;
            }
            report(decl, `${node.kind} "${name}"`);
            continue;
          }
          if (node.kind !== "const") continue;
          const reason = g2InitializerViolation(decl.init, decl.id);
          if (reason) report(decl, reason);
        }
      },
      PropertyDefinition(node) {
        const classBody = node.parent;
        if (
          !classBody ||
          classBody.type !== "ClassBody" ||
          !isTopLevelStatement(classBody.parent ?? {})
        ) {
          return;
        }
        const modifiers = node.accessibility ?? [];
        const isStatic =
          node.static === true ||
          (Array.isArray(node.modifiers) &&
            node.modifiers.some((m) => m.kind === "static" || m.value === "static")) ||
          (typeof modifiers === "string" && modifiers.includes("static"));
        if (!isStatic) return;
        const isReadonly =
          node.readonly === true ||
          (Array.isArray(node.modifiers) &&
            node.modifiers.some(
              (m) => m.kind === "readonly" || m.value === "readonly",
            ));
        const name = node.key?.name ?? node.key?.value ?? "<field>";
        if (isReadonly && !g2InitializerViolation(node.value, null)) return;
        report(node, `mutable class static field "${name}"`);
      },
      ExpressionStatement(node) {
        if (!isTopLevelStatement(node)) return;
        const expr = node.expression;
        if (!expr) return;
        if (
          expr.type === "AssignmentExpression" ||
          expr.type === "UpdateExpression"
        ) {
          report(node, "mutation statement");
          return;
        }
        if (expr.type === "CallExpression") {
          report(node, "side-effect call evaluated at module load");
        }
      },
      ForStatement(node) {
        if (isTopLevelStatement(node)) report(node, "module-load loop");
      },
      ForOfStatement(node) {
        if (isTopLevelStatement(node)) report(node, "module-load loop");
      },
      ForInStatement(node) {
        if (isTopLevelStatement(node)) report(node, "module-load loop");
      },
      WhileStatement(node) {
        if (isTopLevelStatement(node)) report(node, "module-load loop");
      },
      DoWhileStatement(node) {
        if (isTopLevelStatement(node)) report(node, "module-load loop");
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
    "no-ui-sdk-imports-in-apps": noUiSdkImportsInApps,
    "no-raw-button-in-apps": noRawButtonInApps,
    "no-raw-input-in-apps": noRawInputInApps,
    "no-sidebar-vocabulary": noSidebarVocabulary,
    "no-strip-vocabulary": noStripVocabulary,
    "no-deep-feature-imports": noDeepFeatureImports,
    "no-heavy-vendor-in-shell": noHeavyVendorInShell,
    "no-adhoc-path-parsing": noAdhocPathParsing,
    "no-adhoc-font-size": noAdhocFontSize,
    "no-adhoc-link-resolution": noAdhocLinkResolution,
    "no-side-effects-in-barrels": noSideEffectsInBarrels,
    "no-getstate-in-getter": noGetStateInGetter,
    "no-getstate-in-memo": noGetStateInMemo,
    "no-unregistered-listeners": noUnregisteredListeners,
    "no-adhoc-markdown-renderer": noAdhocMarkdownRenderer,
    "max-file-lines": maxFileLines,
    "no-direct-vault-reads": noDirectVaultReads,
    "no-app-context": noAppContext,
    "no-raw-vault-listeners": noRawVaultListeners,
    "no-mirror-store-fields": noMirrorStoreFields,
    "no-native-title-tooltip": noNativeTitleTooltip,
    "no-bridge-token-classes": noBridgeTokenClasses,
    "no-aria-pressed-on-button": noAriaPressedOnButton,
    "no-react-in-workspace-core": noReactInWorkspaceCore,
    "no-wildcard-dom-walk-in-workspace": noWildcardDomWalkInWorkspace,
    "no-workspace-tree-mutation-outside-core":
      noWorkspaceTreeMutationOutsideCore,
    "no-json-stringify-in-portal-render": noJsonStringifyInPortalRender,
    "no-duplicate-view-metadata": noDuplicateViewMetadata,
    "no-react-in-imperative-prompt": noReactInImperativePrompt,
    "no-adhoc-icon-dom": noAdhocIconDom,
    "no-adhoc-prompt-virtualizer": noAdhocPromptVirtualizer,
    "no-react-in-runtime-layers": noReactInRuntimeLayers,
    "no-module-mutable-singleton": noModuleMutableSingleton,
  },
};
