#!/usr/bin/env node
/**
 * Verify that `packages/platform/src/hostEndpoints.ts` matches `HOST_COMMANDS`
 * in `apps/desktop/src/main/rpc/hostAdapter.ts`. Core endpoints are emitted
 * directly from Rust via `cargo test -p basalt-napi export_bindings`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const hostAdapterPath = path.join(root, "apps/desktop/src/main/rpc/hostAdapter.ts");
const hostEndpointsPath = path.join(root, "packages/platform/src/hostEndpoints.ts");

const hostAdapter = readFileSync(hostAdapterPath, "utf8");
const hostEndpoints = readFileSync(hostEndpointsPath, "utf8");

const adapterCmds = [...hostAdapter.matchAll(/^  ([a-z0-9_]+): true,/gm)].map((m) => m[1]).sort();
const contractCmds = [...hostEndpoints.matchAll(/^  ([a-z0-9_]+): \{/gm)].map((m) => m[1]).sort();

if (JSON.stringify(adapterCmds) !== JSON.stringify(contractCmds)) {
  console.error("gen-ipc: HostEndpoints in packages/platform/src/hostEndpoints.ts does not match hostAdapter.ts");
  console.error("  hostAdapter.ts:", adapterCmds);
  console.error("  hostEndpoints.ts:", contractCmds);
  process.exit(1);
}

console.log(`gen-ipc: ${contractCmds.length} host endpoints current`);
