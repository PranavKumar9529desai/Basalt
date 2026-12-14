import { describe, expect, it } from "vitest";
import {
  checkDuplicateSelectors,
  checkLeafContainment,
  checkObsidianVariables,
  checkTabChromeImport,
  checkWorkspaceCssContractFromSources,
} from "./check-workspace-css-contract.mjs";

const PASSING_WORKSPACE_CSS = [
  ".workspace-leaf {",
  "  display: flex;",
  "  contain: strict;",
  "}",
  "",
  ".mod-root .workspace-leaf.mod-active {",
  "  animation: workspace-tab-enter 200ms ease-out;",
  "}",
  "",
  "@media (prefers-reduced-motion: reduce) {",
  "  .mod-root .workspace-leaf.mod-active {",
  "    animation: none;",
  "  }",
  "}",
  "",
].join("\n");

describe("check-workspace-css-contract: leaf containment", () => {
  it("passes when .workspace-leaf declares contain: strict", () => {
    expect(checkLeafContainment(PASSING_WORKSPACE_CSS, "workspace.css")).toEqual(
      [],
    );
  });

  it("fails when .workspace-leaf declares a weaker contain", () => {
    const problems = checkLeafContainment(
      ".workspace-leaf { contain: layout paint; }\n",
      "workspace.css",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("WORKSPACE_CSS_LEAF_CONTAINMENT");
    expect(problems[0]).toContain("contain: layout paint");
  });

  it("fails when .workspace-leaf declares no contain at all", () => {
    const problems = checkLeafContainment(
      ".workspace-leaf { display: flex; }\n",
      "workspace.css",
    );
    expect(problems[0]).toContain("WORKSPACE_CSS_LEAF_CONTAINMENT");
    expect(problems[0]).toContain('does not declare "contain"');
  });

  it("fails when contain: strict exists only inside a media query", () => {
    const css = [
      ".workspace-leaf { display: flex; }",
      "@media (min-width: 10px) {",
      "  .workspace-leaf { contain: strict; }",
      "}",
      "",
    ].join("\n");
    const problems = checkLeafContainment(css, "workspace.css");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("WORKSPACE_CSS_LEAF_CONTAINMENT");
  });

  it("passes when .workspace-leaf is one selector in a top-level list", () => {
    const css = ".workspace-leaf, .workspace-pane { contain: strict; }\n";
    expect(checkLeafContainment(css, "workspace.css")).toEqual([]);
  });
});

describe("check-workspace-css-contract: duplicate selectors", () => {
  it("passes when the same selector is overridden inside @media", () => {
    expect(
      checkDuplicateSelectors(PASSING_WORKSPACE_CSS, "workspace.css"),
    ).toEqual([]);
  });

  it("fails on a duplicate identical selector at the top level", () => {
    const css = [
      ".workspace-leaf { display: flex; }",
      ".workspace-tabs { display: flex; }",
      ".workspace-leaf { color: red; }",
      "",
    ].join("\n");
    const problems = checkDuplicateSelectors(css, "workspace.css");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("WORKSPACE_CSS_DUPLICATE_SELECTOR");
    expect(problems[0]).toContain("workspace.css:3");
    expect(problems[0]).toContain("first defined at line 1");
  });

  it("fails on a duplicate inside one @media block but not across blocks", () => {
    const css = [
      "@media (min-width: 10px) {",
      "  .workspace-leaf { display: flex; }",
      "}",
      "@media (min-width: 20px) {",
      "  .workspace-leaf { display: block; }",
      "  .workspace-leaf { color: red; }",
      "}",
      "",
    ].join("\n");
    const problems = checkDuplicateSelectors(css, "workspace.css");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("workspace.css:6");
  });

  it("does not flag keyframe steps shared across different animations", () => {
    const css = [
      "@keyframes workspace-tab-enter {",
      "  from { opacity: 0; }",
      "  to { opacity: 1; }",
      "}",
      "@keyframes workspace-fade {",
      "  from { opacity: 1; }",
      "  to { opacity: 0; }",
      "}",
      "",
    ].join("\n");
    expect(checkDuplicateSelectors(css, "workspace.css")).toEqual([]);
  });

  it("ignores selectors mentioned in comments", () => {
    const css = [
      "/* .workspace-leaf { display: none; } */",
      ".workspace-leaf { display: flex; }",
      "",
    ].join("\n");
    expect(checkDuplicateSelectors(css, "workspace.css")).toEqual([]);
  });
});

describe("check-workspace-css-contract: Obsidian variables", () => {
  it("passes with --sat-* tokens that merely resemble banned names", () => {
    const css = [
      ".workspace-leaf {",
      "  width: var(--sat-tab-width);",
      "  height: var(--sat-chrome-header-height);",
      "  max-width: var(--sat-tab-max-width);",
      "  border-bottom: 1px solid var(--sat-layout-border);",
      "}",
      "",
    ].join("\n");
    expect(checkObsidianVariables(css, "workspace.css")).toEqual([]);
  });

  it("fails on each banned variable spelling with its line", () => {
    const css = [
      ".workspace-tab-header {",
      "  height: var(--header-height);",
      "  border-bottom: 1px solid var(--divider-color);",
      "  color: var(--tab-text-color-focused-active);",
      "  background: var(--background-primary);",
      "}",
      "",
    ].join("\n");
    const problems = checkObsidianVariables(css, "workspace.css");
    expect(problems).toHaveLength(4);
    expect(problems[0]).toContain("--header-height");
    expect(problems[0]).toContain("workspace.css:2");
    expect(problems[1]).toContain("--divider-color");
    expect(problems[2]).toContain("--tab-text-color-focused-active");
    expect(problems[3]).toContain("--background-primary");
  });

  it("fails on a banned variable definition, not just var() uses", () => {
    const problems = checkObsidianVariables(
      ":root { --tab-width: 180px; }\n",
      "dnd.css",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("--tab-width");
  });

  it("ignores banned names mentioned in comments", () => {
    const css = "/* never var(--tab-width) here */\n.a { color: red; }\n";
    expect(checkObsidianVariables(css, "workspace.css")).toEqual([]);
  });
});

describe("check-workspace-css-contract: tab-chrome import", () => {
  it("fails on the @workspace/ui tab-chrome.css import", () => {
    const source =
      'import "@workspace/ui/components/tabs/tab-chrome.css";\nimport "../features/workspace/styles/workspace.css";\n';
    const problems = checkTabChromeImport(source, "appRuntime.ts");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("WORKSPACE_TAB_CHROME_IMPORT");
    expect(problems[0]).toContain("appRuntime.ts:1");
  });

  it("fails on a packages/ui-relative tab-chrome.css import", () => {
    const source =
      'import "../../packages/ui/src/components/tabs/tab-chrome.css";\n';
    expect(checkTabChromeImport(source, "appRuntime.ts")).toHaveLength(1);
  });

  it("passes when only the workspace sheets are imported", () => {
    const source = [
      'import "../features/workspace/styles/workspace.css";',
      'import "../features/workspace/dnd/dnd.css";',
      "",
    ].join("\n");
    expect(checkTabChromeImport(source, "appRuntime.ts")).toEqual([]);
  });
});

describe("check-workspace-css-contract: combined sources", () => {
  it("passes a fully compliant snapshot", () => {
    const problems = checkWorkspaceCssContractFromSources({
      workspaceCss: PASSING_WORKSPACE_CSS,
      dndCss: ".workspace-drop-overlay { position: fixed; }\n",
      appRuntimeSource:
        'import "../features/workspace/styles/workspace.css";\n',
    });
    expect(problems).toEqual([]);
  });

  it("reports problems from every source together", () => {
    const problems = checkWorkspaceCssContractFromSources({
      workspaceCss: ".workspace-leaf { display: flex; }\n",
      dndCss: ".workspace-drop-overlay { width: var(--ribbon-width); }\n",
      appRuntimeSource:
        'import "@workspace/ui/components/tabs/tab-chrome.css";\n',
    });
    expect(problems).toHaveLength(3);
    expect(problems.join("\n")).toContain("WORKSPACE_CSS_LEAF_CONTAINMENT");
    expect(problems.join("\n")).toContain("--ribbon-width");
    expect(problems.join("\n")).toContain("WORKSPACE_TAB_CHROME_IMPORT");
  });
});
