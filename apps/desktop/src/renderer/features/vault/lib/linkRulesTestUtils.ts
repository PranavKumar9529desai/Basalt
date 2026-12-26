/**
 * Real Rust link rules for tree-index tests: instantiate the committed
 * frontmatter artifact and install its canonical normalization/scoping/ordering
 * through the same seam production uses. Tests then exercise the Rust rules
 * rather than a TypeScript imitation.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SubpathWasmExports } from "@workspace/editor/types";
import { createLinkKeyRules, type LinkKeyRules } from "./treeIndex";

const RELATIVE_ARTIFACT =
  "apps/desktop/src/renderer/features/editor/components/frontmatter.wasm";

/** Vite serves modules over http in tests, so `import.meta.url` is not a file
 *  URL; walk up from the working directory instead. */
function artifactPath(): string {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth++) {
    const candidate = resolve(dir, RELATIVE_ARTIFACT);
    if (existsSync(candidate)) return candidate;
    dir = resolve(dir, "..");
  }
  throw new Error(`frontmatter.wasm not found from ${process.cwd()}`);
}

export function loadRealLinkKeyRules(): LinkKeyRules {
  const module = new WebAssembly.Module(readFileSync(artifactPath()));
  const instance = new WebAssembly.Instance(module, {});
  return createLinkKeyRules(
    instance.exports as unknown as SubpathWasmExports,
  );
}

/** Compatibility helper: returns the canonical rules for explicit injection. */
export function installRealLinkKeyRules(): LinkKeyRules {
  return loadRealLinkKeyRules();
}
