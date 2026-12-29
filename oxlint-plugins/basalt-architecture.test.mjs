import { describe, expect, it } from "vitest";
import plugin from "./basalt-architecture.mjs";

describe("basalt/no-adhoc-path-parsing", () => {
  const rule = plugin.rules["no-adhoc-path-parsing"];

  it("reports .split('/').pop() in apps/desktop/src/renderer file", () => {
    const reported = [];
    const context = {
      filename:
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);

    // Simulate AST for path.split("/").pop()
    listeners.CallExpression({
      callee: {
        type: "MemberExpression",
        property: { name: "pop" },
        object: {
          type: "CallExpression",
          callee: {
            type: "MemberExpression",
            property: { name: "split" },
          },
          arguments: [{ type: "Literal", value: "/" }],
        },
      },
    });

    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("basename()");
  });

  it("reports .lastIndexOf('/') in apps/desktop/src/renderer file", () => {
    const reported = [];
    const context = {
      filename:
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);

    // Simulate AST for path.lastIndexOf("/")
    listeners.CallExpression({
      callee: {
        type: "MemberExpression",
        property: { name: "lastIndexOf" },
      },
      arguments: [{ type: "Literal", value: "/" }],
    });

    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("basename() or dirname()");
  });

  it("reports .endsWith('.md') in a package file", () => {
    const reported = [];
    const context = {
      filename: "/home/user/Basalt/packages/editor/src/input/note.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);

    listeners.CallExpression({
      callee: {
        type: "MemberExpression",
        property: { name: "endsWith" },
      },
      arguments: [{ type: "Literal", value: ".md" }],
    });

    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("isMarkdownPath()");
  });

  it("reports .endsWith('.excalidraw.md') as a drawing check", () => {
    const reported = [];
    const context = {
      filename:
        "/home/user/Basalt/apps/desktop/src/renderer/features/drawing/note.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);

    listeners.CallExpression({
      callee: {
        type: "MemberExpression",
        property: { name: "endsWith" },
      },
      arguments: [{ type: "Literal", value: ".excalidraw.md" }],
    });

    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("isDrawingPath()");
  });

  it("reports .replace(/\\.md$/i, '') as ad-hoc suffix stripping", () => {
    const reported = [];
    const context = {
      filename:
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);

    listeners.CallExpression({
      callee: {
        type: "MemberExpression",
        property: { name: "replace" },
      },
      arguments: [
        { type: "Literal", regex: { pattern: "\\.md$", flags: "i" } },
        { type: "Literal", value: "" },
      ],
    });

    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("basenameWithoutMd()");
  });

  it("ignores a non-leaf suffix such as .json", () => {
    const reported = [];
    const context = {
      filename: "/home/user/Basalt/packages/theme/build.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);
    listeners.CallExpression({
      callee: {
        type: "MemberExpression",
        property: { name: "endsWith" },
      },
      arguments: [{ type: "Literal", value: ".json" }],
    });

    expect(reported).toHaveLength(0);
  });

  it("exempts the canonical path implementation", () => {
    const reported = [];
    const context = {
      filename: "/home/user/Basalt/packages/utils/src/paths.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    expect(rule.create(context)).toEqual({});
  });

  it("ignores test files", () => {
    const reported = [];
    const context = {
      filename:
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.test.ts",
      report: (diagnostic) => reported.push(diagnostic),
    };

    const listeners = rule.create(context);
    expect(listeners).toEqual({});
  });
});

describe("basalt/no-direct-vault-reads", () => {
  const rule = plugin.rules["no-direct-vault-reads"];

  const run = (
    command,
    source = "",
    filename = "/home/user/Basalt/apps/desktop/src/renderer/features/vault/components/TagsView.tsx",
    callee = "invoke",
  ) => {
    const reported = [];
    const context = {
      filename,
      sourceCode: { getText: () => source },
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.CallExpression?.({
      callee: { type: "Identifier", name: callee },
      arguments: [{ type: "Literal", value: command }],
    });
    return reported;
  };

  it("reports a direct derived read in a view", () => {
    const reported = run("get_tag_counts", "invoke('get_tag_counts')");
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("outside its owner");
  });

  it("allows the App hub owner module", () => {
    const reported = run(
      "get_tag_counts",
      "invoke('get_tag_counts')",
      "/home/user/Basalt/apps/desktop/src/renderer/shared/app/MetadataClient.ts",
    );
    expect(reported).toHaveLength(0);
  });

  it("does not exempt a view that only mentions an owner", () => {
    const reported = run(
      "get_tag_counts",
      "// the owner store calls get_tag_counts\ninvoke('get_tag_counts')",
    );
    expect(reported).toHaveLength(1);
  });

  it("reports a coreBulk derived read in a view", () => {
    const reported = run("get_graph", "", undefined, "coreBulk");
    expect(reported).toHaveLength(1);
  });

  it("reports a derived read from a renderer view helper", () => {
    const reported = run(
      "get_tag_counts",
      "",
      "/home/user/Basalt/apps/desktop/src/renderer/shared/Tags.ts",
    );
    expect(reported).toHaveLength(1);
  });

  it("ignores endpoints outside the derived-read map", () => {
    const reported = run("get_tasks");
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-app-context", () => {
  const rule = plugin.rules["no-app-context"];

  const run = (
    filename,
    callee = { type: "Identifier", name: "createContext" },
  ) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.CallExpression?.({ callee, arguments: [] });
    return reported;
  };

  it("reports an application context in a feature store", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/editor/lib/paneStore.ts",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("App hub");
  });

  it("allows an allowlisted local context", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/graph/store/graphLeafStore.ts",
    );
    expect(reported).toHaveLength(0);
  });

  it("reports a recreated canvas context outside the allowlist", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/canvas/lib/CanvasContext.ts",
    );
    expect(reported).toHaveLength(1);
  });

  it("reports React.createContext too", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/editor/lib/paneStore.ts",
      { type: "MemberExpression", property: { name: "createContext" } },
    );
    expect(reported).toHaveLength(1);
  });

  it("ignores files outside the renderer scope", () => {
    const reported = run("/home/user/Basalt/packages/editor/src/x.ts");
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-raw-vault-listeners", () => {
  const rule = plugin.rules["no-raw-vault-listeners"];

  const run = (filename, topic = "vault://batch-file-changed") => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.CallExpression?.({
      callee: { type: "Identifier", name: "listen" },
      arguments: [{ type: "Literal", value: topic }],
    });
    return reported;
  };

  it("reports a raw vault listener outside the bridge", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/tags/vaultTagsStore.ts",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("app.events");
  });

  it("allows the App hub ingress", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/shared/app/eventIngress.ts",
    );
    expect(reported).toHaveLength(0);
  });

  it("ignores non-vault topics", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/tags/vaultTagsStore.ts",
      "window:resize",
    );
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-mirror-store-fields", () => {
  const rule = plugin.rules["no-mirror-store-fields"];

  const run = (filename, key = "activeNote", nodeType = "Property") => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Program?.({
      type: "Program",
      body: [
        {
          type: nodeType,
          computed: false,
          key: { type: "Identifier", name: key },
        },
      ],
    });
    return reported;
  };

  it("reports a mirror field in a non-owner store", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/vault/store/index.ts",
      "activeNote",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("shared/app");
  });

  it("allows the owner store", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/shared/app/App.ts",
      "activeNote",
    );
    expect(reported).toHaveLength(0);
  });

  it("reports a TS property signature", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/vault/store/index.ts",
      "sortOrder",
      "TSPropertySignature",
    );
    expect(reported).toHaveLength(1);
  });

  it("ignores fields outside the mirror map", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/vault/store/index.ts",
      "expandedFolders",
    );
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-ui-sdk-imports-in-apps", () => {
  const rule = plugin.rules["no-ui-sdk-imports-in-apps"];
  const RENDERER = "/home/user/Basalt/apps/desktop/src/renderer/features/x.ts";

  const literal = (value) => ({ type: "Literal", value });
  const template = (cooked) => ({
    type: "TemplateLiteral",
    expressions: [],
    quasis: [{ type: "TemplateElement", value: { cooked, raw: cooked } }],
  });

  const run = (handler, node, filename = RENDERER) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners[handler]?.(node);
    return reported;
  };

  it("reports a static @ui-sdk import in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("@ui-sdk/react"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
    expect(reported[0].message).toContain("@workspace/ui");
  });

  it("reports a subpath import in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("@ui-sdk/react/button"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports an export-from in the renderer", () => {
    const reported = run("ExportNamedDeclaration", {
      source: literal("@ui-sdk/core"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/core import in apps/",
    );
  });

  it("reports a dynamic import() in the renderer", () => {
    const reported = run("ImportExpression", {
      source: literal("@ui-sdk/react"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports a template-literal dynamic import() in the renderer", () => {
    const reported = run("ImportExpression", {
      source: template("@ui-sdk/react"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports an interpolated template import() in the renderer", () => {
    const reported = run("ImportExpression", {
      source: {
        type: "TemplateLiteral",
        expressions: [{ type: "Identifier", name: "x" }],
        quasis: [
          {
            type: "TemplateElement",
            value: { cooked: "@ui-sdk/react/", raw: "@ui-sdk/react/" },
          },
          { type: "TemplateElement", value: { cooked: "", raw: "" } },
        ],
      },
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports a bare @ui-sdk import in the renderer", () => {
    const reported = run("ImportDeclaration", { source: literal("@ui-sdk") });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("Direct @ui-sdk import in apps/");
  });

  it("ignores @ui-sdkfoo, a different package", () => {
    const reported = run("ImportDeclaration", {
      source: literal("@ui-sdkfoo"),
    });
    expect(reported).toHaveLength(0);
  });

  it("ignores a local export with a null source", () => {
    const reported = run("ExportNamedDeclaration", { source: null });
    expect(reported).toHaveLength(0);
  });

  it("reports require() in the renderer", () => {
    const reported = run("CallExpression", {
      callee: { type: "Identifier", name: "require" },
      arguments: [literal("@ui-sdk/react")],
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports a TS import type in the renderer", () => {
    const reported = run("TSImportType", {
      parameter: literal("@ui-sdk/react"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports a legacy @base-ui import in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("@base-ui/react/button"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @base-ui/react import in apps/",
    );
  });

  it("reports a @radix-ui import in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("@radix-ui/react-scroll-area"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @radix-ui/react-scroll-area import in apps/",
    );
  });

  it("reports a react-day-picker import in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("react-day-picker"),
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct react-day-picker import in apps/",
    );
  });

  it("reports a react-day-picker subpath import in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("react-day-picker/day-picker"),
    });
    expect(reported).toHaveLength(1);
  });

  it("reports a direct primitive import anywhere under apps/desktop/src", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("@ui-sdk/react") },
      "/home/user/Basalt/apps/desktop/src/main/boot.ts",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in apps/",
    );
  });

  it("reports a @base-ui import in packages/ui outside the adapters", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("@base-ui/react/button") },
      "/home/user/Basalt/packages/ui/src/lib/utils.ts",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @base-ui/react import in packages/ui outside the adapters.",
    );
  });

  it("reports a @radix-ui import in packages/ui outside the adapters", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("@radix-ui/react-tabs") },
      "/home/user/Basalt/packages/ui/src/components/brand/Brand.tsx",
    );
    expect(reported).toHaveLength(1);
  });

  it("reports a react-day-picker import in packages/ui outside the adapters", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("react-day-picker") },
      "/home/user/Basalt/packages/ui/src/lib/utils.ts",
    );
    expect(reported).toHaveLength(1);
  });

  it("reports a @ui-sdk import in packages/ui outside the adapters", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("@ui-sdk/react/button") },
      "/home/user/Basalt/packages/ui/src/lib/utils.ts",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(
      "Direct @ui-sdk/react import in packages/ui outside the adapters.",
    );
    expect(reported[0].message).toContain("packages/ui/src/components/ui/");
  });

  it("reports a @ui-sdk import in a packages/ui non-ui component folder", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("@ui-sdk/core") },
      "/home/user/Basalt/packages/ui/src/components/brand/Brand.tsx",
    );
    expect(reported).toHaveLength(1);
  });

  it("exempts packages/ui adapter modules, the seam itself", () => {
    const context = {
      filename: "/home/user/Basalt/packages/ui/src/components/ui/button.tsx",
      report: () => {},
    };
    expect(rule.create(context)).toEqual({});
  });

  it("allows @ui-sdk imports inside a packages/ui adapter module", () => {
    const reported = run(
      "ImportDeclaration",
      { source: literal("@ui-sdk/react/button") },
      "/home/user/Basalt/packages/ui/src/components/ui/button.tsx",
    );
    expect(reported).toHaveLength(0);
  });

  it("ignores @workspace/ui imports in the renderer", () => {
    const reported = run("ImportDeclaration", {
      source: literal("@workspace/ui/components/ui/button"),
    });
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-native-title-tooltip", () => {
  const rule = plugin.rules["no-native-title-tooltip"];
  const RENDERER =
    "/home/user/Basalt/apps/desktop/src/renderer/features/notes/Note.tsx";

  const jsxName = (name) =>
    name.split(".").reduce(
      (object, part) =>
        object
          ? {
              type: "JSXMemberExpression",
              object,
              property: { type: "JSXIdentifier", name: part },
            }
          : { type: "JSXIdentifier", name: part },
      undefined,
    );
  const attr = (name, value) => ({
    type: "JSXAttribute",
    name: { type: "JSXIdentifier", name },
    value: value === undefined ? null : { type: "Literal", value },
  });

  const run = (element, attributes, filename = RENDERER) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXOpeningElement?.({
      type: "JSXOpeningElement",
      name: jsxName(element),
      attributes,
    });
    return reported;
  };

  it("reports a DOM button title", () => {
    const reported = run("button", [attr("title", "Close")]);
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toBe(
      "Native title= used as a tooltip on an interactive control. Use Tooltip " +
        "from @workspace/ui/components/ui/tooltip (or ToolbarIconButton for " +
        "icon-only controls) instead (CONVENTIONS §5, §7). Delete-only when " +
        "aria-label already states the action. iframe title attributes and " +
        "prop-drilling title props (DialogFrame/EmptyState/ViewHeader) are " +
        "exempt.",
    );
  });

  it("reports an Input adapter title", () => {
    expect(run("Input", [attr("title", "Name")])).toHaveLength(1);
  });

  it("reports a literal role=tab", () => {
    expect(
      run("div", [attr("role", "tab"), attr("title", "Note")]),
    ).toHaveLength(1);
  });

  it("reports an onClick div", () => {
    expect(
      run("div", [attr("onClick", undefined), attr("title", "Open")]),
    ).toHaveLength(1);
  });

  it("reports an anchor title", () => {
    expect(run("a", [attr("title", "Docs")])).toHaveLength(1);
  });

  it("reports a Switch.Root title", () => {
    expect(run("Switch.Root", [attr("title", "Enabled")])).toHaveLength(1);
  });

  it("reports an onDoubleClick div", () => {
    expect(
      run("div", [attr("onDoubleClick", undefined), attr("title", "Edit")]),
    ).toHaveLength(1);
  });

  it("exempts iframe titles", () => {
    expect(run("iframe", [attr("title", "Embedded page")])).toHaveLength(0);
  });

  it("exempts prop-drilling title props", () => {
    expect(run("DialogFrame", [attr("title", "Delete note")])).toHaveLength(0);
  });

  it("ignores a plain span title", () => {
    expect(run("span", [attr("title", "Words")])).toHaveLength(0);
  });

  it("ignores role=img readouts", () => {
    expect(
      run("span", [attr("role", "img"), attr("title", "Dirty")]),
    ).toHaveLength(0);
  });

  it("ignores test files", () => {
    expect(
      run(
        "button",
        [attr("title", "Close")],
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/Note.test.tsx",
      ),
    ).toHaveLength(0);
  });

  it("ignores files outside the renderer and packages/ui", () => {
    expect(
      run(
        "button",
        [attr("title", "Close")],
        "/home/user/Basalt/packages/editor/src/input/note.tsx",
      ),
    ).toHaveLength(0);
  });
});

describe("basalt/no-raw-button-in-apps (packages/ui scope)", () => {
  const rule = plugin.rules["no-raw-button-in-apps"];

  const run = (filename, name = "button") => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.({
      openingElement: {
        type: "JSXOpeningElement",
        name: { type: "JSXIdentifier", name },
      },
    });
    return reported;
  };

  it("reports a raw button in a packages/ui component", () => {
    const reported = run(
      "/home/user/Basalt/packages/ui/src/components/lightbox/ImageLightbox.tsx",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("packages/ui components");
  });

  it("exempts packages/ui adapter modules", () => {
    expect(
      run("/home/user/Basalt/packages/ui/src/components/ui/button.tsx"),
    ).toHaveLength(0);
  });

  it("exempts test files", () => {
    expect(
      run(
        "/home/user/Basalt/packages/ui/src/components/palette/PaletteVirtualList.test.tsx",
      ),
    ).toHaveLength(0);
  });
});

describe("basalt/no-raw-input-in-apps (packages/ui scope)", () => {
  const rule = plugin.rules["no-raw-input-in-apps"];

  it("reports a raw input in a packages/ui component", () => {
    const reported = [];
    const context = {
      filename:
        "/home/user/Basalt/packages/ui/src/components/palette/PaletteShell.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.({
      openingElement: {
        type: "JSXOpeningElement",
        name: { type: "JSXIdentifier", name: "input" },
        attributes: [],
      },
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("packages/ui components");
  });

  it("exempts packages/ui adapter modules", () => {
    const context = {
      filename: "/home/user/Basalt/packages/ui/src/components/ui/input.tsx",
      report: () => {},
    };
    expect(rule.create(context)).toEqual({});
  });
});

describe("basalt/no-bridge-token-classes", () => {
  const rule = plugin.rules["no-bridge-token-classes"];

  it("reports ad-hoc shadcn token class bg-primary in packages/ui", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Literal({ value: "bg-primary" });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("--sat-* tokens");
  });

  it("reports ad-hoc shadcn token class bg-white in packages/ui adapter", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/input.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Literal({ value: "bg-white" });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("--sat-* tokens");
  });

  it("does not report non-ui files", () => {
    const reported = [];
    const context = {
      filename: "/apps/desktop/src/renderer/some-file.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    if (Object.keys(listeners).length > 0) {
      listeners.Literal({ value: "bg-primary" });
    }
    expect(reported).toHaveLength(0);
  });

  it("does not report non-banned classes", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Literal({ value: "some-other-class" });
    expect(reported).toHaveLength(0);
  });

  it("reports a banned token inside a cn() string argument", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Literal({ value: "bg-muted" });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain('"bg-muted"');
  });

  it("reports a banned token in a className expression literal", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Literal({ value: "bg-primary" });
    expect(reported).toHaveLength(1);
  });

  it("reports a banned token with a variant prefix in a template quasi", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.TemplateElement({ value: { cooked: "hover:bg-primary/50 " } });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain('"bg-primary"');
    expect(reported[0].message).toContain("template");
  });

  it("reports a banned token in a later cva quasi", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.TemplateElement({ value: { cooked: " bg-secondary " } });
    expect(reported).toHaveLength(1);
  });

  it("does not report a token that merely contains a banned class as a prefix", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.Literal({ value: "bg-primary-foreground" });
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-aria-pressed-on-button", () => {
  const rule = plugin.rules["no-aria-pressed-on-button"];

  const element = (name, attributes = []) => ({
    openingElement: {
      name,
      attributes,
      children: [],
    },
  });
  const pressed = [
    {
      type: "JSXAttribute",
      name: "aria-pressed",
      value: { type: "Literal", value: "true" },
    },
  ];

  it("reports the Button component with aria-pressed in app code", () => {
    const reported = [];
    const context = {
      filename: "/apps/desktop/src/renderer/some-file.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.(
      element({ type: "JSXIdentifier", name: "Button" }, pressed),
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("Toggle adapter");
  });

  it("reports a namespaced Button by its root name", () => {
    const reported = [];
    const context = {
      filename: "/apps/desktop/src/renderer/some-file.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.(
      element(
        {
          type: "JSXMemberExpression",
          object: { type: "JSXIdentifier", name: "Button" },
          property: { type: "JSXIdentifier", name: "Root" },
        },
        pressed,
      ),
    );
    expect(reported).toHaveLength(1);
  });

  it("does not report a lowercase native button (the rule targets Button)", () => {
    const reported = [];
    const context = {
      filename: "/apps/desktop/src/renderer/some-file.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.(
      element({ type: "JSXIdentifier", name: "button" }, pressed),
    );
    expect(reported).toHaveLength(0);
  });

  it("does not report the ToolbarIconButton component", () => {
    const reported = [];
    const context = {
      filename: "/apps/desktop/src/renderer/some-file.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.(
      element({ type: "JSXIdentifier", name: "ToolbarIconButton" }, pressed),
    );
    expect(reported).toHaveLength(0);
  });

  it("exempts the ToolbarIconButton definition that forwards pressed to Button", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/toolbar-icon-button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.(
      element({ type: "JSXIdentifier", name: "Button" }, pressed),
    );
    expect(reported).toHaveLength(0);
  });

  it("exempts Button without aria-pressed", () => {
    const reported = [];
    const context = {
      filename: "/packages/ui/src/components/ui/button.tsx",
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.JSXElement?.(element({ type: "JSXIdentifier", name: "Button" }));
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-react-in-workspace-core", () => {
  const rule = plugin.rules["no-react-in-workspace-core"];
  const CORE =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/Workspace.ts";
  const DND =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/dnd/DragController.ts";
  const PERSISTENCE =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/persistence/hydrate.ts";

  const literal = (value) => ({ type: "Literal", value });
  const specifier = (name, importKind = "value") => ({
    type: "ImportSpecifier",
    imported: { type: "Identifier", name },
    local: { type: "Identifier", name },
    importKind,
  });
  const importNode = (source, specifiers = [], importKind = "value") => ({
    type: "ImportDeclaration",
    source: literal(source),
    specifiers,
    importKind,
  });
  const exportSpecifier = (name, exportKind = "value") => ({
    type: "ExportSpecifier",
    exported: { type: "Identifier", name },
    local: { type: "Identifier", name },
    exportKind,
  });
  const exportNamed = (source, specifiers = [], exportKind = "value") => ({
    type: "ExportNamedDeclaration",
    source: literal(source),
    specifiers,
    exportKind,
  });
  const exportAll = (source, exportKind = "value") => ({
    type: "ExportAllDeclaration",
    source: literal(source),
    exportKind,
  });

  const run = (handler, node, filename = CORE) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners[handler]?.(node);
    return reported;
  };

  it("reports a react value import in core", () => {
    const reported = run(
      "ImportDeclaration",
      importNode("react", [specifier("useState")]),
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain('"react"');
    expect(reported[0].message).toContain("React-free");
  });

  it("reports a default React import in dnd", () => {
    const reported = run(
      "ImportDeclaration",
      importNode("react", [
        {
          type: "ImportDefaultSpecifier",
          local: { type: "Identifier", name: "React" },
        },
      ]),
      DND,
    );
    expect(reported).toHaveLength(1);
  });

  it("reports a zustand import in persistence", () => {
    const reported = run(
      "ImportDeclaration",
      importNode("zustand", [specifier("create")]),
      PERSISTENCE,
    );
    expect(reported).toHaveLength(1);
  });

  it("reports every banned runtime package family", () => {
    const sources = [
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "zustand",
      "zustand/middleware",
      "@dnd-kit/core",
      "@dnd-kit/sortable",
      "@codemirror/view",
      "@codemirror/state",
      "@workspace/editor",
      "@workspace/editor/pure",
      "@workspace/ui",
      "@workspace/ui/components/ui/button",
      "@workspace/ui/lib/utils",
    ];
    const counts = sources.map((source) => [
      source,
      run("ImportDeclaration", importNode(source, [specifier("x")])).length,
    ]);
    expect(counts).toEqual(sources.map((source) => [source, 1]));
  });

  it("allows the pure @workspace/ui helper subpaths", () => {
    const sources = [
      "@workspace/ui/components/icons",
      "@workspace/ui/components/icons/glyphs",
      "@workspace/ui/components/brand",
      "@workspace/ui/components/brand/mark",
      "@workspace/ui/components/sash",
      "@workspace/ui/components/sash/border",
    ];
    const counts = sources.map((source) => [
      source,
      run("ImportDeclaration", importNode(source, [specifier("x")])).length,
    ]);
    expect(counts).toEqual(sources.map((source) => [source, 0]));
  });

  it("reports a subpath whose prefix merely starts with an allowed name", () => {
    const reported = run(
      "ImportDeclaration",
      importNode("@workspace/ui/components/icons-extra", [specifier("x")]),
    );
    expect(reported).toHaveLength(1);
  });

  it("ignores @workspace/utils and relative imports", () => {
    for (const source of ["@workspace/utils", "../persistence/schema"]) {
      expect(
        run("ImportDeclaration", importNode(source, [specifier("x")])),
      ).toHaveLength(0);
    }
  });

  it("allows import type declarations", () => {
    expect(
      run("ImportDeclaration", importNode("react", [], "type")),
    ).toHaveLength(0);
    expect(
      run(
        "ImportDeclaration",
        importNode("react", [specifier("FC", "type")], "type"),
      ),
    ).toHaveLength(0);
  });

  it("allows a specifier list where every binding is type-only", () => {
    const reported = run(
      "ImportDeclaration",
      importNode("react", [specifier("FC", "type"), specifier("Ref", "type")]),
    );
    expect(reported).toHaveLength(0);
  });

  it("reports a mixed type/value specifier list", () => {
    const reported = run(
      "ImportDeclaration",
      importNode("react", [specifier("FC", "type"), specifier("useState")]),
    );
    expect(reported).toHaveLength(1);
  });

  it("reports a value re-export of a banned module", () => {
    const reported = run(
      "ExportNamedDeclaration",
      exportNamed("zustand", [exportSpecifier("create")]),
    );
    expect(reported).toHaveLength(1);
  });

  it("allows export type and type-only export specifiers", () => {
    expect(
      run("ExportNamedDeclaration", exportNamed("zustand", [], "type")),
    ).toHaveLength(0);
    expect(
      run(
        "ExportNamedDeclaration",
        exportNamed("zustand", [exportSpecifier("Store", "type")]),
      ),
    ).toHaveLength(0);
  });

  it("reports export * while allowing export type *", () => {
    expect(run("ExportAllDeclaration", exportAll("react"))).toHaveLength(1);
    expect(
      run("ExportAllDeclaration", exportAll("react", "type")),
    ).toHaveLength(0);
  });

  it("ignores test/spec files", () => {
    for (const filename of [
      "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/WorkspaceShell.test.tsx",
      "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/dnd/hitTest.spec.ts",
    ]) {
      expect(
        run(
          "ImportDeclaration",
          importNode("react", [specifier("useState")]),
          filename,
        ),
      ).toHaveLength(0);
    }
  });

  it("ignores workspace files outside core/dnd/persistence", () => {
    for (const filename of [
      "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/portal/LeafPortalHost.tsx",
      "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/index.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/features/notes/Note.ts",
    ]) {
      expect(
        run(
          "ImportDeclaration",
          importNode("react", [specifier("useState")]),
          filename,
        ),
      ).toHaveLength(0);
    }
  });
});

describe("basalt/no-wildcard-dom-walk-in-workspace", () => {
  const rule = plugin.rules["no-wildcard-dom-walk-in-workspace"];
  const FILE =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/scrollPreservation.ts";

  const literal = (value) => ({ type: "Literal", value });
  const template = (cooked, expressions = []) => ({
    type: "TemplateLiteral",
    expressions,
    quasis: [
      { type: "TemplateElement", value: { cooked, raw: cooked } },
      ...expressions.map(() => ({
        type: "TemplateElement",
        value: { cooked: "", raw: "" },
      })),
    ],
  });

  const run = (method, argument, filename = FILE) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners.CallExpression?.({
      type: "CallExpression",
      callee: {
        type: "MemberExpression",
        object: { type: "Identifier", name: "root" },
        property: { type: "Identifier", name: method },
      },
      arguments: [argument],
    });
    return reported;
  };

  it("reports querySelectorAll('*')", () => {
    const reported = run("querySelectorAll", literal("*"));
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("querySelectorAll");
  });

  it("reports getElementsByTagName('*')", () => {
    const reported = run("getElementsByTagName", literal("*"));
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("getElementsByTagName");
  });

  it("reports the template-literal spelling", () => {
    expect(run("querySelectorAll", template("*"))).toHaveLength(1);
  });

  it("ignores specific selectors", () => {
    expect(run("querySelectorAll", literal("[id]"))).toHaveLength(0);
    expect(run("getElementsByTagName", literal("div"))).toHaveLength(0);
  });

  it("ignores an interpolated template literal", () => {
    expect(
      run(
        "querySelectorAll",
        template("*", [{ type: "Identifier", name: "x" }]),
      ),
    ).toHaveLength(0);
  });

  it("ignores querySelector('*')", () => {
    expect(run("querySelector", literal("*"))).toHaveLength(0);
  });

  it("ignores test files", () => {
    expect(
      run(
        "querySelectorAll",
        literal("*"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/WorkspaceShell.test.tsx",
      ),
    ).toHaveLength(0);
  });

  it("ignores files outside features/workspace", () => {
    expect(
      run(
        "querySelectorAll",
        literal("*"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/Note.ts",
      ),
    ).toHaveLength(0);
  });
});

describe("basalt/no-workspace-tree-mutation-outside-core", () => {
  const rule = plugin.rules["no-workspace-tree-mutation-outside-core"];
  const DND =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/dnd/DragController.ts";
  const CORE =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/Workspace.ts";

  const importOf = (names) => ({
    type: "ImportDeclaration",
    source: { type: "Literal", value: "../core" },
    specifiers: names.map((name) => ({
      type: "ImportSpecifier",
      imported: { type: "Identifier", name },
      local: { type: "Identifier", name },
      importKind: "value",
    })),
  });
  const newExpression = (name) => ({
    type: "NewExpression",
    callee: { type: "Identifier", name },
  });
  const call = (property) => ({
    type: "CallExpression",
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: "target" },
      property: { type: "Identifier", name: property },
      computed: false,
    },
    arguments: [],
  });

  const run = (handler, node, filename = DND, imports = []) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    if (imports.length > 0 && listeners.ImportDeclaration) {
      listeners.ImportDeclaration(importOf(imports));
    }
    listeners[handler]?.(node);
    return reported;
  };

  it("reports constructing a tree node outside core", () => {
    for (const name of ["WorkspaceSplit", "WorkspaceTabs", "WorkspaceLeaf"]) {
      const reported = run("NewExpression", newExpression(name));
      expect(reported).toHaveLength(1);
      expect(reported[0].message).toContain(name);
    }
  });

  it("allows constructing a tree node inside core", () => {
    expect(
      run("NewExpression", newExpression("WorkspaceSplit"), CORE),
    ).toHaveLength(0);
  });

  it("reports insertChild when the file imports WorkspaceSplit", () => {
    const reported = run("CallExpression", call("insertChild"), DND, [
      "WorkspaceSplit",
    ]);
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("insertChild");
  });

  it("reports removeChild and replaceChild when a tree class is imported", () => {
    expect(
      run("CallExpression", call("removeChild"), DND, ["WorkspaceParent"]),
    ).toHaveLength(1);
    expect(
      run("CallExpression", call("replaceChild"), DND, ["WorkspaceItem"]),
    ).toHaveLength(1);
  });

  it("counts type-only tree imports", () => {
    const reported = [];
    const listeners = rule.create({
      filename: DND,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners.ImportDeclaration({
      type: "ImportDeclaration",
      source: { type: "Literal", value: "../core/WorkspaceLeaf" },
      specifiers: [
        {
          type: "ImportSpecifier",
          imported: { type: "Identifier", name: "WorkspaceLeaf" },
          local: { type: "Identifier", name: "WorkspaceLeaf" },
          importKind: "type",
        },
      ],
    });
    listeners.CallExpression(call("insertChild"));
    expect(reported).toHaveLength(1);
  });

  it("ignores unrelated DOM removeChild without workspace tree imports", () => {
    expect(
      run(
        "CallExpression",
        call("removeChild"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/graph/lib/themeColors.ts",
        [],
      ),
    ).toHaveLength(0);
  });

  it("ignores a DOM removeChild when only unrelated names are imported", () => {
    expect(
      run("CallExpression", call("removeChild"), DND, ["DisposableStore"]),
    ).toHaveLength(0);
  });

  it("flags tree mutations when Workspace is imported", () => {
    expect(
      run("CallExpression", call("removeChild"), DND, ["Workspace"]),
    ).toHaveLength(1);
  });

  it("ignores non-mutator member calls", () => {
    expect(
      run("CallExpression", call("insertBefore"), DND, ["WorkspaceSplit"]),
    ).toHaveLength(0);
  });

  it("ignores test files", () => {
    expect(
      run(
        "CallExpression",
        call("insertChild"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/dnd/DragController.test.tsx",
        ["WorkspaceSplit"],
      ),
    ).toHaveLength(0);
  });

  it("ignores files outside the renderer", () => {
    expect(
      run(
        "NewExpression",
        newExpression("WorkspaceSplit"),
        "/home/user/Basalt/packages/editor/src/input/note.ts",
      ),
    ).toHaveLength(0);
  });
});

describe("basalt/no-json-stringify-in-portal-render", () => {
  const rule = plugin.rules["no-json-stringify-in-portal-render"];
  const FILE =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/portal/LeafPortalHost.tsx";

  const memberCall = (object, property, computed = false) => ({
    type: "CallExpression",
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: object },
      property: computed
        ? { type: "Literal", value: property }
        : { type: "Identifier", name: property },
      computed,
    },
    arguments: [{ type: "Identifier", name: "state" }],
  });

  const run = (node, filename = FILE) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners.CallExpression?.(node);
    return reported;
  };

  it("reports JSON.stringify in the portal render path", () => {
    const reported = run(memberCall("JSON", "stringify"));
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("JSON.stringify");
  });

  it('reports the computed JSON["stringify"] spelling', () => {
    expect(run(memberCall("JSON", "stringify", true))).toHaveLength(1);
  });

  it("ignores JSON.parse", () => {
    expect(run(memberCall("JSON", "parse"))).toHaveLength(0);
  });

  it("ignores another object's stringify method", () => {
    expect(run(memberCall("serializer", "stringify"))).toHaveLength(0);
  });

  it("ignores files outside portal", () => {
    expect(
      run(
        memberCall("JSON", "stringify"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/Workspace.ts",
      ),
    ).toHaveLength(0);
  });

  it("ignores test files", () => {
    expect(
      run(
        memberCall("JSON", "stringify"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/portal/LeafPortalHost.test.tsx",
      ),
    ).toHaveLength(0);
  });
});

describe("basalt/no-duplicate-view-metadata", () => {
  const rule = plugin.rules["no-duplicate-view-metadata"];
  const CORE =
    "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/tabMenus.ts";
  const APP_VIEWS =
    "/home/user/Basalt/apps/desktop/src/renderer/app-shell/appViews.ts";

  const run = (id, filename = CORE) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners.VariableDeclarator?.({
      type: "VariableDeclarator",
      id,
      init: null,
    });
    return reported;
  };
  const identifier = (name) => ({ type: "Identifier", name });

  it("reports VIEW_TYPE_GLYPHS in the workspace shell", () => {
    const reported = run(identifier("VIEW_TYPE_GLYPHS"));
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("VIEW_TYPE_GLYPHS");
  });

  it("reports NON_NAVIGATION_VIEW_TYPES in appViews.ts", () => {
    expect(
      run(identifier("NON_NAVIGATION_VIEW_TYPES"), APP_VIEWS),
    ).toHaveLength(1);
  });

  it("reports DEFAULT_NON_NAVIGATION_TYPES", () => {
    expect(run(identifier("DEFAULT_NON_NAVIGATION_TYPES"))).toHaveLength(1);
  });

  it("ignores similar singular names", () => {
    for (const name of [
      "VIEW_TYPE_GLYPH",
      "NAVIGATION_VIEW_TYPES",
      "DEFAULT_NAVIGATION_TYPES",
    ]) {
      expect(run(identifier(name))).toHaveLength(0);
    }
  });

  it("ignores destructured declarations", () => {
    expect(
      run({
        type: "ObjectPattern",
        properties: [
          {
            type: "Property",
            key: identifier("VIEW_TYPE_GLYPHS"),
            value: identifier("VIEW_TYPE_GLYPHS"),
          },
        ],
      }),
    ).toHaveLength(0);
  });

  it("ignores files outside the workspace shell and appViews.ts", () => {
    for (const filename of [
      "/home/user/Basalt/apps/desktop/src/renderer/shared/app/ViewRegistry.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/features/notes/Note.ts",
    ]) {
      expect(
        run(identifier("NON_NAVIGATION_VIEW_TYPES"), filename),
      ).toHaveLength(0);
    }
  });

  it("ignores test files", () => {
    expect(
      run(
        identifier("VIEW_TYPE_GLYPHS"),
        "/home/user/Basalt/apps/desktop/src/renderer/features/workspace/core/tabMenus.test.ts",
      ),
    ).toHaveLength(0);
  });
});

describe("basalt/no-react-in-imperative-prompt", () => {
  const rule = plugin.rules["no-react-in-imperative-prompt"];
  const PROMPT =
    "/home/user/Basalt/packages/ui/src/components/prompt/PromptHeader.ts";
  const FILE_PICKER =
    "/home/user/Basalt/packages/ui/src/components/file-picker/pickerRowDom.ts";
  const COMMAND =
    "/home/user/Basalt/packages/ui/src/components/command-palette/commandRowDom.ts";
  const ICON_DOM =
    "/home/user/Basalt/packages/ui/src/components/icons/dom.ts";
  const literal = (value) => ({ type: "Literal", value });

  const run = (handler, node, filename = PROMPT) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners[handler]?.(node);
    return reported;
  };

  it("reports value and type-only React imports in the prompt stack", () => {
    for (const [filename, source] of [
      [PROMPT, "react"],
      [FILE_PICKER, "react-dom"],
      [COMMAND, "react/jsx-runtime"],
      [ICON_DOM, "react"],
    ]) {
      for (const importKind of ["value", "type"]) {
        const reported = run(
          "ImportDeclaration",
          { source: literal(source), importKind, specifiers: [] },
          filename,
        );
        expect(reported, `${filename} ${source} ${importKind}`).toHaveLength(1);
        expect(reported[0].message).toContain("imperative prompt stack");
      }
    }
  });

  it("reports dynamic, type-import and require forms", () => {
    expect(
      run("ImportExpression", { source: literal("react") }),
    ).toHaveLength(1);
    expect(
      run("TSImportType", { parameter: literal("react") }),
    ).toHaveLength(1);
    expect(
      run("CallExpression", {
        callee: { type: "Identifier", name: "require" },
        arguments: [literal("react")],
      }),
    ).toHaveLength(1);
  });

  it("reports JSX in prompt stack modules", () => {
    expect(run("JSXElement", { type: "JSXElement" })).toHaveLength(1);
    expect(run("JSXFragment", { type: "JSXFragment" })).toHaveLength(1);
  });

  it("allows the named thin React hosts", () => {
    for (const filename of [
      "/home/user/Basalt/packages/ui/src/components/prompt/PromptHeaderHost.tsx",
      "/home/user/Basalt/packages/ui/src/components/file-picker/FilePicker.tsx",
    ]) {
      expect(
        run(
          "ImportDeclaration",
          { source: literal("react"), importKind: "value", specifiers: [] },
          filename,
        ),
      ).toHaveLength(0);
      expect(run("JSXElement", { type: "JSXElement" }, filename)).toHaveLength(0);
    }
  });

  it("ignores tests and non-prompt UI modules", () => {
    for (const filename of [
      "/home/user/Basalt/packages/ui/src/components/prompt/PromptList.test.ts",
      "/home/user/Basalt/packages/ui/src/components/icons/Icon.tsx",
      "/home/user/Basalt/packages/ui/src/components/ui/toggle.tsx",
      "/home/user/Basalt/apps/desktop/src/renderer/features/search/components/LeafIcon.tsx",
    ]) {
      expect(
        run(
          "ImportDeclaration",
          { source: literal("react"), importKind: "value", specifiers: [] },
          filename,
        ),
      ).toHaveLength(0);
    }
  });

  it("reports the React Icon adapter import in imperative prompt modules", () => {
    for (const [source, imported] of [
      ["../icons", "Icon"],
      ["../icons/Icon", "Icon"],
      ["../icons/ObsidianIcons", "FilesViewIcon"],
    ]) {
      const reported = run(
        "ImportDeclaration",
        {
          source: literal(source),
          specifiers: [
            {
              type: "ImportSpecifier",
              imported: { type: "Identifier", name: imported },
              local: { type: "Identifier", name: imported },
            },
          ],
        },
      );
      expect(reported, `${source} ${imported}`).toHaveLength(1);
      expect(reported[0].message).toContain("React icon adapter");
    }
  });
});
describe("basalt/no-adhoc-icon-dom", () => {
  const rule = plugin.rules["no-adhoc-icon-dom"];
  const APP =
    "/home/user/Basalt/apps/desktop/src/renderer/features/editor/components/contextMenuDom.ts";
  const literal = (value) => ({ type: "Literal", value });

  const run = (handler, node, filename = APP) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners[handler]?.(node);
    return reported;
  };

  it("reports raw SVG DOM construction and SVG markup sinks", () => {
    const call = (method, args = []) => ({
      callee: {
        type: "MemberExpression",
        property: { type: "Identifier", name: method },
      },
      arguments: args,
    });
    expect(run("CallExpression", call("createElementNS"))).toHaveLength(1);
    expect(
      run("CallExpression", call("createElement", [literal("svg")])),
    ).toHaveLength(1);
    expect(
      run("CallExpression", call("insertAdjacentHTML", [
        literal("beforeend"),
        literal("<svg><path d=\"M0 0\"></path></svg>"),
      ])),
    ).toHaveLength(1);
    expect(run("Literal", literal("<svg viewBox=\"0 0 24 24\"></svg>"))).toHaveLength(1);
    expect(
      run("TemplateLiteral", {
        type: "TemplateLiteral",
        quasis: [{ value: { cooked: "<svg><path d=\"M0 0\"></path></svg>", raw: "" } }],
      }),
    ).toHaveLength(1);
    expect(
      run("JSXOpeningElement", {
        name: { type: "JSXIdentifier", name: "svg" },
      }),
    ).toHaveLength(1);
  });

  it("reports removed icon helpers and their imports", () => {
    for (const name of [
      "glyphSvg",
      "glyphMarkup",
      "OBSIDIAN_GLYPH_MARKUP",
      "obsidianIconSvg",
      "dockToggleSvg",
      "basaltMarkSvg",
      "IconDescriptor",
      "renderIconDescriptor",
      "createGlyphSvg",
    ]) {
      const importNode = {
        source: literal("../icons"),
        specifiers: [
          {
            type: "ImportSpecifier",
            imported: { type: "Identifier", name },
            local: { type: "Identifier", name },
          },
        ],
      };
      const reported = run("ImportDeclaration", importNode);
      expect(reported, name).toHaveLength(1);
      expect(reported[0].message).toContain("Ad-hoc icon SVG");
      expect(run("CallExpression", { callee: { type: "Identifier", name } })).toHaveLength(1);
    }
  });

  it("allows the canonical DOM/React adapters and ordinary DOM elements", () => {
    for (const name of ["createIconSvg", "Icon", "IconName", "resolveIcon", "resolveIconName"]) {
      expect(
        run("ImportDeclaration", {
          source: literal("../icons"),
          specifiers: [
            {
              type: "ImportSpecifier",
              imported: { type: "Identifier", name },
              local: { type: "Identifier", name },
            },
          ],
        }),
      ).toHaveLength(0);
    }
    expect(
      run("CallExpression", {
        callee: {
          type: "MemberExpression",
          property: { type: "Identifier", name: "createElement" },
        },
        arguments: [literal("div")],
      }),
    ).toHaveLength(0);
    expect(
      run("JSXOpeningElement", {
        name: { type: "JSXIdentifier", name: "div" },
      }),
    ).toHaveLength(0);
  });

  it("ignores tests, icon/brand implementation modules, examples and allowlisted structural SVG", () => {
    for (const filename of [
      "/home/user/Basalt/packages/ui/src/components/prompt/PromptList.test.ts",
      "/home/user/Basalt/packages/ui/src/components/icons/index.ts",
      "/home/user/Basalt/packages/ui/src/components/brand/BasaltMark.ts",
      "/home/user/Basalt/apps/plugins/examples/pomodoro/ui/src/components/AnalogClock.tsx",
      "/home/user/Basalt/apps/desktop/src/renderer/features/folder-view/components/FolderShape.ts",
      "/home/user/Basalt/packages/editor/src/preview/inline-marks.ts",
      "/home/user/Basalt/packages/ui/src/components/preview.ts",
      "/home/user/Basalt/packages/ui/src/components/icons/dom.ts",
    ]) {
      expect(
        run(
          "CallExpression",
          {
            callee: {
              type: "MemberExpression",
              property: { type: "Identifier", name: "createElementNS" },
            },
            arguments: [],
          },
          filename,
        ),
        filename,
      ).toHaveLength(0);
    }
  });

  it("does not flag non-SVG DOM/HTML strings", () => {
    expect(run("Literal", literal("<span>plain</span>"))).toHaveLength(0);
    expect(run("Literal", literal("svg"))).toHaveLength(0);
  });
});

describe("basalt/no-react-in-runtime-layers", () => {
  const rule = plugin.rules["no-react-in-runtime-layers"];
  const RENDERER =
    "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts";
  const literal = (value) => ({ type: "Literal", value });
  const run = (filename, listener, node) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    if (typeof listener === "string") listeners[listener]?.(node);
    else for (const [name, visitor] of Object.entries(listener)) listeners[name]?.(visitor);
    return reported;
  };

  it("reports React, React DOM, and @ui-sdk/react imports in first-party app code", () => {
    for (const source of ["react", "react-dom/client", "react/jsx-runtime", "@ui-sdk/react", "scheduler"]) {
      const reported = run(RENDERER, "ImportDeclaration", {
        source: literal(source),
      });
      expect(reported, source).toHaveLength(1);
      expect(reported[0].message).toContain("First-party React import");
    }
  });

  it("reports type-only React imports outside the allowlist", () => {
    const reported = run(RENDERER, "ImportDeclaration", {
      source: literal("react"),
      importKind: "type",
    });
    expect(reported).toHaveLength(1);
  });

  it("reports removed views and React hook subpaths", () => {
    for (const source of [
      "@workspace/views",
      "@workspace/views/react",
      "@workspace/utils/react",
      "@workspace/commands/react",
      "@workspace/keybindings/react",
    ]) {
      const reported = run(RENDERER, "ImportDeclaration", {
        source: literal(source),
      });
      expect(reported, source).toHaveLength(1);
    }
  });

  it("allows React only in the vendor islands and the host escape root", () => {
    for (const filename of [
      "/home/user/Basalt/apps/desktop/src/renderer/features/drawing/components/DrawingView.tsx",
      "/home/user/Basalt/apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx",
    ]) {
      const reported = run(filename, "ImportDeclaration", {
        source: literal("react"),
      });
      expect(reported, filename).toHaveLength(0);
    }
  });

  it("rejects React under features/canvas now that canvas is native", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/canvas/view.tsx",
      "ImportDeclaration",
      { source: literal("react") },
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("First-party React import");
  });

  it("does not exempt recreated deleted first-party React paths", () => {
    for (const filename of [
      "/home/user/Basalt/packages/commands/src/react.ts",
      "/home/user/Basalt/packages/keybindings/src/react.tsx",
      "/home/user/Basalt/packages/keybindings/src/useKeybindingScope.ts",
      "/home/user/Basalt/packages/ui/src/components/tabs/useTabOverflow.ts",
      "/home/user/Basalt/packages/utils/src/eventListener.ts",
    ]) {
      const reported = run(filename, "ImportDeclaration", {
        source: literal("react"),
      });
      expect(reported, filename).toHaveLength(1);
    }
  });

  it("reports scheduler imports outside the vendor islands", () => {
    const reported = run(RENDERER, "ImportDeclaration", {
      source: literal("scheduler"),
    });
    expect(reported).toHaveLength(1);
  });

  it("reports first-party JSX outside the vendor islands", () => {
    const reported = run(RENDERER, { JSXElement: { type: "JSXElement" } }, { type: "JSXElement" });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("First-party JSX");
  });

  it("ignores test files", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.test.tsx",
      "ImportDeclaration",
      { source: literal("react") },
    );
    expect(reported).toHaveLength(0);
  });
});

describe("basalt/no-adhoc-prompt-virtualizer", () => {
  const rule = plugin.rules["no-adhoc-prompt-virtualizer"];
  const PROMPT_LIST =
    "/home/user/Basalt/packages/ui/src/components/prompt/PromptList.ts";
  const COMMAND =
    "/home/user/Basalt/packages/ui/src/components/command-palette/commandRowDom.ts";
  const literal = (value) => ({ type: "Literal", value });

  const make = (filename) => {
    const reported = [];
    const listeners = rule.create({
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    });
    return { reported, listeners };
  };

  const importNode = (source, name = "Virtualizer", importKind = "value") => ({
    source: literal(source),
    importKind,
    specifiers: [
      {
        type: "ImportSpecifier",
        imported: { type: "Identifier", name },
        local: { type: "Identifier", name },
        importKind,
      },
    ],
  });

  it("accepts PromptList importing Virtualizer from @tanstack/virtual-core", () => {
    const { reported, listeners } = make(PROMPT_LIST);
    listeners.ImportDeclaration(importNode("@tanstack/virtual-core"));
    listeners["Program:exit"]();
    expect(reported).toHaveLength(0);
  });

  it("reports PromptList without the canonical Virtualizer import", () => {
    const { reported, listeners } = make(PROMPT_LIST);
    listeners.Program({ type: "Program" });
    listeners["Program:exit"]();
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("@tanstack/virtual-core");
  });

  it("reports type-only and missing Virtualizer imports", () => {
    const typeOnly = make(PROMPT_LIST);
    typeOnly.listeners.ImportDeclaration(
      importNode("@tanstack/virtual-core", "Virtualizer", "type"),
    );
    typeOnly.listeners["Program:exit"]();
    expect(typeOnly.reported).toHaveLength(1);

    const missing = make(PROMPT_LIST);
    missing.listeners.ImportDeclaration(
      importNode("@tanstack/virtual-core", "elementScroll"),
    );
    missing.listeners["Program:exit"]();
    expect(missing.reported).toHaveLength(1);
  });

  it("reports core imports outside PromptList and React virtualizers anywhere", () => {
    const outside = make(COMMAND);
    outside.listeners.ImportDeclaration(importNode("@tanstack/virtual-core"));
    expect(outside.reported).toHaveLength(1);

    for (const source of ["@tanstack/react-virtual", "react-window"]) {
      const canonical = make(PROMPT_LIST);
      canonical.listeners.ImportDeclaration(importNode(source, "useVirtualizer"));
      expect(canonical.reported, source).toHaveLength(1);
    }
  });

  it("reports dynamic/type/require virtualizer imports", () => {
    const { reported, listeners } = make(COMMAND);
    listeners.ImportExpression({ source: literal("@tanstack/react-virtual") });
    listeners.TSImportType({ parameter: literal("@tanstack/virtual-core") });
    listeners.CallExpression({
      callee: { type: "Identifier", name: "require" },
      arguments: [literal("@tanstack/react-virtual")],
    });
    expect(reported).toHaveLength(3);
  });

  it("reports parallel virtualizer declarations outside PromptList", () => {
    const { reported, listeners } = make(COMMAND);
    listeners.ClassDeclaration({
      id: { type: "Identifier", name: "PromptVirtualizer" },
    });
    listeners.FunctionDeclaration({
      id: { type: "Identifier", name: "calculateVirtualizer" },
    });
    listeners.VariableDeclarator({
      id: { type: "Identifier", name: "listVirtualizer" },
    });
    expect(reported).toHaveLength(3);
  });

  it("ignores tests and non-prompt modules", () => {
    for (const filename of [
      "/home/user/Basalt/packages/ui/src/components/prompt/PromptList.test.ts",
      "/home/user/Basalt/packages/ui/src/components/file-tree/FileTree.tsx",
    ]) {
      const { reported, listeners } = make(filename);
      listeners.ImportDeclaration?.(
        importNode("@tanstack/react-virtual", "useVirtualizer"),
      );
      expect(reported, filename).toHaveLength(0);
    }
  });
});

describe("basalt/no-module-mutable-singleton", () => {
  const rule = plugin.rules["no-module-mutable-singleton"];
  const SHARED = "/home/user/Basalt/apps/desktop/src/renderer/shared/session/cache.ts";
  const literal = (value) => ({ type: "Literal", value });
  const ident = (name) => ({ type: "Identifier", name });
  const run = (filename, decl) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.VariableDeclaration?.(decl);
    return reported;
  };
  const runExpression = (filename, expression) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.ExpressionStatement?.({
      type: "ExpressionStatement",
      expression,
      parent: { type: "Program" },
    });
    return reported;
  };
  const runStaticField = (filename, value, options = {}) => {
    const reported = [];
    const context = {
      filename,
      report: (diagnostic) => reported.push(diagnostic),
    };
    const listeners = rule.create(context);
    listeners.PropertyDefinition?.({
      type: "PropertyDefinition",
      static: options.isStatic ?? true,
      readonly: options.readonly ?? false,
      key: { type: "Identifier", name: "state" },
      value,
      parent: {
        type: "ClassBody",
        parent: {
          type: "ClassDeclaration",
          parent: { type: "Program" },
        },
      },
    });
    return reported;
  };
  const declaration = (kind, name, init, typeName) => ({
    type: "VariableDeclaration",
    kind,
    declarations: [
      {
        type: "VariableDeclarator",
        id: typeName
          ? {
              type: "Identifier",
              name,
              typeAnnotation: {
                type: "TSTypeAnnotation",
                typeAnnotation: {
                  type: "TSTypeReference",
                  typeName: ident(typeName),
                },
              },
            }
          : ident(name),
        init,
      },
    ],
  });
  const call = (name, args = []) => ({
    type: "CallExpression",
    callee: ident(name),
    arguments: args,
  });
  const objectCall = (name, args = []) => ({
    type: "CallExpression",
    callee: {
      type: "MemberExpression",
      object: ident("Object"),
      property: ident(name),
    },
    arguments: args,
  });
  const freeze = (inner) => objectCall("freeze", [inner]);
  const newExpr = (name, args = []) => ({
    type: "NewExpression",
    callee: ident(name),
    arguments: args,
  });
  const objectExpr = () => ({
    type: "ObjectExpression",
    properties: [
      {
        type: "Property",
        key: ident("value"),
        value: literal(1),
      },
    ],
  });
  const arrayExpr = () => ({
    type: "ArrayExpression",
    elements: [literal(1)],
  });

  it("reports top-level let/var and mutable container/emitter/store singletons", () => {
    expect(run(SHARED, declaration("let", "cache", null))).toHaveLength(1);
    expect(run(SHARED, declaration("var", "cache", null))).toHaveLength(1);
    for (const [name, init] of [
      ["map", newExpr("Map")],
      ["set", newExpr("Set")],
      ["weak", newExpr("WeakMap")],
      ["emitter", newExpr("Emitter")],
      ["gestures", newExpr("GestureService")],
    ]) {
      const reported = run(SHARED, declaration("const", name, init));
      expect(reported, name).toHaveLength(1);
      expect(reported[0].message).toContain("G2 module-mutable-singleton");
    }
    for (const factory of [
      "createSignalStore",
      "signal",
      "createPresentation",
    ]) {
      const reported = run(
        SHARED,
        declaration("const", "store", call(factory)),
      );
      expect(reported, factory).toHaveLength(1);
    }
  });

  it("reports mutable object/array initializers and state-creating factory calls", () => {
    expect(run(SHARED, declaration("const", "CONFIG", objectExpr()))).toHaveLength(1);
    expect(run(SHARED, declaration("const", "ROWS", arrayExpr()))).toHaveLength(1);
    for (const factory of [
      "buildStore",
      "installRuntime",
      "configureHost",
      "registerTargets",
      "openSession",
      "startSampler",
      "assembleNodeTypes",
      "ensureOwner",
      "bindRuntime",
      "getView",
      "computed",
      "Object.assign",
    ]) {
      const init = factory.startsWith("Object.")
        ? objectCall(factory.slice("Object.".length), [objectExpr()])
        : call(factory);
      const reported = run(SHARED, declaration("const", "state", init));
      expect(reported, factory).toHaveLength(1);
    }
    for (const factory of ["Object.fromEntries", "Object.create"]) {
      const reported = run(
        SHARED,
        declaration(
          "const",
          "table",
          objectCall(factory.slice("Object.".length), [arrayExpr()]),
        ),
      );
      expect(reported, factory).toHaveLength(1);
    }
  });

  it("accepts frozen/as-const/Readonly literal constants but rejects mutable containers even when Readonly/frozen", () => {
    expect(
      run(SHARED, declaration("const", "LIMIT", literal(10))),
    ).toHaveLength(0);
    expect(
      run(
        SHARED,
        declaration("const", "FROZEN_OBJECT", freeze(objectExpr())),
      ),
    ).toHaveLength(0);
    expect(
      run(SHARED, declaration("const", "FROZEN_ARRAY", freeze(arrayExpr()))),
    ).toHaveLength(0);
    expect(
      run(
        SHARED,
        declaration("const", "FROZEN_TABLE", freeze(objectCall("fromEntries", [arrayExpr()]))),
      ),
    ).toHaveLength(1);
    const constAssertion = {
      type: "TSAsExpression",
      expression: objectExpr(),
      typeAnnotation: { type: "TSTypeReference", typeName: ident("const") },
    };
    expect(
      run(SHARED, declaration("const", "AS_CONST", constAssertion)),
    ).toHaveLength(0);
    expect(
      run(SHARED, declaration("const", "READONLY_OBJECT", objectExpr(), "Readonly")),
    ).toHaveLength(0);
    expect(
      run(
        SHARED,
        declaration("const", "ARRAY_READONLY", arrayExpr(), "ReadonlyArray"),
      ),
    ).toHaveLength(0);
    expect(
      run(
        SHARED,
        declaration(
          "const",
          "READONLY_SET",
          newExpr("Set"),
          "ReadonlySet",
        ),
      ),
    ).toHaveLength(1);
    expect(
      run(
        SHARED,
        declaration("const", "FROZEN_SET", freeze(newExpr("Set"))),
      ),
    ).toHaveLength(1);
  });

  it("rejects Object.freeze of factory calls, Object.assign mutation, and unfrozen method-call results", () => {
    const memberCall = (objectName, method, args = []) => ({
      type: "CallExpression",
      callee: {
        type: "MemberExpression",
        object: ident(objectName),
        property: ident(method),
      },
      arguments: args,
    });
    for (const [label, init] of [
      ["freeze(createBasesTableCore())", freeze(call("createBasesTableCore"))],
      ["freeze(createAppearanceSpecs())", freeze(call("createAppearanceSpecs"))],
      ["freeze(Object.assign(...))", freeze(objectCall("assign", [ident("Klass"), objectExpr()]))],
      ["freeze(buildIconTargets())", freeze(call("buildIconTargets"))],
      ["freeze(EXISTING_MUTABLE)", freeze(ident("EXISTING_MUTABLE"))],
      [
        "freeze(obj.value)",
        freeze({
          type: "MemberExpression",
          object: ident("obj"),
          property: ident("value"),
        }),
      ],
      ["freeze(42)", freeze(literal(42))],
      ["freeze(Symbol())", freeze(call("Symbol"))],
      ["freeze(new Date())", freeze(newExpr("Date"))],
      ["themes.map(...)", memberCall("themes", "map", [ident("toOption")])],
      ["themes.filter(...)", memberCall("themes", "filter", [ident("keep")])],
      ["Object.values(...)", objectCall("values", [ident("ContextKey")])],
      ["Object.keys(...)", objectCall("keys", [ident("ContextKey")])],
    ]) {
      const reported = run(SHARED, declaration("const", "TABLE", init));
      expect(reported, label).toHaveLength(1);
      expect(reported[0].message, label).toContain("G2 module-mutable-singleton");
    }
    expect(
      run(SHARED, declaration("const", "FROZEN_LITERAL", freeze(objectExpr()))),
    ).toHaveLength(0);
    expect(
      run(SHARED, declaration("const", "FROZEN_ARRAY_LITERAL", freeze(arrayExpr()))),
    ).toHaveLength(0);
    expect(
      run(SHARED, declaration("const", "PLAIN", ident("SOME_CONSTANT"))),
    ).toHaveLength(0);
  });

  it("only allowlists null-initialized owner refs, not fresh mutable initializers", () => {
    const BASES_STATE =
      "/home/user/Basalt/apps/desktop/src/renderer/features/bases/lib/basesFeatureState.ts";
    expect(
      run(BASES_STATE, declaration("let", "activeBasesState", call("createBasesFeatureState"))),
    ).toHaveLength(1);
    expect(
      run(BASES_STATE, declaration("let", "activeBasesState", literal(null))),
    ).toHaveLength(0);
    expect(
      run(
        BASES_STATE,
        declaration("const", "activeBasesState", call("createBasesFeatureState")),
      ),
    ).toHaveLength(1);
  });

  it("reports class static mutable fields and top-level mutation/call/loop statements", () => {
    expect(runStaticField(SHARED, objectExpr())).toHaveLength(1);
    expect(runStaticField(SHARED, null)).toHaveLength(1);
    expect(runStaticField(SHARED, objectExpr(), { readonly: true })).toHaveLength(1);
    expect(runStaticField(SHARED, newExpr("Set"), { readonly: true })).toHaveLength(1);
    expect(runStaticField(SHARED, literal(1), { readonly: true })).toHaveLength(0);
    expect(runStaticField(SHARED, freeze(objectExpr()), { readonly: true })).toHaveLength(0);
    expect(
      runStaticField(SHARED, literal(1), { isStatic: false }),
    ).toHaveLength(0);

    expect(
      runExpression(SHARED, {
        type: "AssignmentExpression",
        left: {
          type: "MemberExpression",
          object: ident("state"),
          property: ident("count"),
        },
        right: literal(1),
      }),
    ).toHaveLength(1);
    expect(
      runExpression(SHARED, {
        type: "UpdateExpression",
        argument: ident("count"),
      }),
    ).toHaveLength(1);
    expect(runExpression(SHARED, call("installPluginRuntime"))).toHaveLength(1);

    const reported = [];
    const listeners = rule.create({
      filename: SHARED,
      report: (diagnostic) => reported.push(diagnostic),
    });
    listeners.ForStatement?.({ type: "ForStatement", parent: { type: "Program" } });
    expect(reported).toHaveLength(1);
  });

  it("checks every first-party package and all non-test feature source", () => {
    for (const filename of [
      "/home/user/Basalt/packages/platform/src/ipcTiming.ts",
      "/home/user/Basalt/packages/commands/src/pinned.ts",
      "/home/user/Basalt/packages/keybindings/src/context-keys.ts",
      "/home/user/Basalt/packages/icons/src/target.ts",
      "/home/user/Basalt/packages/ui/src/lib/media.ts",
      "/home/user/Basalt/packages/app-api/src/views.ts",
      "/home/user/Basalt/packages/utils/src/paths.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/features/notes/runtime.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/features/notes/lib/cache.ts",
    ]) {
      expect(
        run(filename, declaration("let", "x", null)),
        filename,
      ).toHaveLength(1);
    }
    expect(
      run(
        "/home/user/Basalt/apps/desktop/src/renderer/features/notes/lib/cache.test.ts",
        declaration("let", "x", null),
      ),
    ).toHaveLength(0);
  });

  it("exempts bootstrap files, tests, generated files, and documented owner refs", () => {
    const files = [
      "/home/user/Basalt/apps/desktop/src/renderer/main.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/earlyIpc.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/shared/session/cache.test.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/shared/actions/appRuntimeRef.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/shared/session/hostRef.ts",
      "/home/user/Basalt/packages/utils/src/signal.ts",
      "/home/user/Basalt/packages/platform/src/generated/settings-schema.generated.ts",
      "/home/user/Basalt/apps/desktop/src/renderer/shared/app/generated/contracts.ts",
    ];
    for (const filename of files) {
      expect(run(filename, declaration("let", "state", null)), filename).toHaveLength(0);
    }
  });
});
