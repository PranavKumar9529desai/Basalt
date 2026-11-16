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

  const run = (command, source = "") => {
    const reported = [];
    const context = {
      filename: "/home/user/Basalt/apps/desktop/src/renderer/features/vault/components/TagsView.tsx",
      sourceCode: { getText: () => source },
      report: (diagnostic) => reported.push(diagnostic),
    };
    rule.create(context).CallExpression({
      callee: { type: "Identifier", name: "invoke" },
      arguments: [{ type: "Literal", value: command }],
    });
    return reported;
  };

  it("reports a direct derived read in a view that did not adopt useVaultQuery", () => {
    const reported = run("get_tag_counts", "invoke('get_tag_counts')");
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain("useVaultQuery");
  });

  it("allows a module that imports and calls useVaultQuery", () => {
    const reported = run(
      "get_tag_counts",
      [
        'import { useVaultQuery } from "@workspace/views";',
        "useVaultQuery<Tag[]>('tags', 'tags', () => invoke('get_tag_counts'))",
      ].join("\n"),
    );
    expect(reported).toHaveLength(0);
  });

  it("does not exempt a module that only mentions the hook", () => {
    const reported = run(
      "get_tag_counts",
      "// TODO: useVaultQuery here one day\ninvoke('get_tag_counts')",
    );
    expect(reported).toHaveLength(1);
  });
});
