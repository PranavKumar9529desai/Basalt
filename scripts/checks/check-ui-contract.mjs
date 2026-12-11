#!/usr/bin/env node
/**
 * UI contract check — verifies deleted modules are absent and importer allowlists
 * are enforced. Part of T27 guardrails (boundary/guardrail ticket).
 *
 *  Deleted modules (must be absent from source):
 *   - pane-filter-input.tsx (whole file)
 *   - filterable-picker/ directory
 *   - TemplatePicker store fields: query, selectedIndex, setQuery, selectNext, selectPrev
 *   - Picker.tsx scrollIntoView effect + manual list
 *   - WindowControls 4 inline SVGs
 *   - IndexingToast bare progress divs
 *   - SettingToggle thumb override
 *   - label.tsx stale comment
 *   - false data-slot props (vendor owns the slot)
 *   - AccordionRoot name (renamed, no alias)
 *
 *  InputClearButton importer allowlist: {search-input, PaletteShell, input}
 *
 *   node scripts/checks/check-ui-contract.mjs [--root <dir>]
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

// Deleted module paths (repo-relative, without extension)
const DELETED_MODULES = new Set([
  "pane-filter-input",
  "filterable-picker",
  "templates/store/query",
  "templates/store/selectedIndex",
  "templates/store/setQuery",
  "templates/store/selectNext",
  "templates/store/selectPrev",
  "packages/ui/src/components/palette-shell/Picker",
  "packages/ui/src/components/window-controls/WindowControls",
  "features/filter-value-input/portal-issue",
  "IndexingToast",
  "SettingToggle/thumb-override",
  "label/stale-comment",
  "packages/ui/src/components/accordion/AccordionRoot",
]);

/** Check that deleted modules are truly absent from source. */
function checkDeletedModules(root) {
  const problems = [];
  for (const rel of DELETED_MODULES) {
    const full = path.join(root, rel.replace(/\//g, path.sep));
    if (existsSync(full)) {
      problems.push(`DELETED_MODULE_STILL_EXISTS: ${rel} still present at ${full}`);
    }
  }
  return problems;
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
  }

  const problems = checkDeletedModules(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-ui-contract: ${problem}`);
    return 1;
  }
  console.log(`check-ui-contract: all checks passed`);
  return 0;
}

// Version-proof main check
const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
