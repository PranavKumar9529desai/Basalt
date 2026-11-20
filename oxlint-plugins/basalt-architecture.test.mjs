import { describe, expect, it } from "vitest";
import plugin from "./basalt-architecture.mjs";

describe("basalt/no-adhoc-path-parsing", () => {
  const rule = plugin.rules["no-adhoc-path-parsing"];

  it("reports .split('/').pop() in apps/desktop/src/renderer file", () => {
    const reported = [];
    const context = {
      filename: "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts",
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
      filename: "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts",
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
      filename: "/home/user/Basalt/apps/desktop/src/renderer/features/drawing/note.ts",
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
      filename: "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.ts",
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
      filename: "/home/user/Basalt/apps/desktop/src/renderer/features/notes/note.test.ts",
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

  it("allows the family owner module", () => {
    const reported = run(
      "get_tag_counts",
      "invoke('get_tag_counts')",
      "/home/user/Basalt/apps/desktop/src/renderer/features/tags/vaultTagsStore.ts",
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

  it("reports a derived read from packages/views", () => {
    const reported = run(
      "get_tag_counts",
      "",
      "/home/user/Basalt/packages/views/src/Tags.tsx",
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
      "/home/user/Basalt/apps/desktop/src/renderer/features/tabs/store/tabs.ts",
    );
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("owner stores");
  });

  it("allows an allowlisted local context", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/app-shell/ThemeProvider.tsx",
    );
    expect(reported).toHaveLength(0);
  });

  it("reports React.createContext too", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/tabs/store/tabs.ts",
      { type: "MemberExpression", property: { name: "createContext" } },
    );
    expect(reported).toHaveLength(1);
  });

  it("ignores files outside renderer and packages/views", () => {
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
    expect(reported[0].message).toContain("AppEventBridge");
  });

  it("allows the bridge", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/shared/events/AppEventBridge.ts",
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
    expect(reported[0].message).toContain("features/tabs");
  });

  it("allows the owner store", () => {
    const reported = run(
      "/home/user/Basalt/apps/desktop/src/renderer/features/tabs/store/recents.ts",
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
