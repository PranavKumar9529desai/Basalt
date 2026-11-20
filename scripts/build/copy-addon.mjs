// Copy the freshly built `basalt-napi` cdylib to the `.node` names the host
// loads. Node-API addons keep their native extension on disk; only the load
// path is spelled `.node`, so the copy (not a rename) is what every consumer
// resolves: `libbasalt.node` is the packaged extraResource, `basalt.node` is
// the bare-name fallback.
//
// Per-platform source: Linux `libbasalt.so`, macOS `libbasalt.dylib`,
// Windows `basalt.dll`.
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const profile = process.argv[2] === "debug" ? "debug" : "release";
const ext =
  process.platform === "win32"
    ? "dll"
    : process.platform === "darwin"
      ? "dylib"
      : "so";
const prefix = process.platform === "win32" ? "" : "lib";
const dir = path.resolve("target", profile);
const source = path.join(dir, `${prefix}basalt.${ext}`);

if (!existsSync(source)) {
  console.error(
    `copy-addon: missing ${path.relative(process.cwd(), source)} — run ` +
      `\`cargo build ${profile === "release" ? "--release " : ""}-p basalt-napi\` first.`,
  );
  process.exit(1);
}

for (const name of ["libbasalt.node", "basalt.node"]) {
  copyFileSync(source, path.join(dir, name));
}
console.log(
  `copy-addon: ${path.relative(process.cwd(), source)} -> libbasalt.node`,
);
