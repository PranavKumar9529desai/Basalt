#!/usr/bin/env node
/**
 * Dataflow invariants (architecture/dataflow.json).
 *
 * Oxlint can check one call site at a time; these checks need the manifest:
 * one owner per derived read, no application-data React context, one host
 * event ingress, and no mirror fields in stores.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(
  readFileSync(path.join(root, "architecture/dataflow.json"), "utf8"),
);
const renderer = path.join(root, "apps/desktop/src/renderer");

const errors = [];
const rel = (file) => path.relative(root, file).split(path.sep).join("/");

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry === "target")
      continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(entry)) out.push(full);
  }
  return out;
}

const DERIVED_ENDPOINTS = new Set(Object.keys(manifest.readEndpoints));
const files = [
  ...walk(renderer),
  ...walk(path.join(root, "packages/views/src")),
];

for (const file of files) {
  const fileRel = rel(file);
  if (/\.(test|spec)\./.test(fileRel)) continue;
  const source = readFileSync(file, "utf8");

  for (const match of source.matchAll(
    /(?:invoke|coreBulk)\s*(?:<[^>]*>)?\(\s*["'](get_[a-z_]+)["']/g,
  )) {
    const endpoint = match[1];
    if (!DERIVED_ENDPOINTS.has(endpoint)) continue;
    const declared = manifest.readEndpoints[endpoint];
    if (!declared) {
      errors.push(
        `${fileRel}: ${endpoint} is not registered in architecture/dataflow.json readEndpoints`,
      );
      continue;
    }
    const owners = Array.isArray(declared) ? declared : [declared];
    if (!owners.includes(fileRel)) {
      errors.push(
        `${fileRel}: ${endpoint} is owned by ${owners.join(", ")}; views consume that store`,
      );
    }
  }

  if (
    /createContext\s*\(/.test(source) &&
    !manifest.contextsAllowlist.includes(fileRel)
  ) {
    errors.push(
      `${fileRel}: createContext outside the local-context allowlist; application data uses owner stores`,
    );
  }

  if (/listen\s*(?:<[^>]*>)?\(\s*["']vault:[^"']+["']/.test(source)) {
    if (fileRel !== manifest.eventIngress) {
      errors.push(
        `${fileRel}: raw vault event listener; subscribe through ${manifest.eventIngress}`,
      );
    }
  }

  if (/features\/.*(?:store|activeNote)/.test(fileRel)) {
    for (const [field, owners] of Object.entries(
      manifest.forbiddenMirrorFields,
    )) {
      const baseline = manifest.mirrorFieldBaseline?.[field] ?? [];
      if (
        !owners.some((owner) => fileRel.startsWith(owner)) &&
        !baseline.includes(fileRel)
      ) {
        const declared = new RegExp(`\\b${field}\\s*:`).test(source);
        if (declared) {
          errors.push(
            `${fileRel}: store declares mirror field '${field}'; its owner is ${owners.join(", ")}`,
          );
        }
      }
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`check-dataflow: ${error}`);
  process.exit(1);
}
console.log(
  `check-dataflow: ${Object.keys(manifest.readEndpoints).length} endpoints owned, contexts/ingress/mirrors clean`,
);
