#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const root = path.resolve(import.meta.dirname, "../..");
const defaultCacheDir = path.join(
  root,
  "node_modules/.cache/basalt/typecheck-fast",
);
const defaultProjects = [
  "apps/desktop/tsconfig.json",
  "apps/desktop/tsconfig.node.json",
];

const parseArgs = (argv) => {
  const projects = [];
  let cacheDir;
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--project" || flag === "--cache-dir") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${flag} needs a value`);
      }
      i += 1;
      if (flag === "--project") projects.push(value);
      else cacheDir = value;
    } else {
      throw new Error(`unknown option: ${flag}`);
    }
  }
  return {
    projects: projects.length > 0 ? projects : defaultProjects,
    cacheDir: cacheDir ?? defaultCacheDir,
  };
};

const resolveTsc = (project) => {
  const bin =
    "node_modules/.bin/tsc" + (process.platform === "win32" ? ".cmd" : "");
  let dir = path.dirname(path.resolve(root, project));
  while (true) {
    const candidate = path.join(dir, bin);
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(root, bin);
};

const checkOne = (project, cacheDir) => {
  mkdirSync(cacheDir, { recursive: true });
  const buildInfo = path.join(
    cacheDir,
    path.basename(project, path.extname(project)) + ".tsbuildinfo",
  );
  const result = spawnSync(
    resolveTsc(project),
    [
      "--noEmit",
      "--incremental",
      "--tsBuildInfoFile",
      buildInfo,
      "-p",
      project,
    ],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  return result.status === 0;
};

const main = () => {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`typecheck:fast: ${error.message}`);
    process.exit(2);
  }

  const started = performance.now();
  const failed = [];
  for (const project of options.projects) {
    const config = path.resolve(root, project);
    if (!checkOne(config, options.cacheDir)) failed.push(project);
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  if (failed.length > 0) {
    console.error(`typecheck:fast: failed for ${failed.join(", ")} (${seconds}s)`);
    process.exit(1);
  }
  console.log(
    `typecheck:fast: ${options.projects.length} project(s) clean (${seconds}s)`,
  );
};

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main();
}
