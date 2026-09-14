// Throwaway: build with a plugin that dumps the chunk dependency graph.
// Usage: bun scripts/analyze-build.mjs [out.js]
import { build, loadConfigFromFile } from "vite";
import path from "node:path";

const root = process.cwd();
const out = process.argv[2] ?? "/tmp/basalt-chunk-graph.json";
const { config } = await loadConfigFromFile(
  { command: "build", mode: "production" },
  path.join(root, "apps/tauri/vite.config.ts"),
);
config.root = path.join(root, "apps/tauri");
config.logLevel = "warn";

config.plugins.push({
  name: "chunk-graph-dump",
  generateBundle(_opts, bundle) {
    const probe = Object.values(bundle).find((c) => c.type === "chunk");
    console.log("chunk keys:", Object.keys(probe ?? {}).join(","));
    const graph = {};
    for (const [name, chunk] of Object.entries(bundle)) {
      if (chunk.type !== "chunk") {
        graph[name] = {
          asset: true,
          size: chunk.source?.length ?? chunk.originalFileName?.length ?? 0,
        };
        continue;
      }
      graph[name] = {
        size: chunk.code.length,
        imports: chunk.imports,
        dynamicImports: chunk.dynamicImports,
        isEntry: chunk.isEntry,
        isDynamicEntry: chunk.isDynamicEntry,
        facadeModuleId: chunk.facadeModuleId
          ?.replace(/.*\/node_modules\//, "node_modules/")
          ?.replace(/.*\/apps\/tauri\/src\//, "src/"),
      };
      const mods = Object.entries(chunk.modules ?? {})
        .map(([id, m]) => ({
          id: id
            .replace(/.*\/node_modules\//, "node_modules/")
            .replace(/.*\/apps\/tauri\/src\//, "src/"),
          size: m.renderedLength,
        }))
        .sort((a, b) => b.size - a.size);
      graph[name].topModules = mods.slice(0, Number(process.env.TOP) || 0);
    }
    console.log("graph written to", out);
  },
});

await build(config);
