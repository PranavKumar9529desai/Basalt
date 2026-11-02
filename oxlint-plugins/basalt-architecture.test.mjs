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
