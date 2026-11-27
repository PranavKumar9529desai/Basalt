import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
const typesDir = join(root, "packages/platform/src/generated/types");
const offenders: string[] = [];

for (const file of readdirSync(typesDir)) {
  if (!file.endsWith(".ts")) continue;
  const path = join(typesDir, file);
  readFileSync(path, "utf8")
    .split("\n")
    .forEach((line, index) => {
      if (/\bbigint\b/.test(line)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
    });
}

if (offenders.length > 0) {
  console.error(
    `check:generated-numeric: bigint on a JSON wire type — serde_json sends u64 as a JS number.\n` +
      `Add #[ts(type = "number")] (or "number | null" / "Record<string, number>") to the Rust field.\n` +
      offenders.join("\n"),
  );
  process.exit(1);
}

console.log("check:generated-numeric: no bigint in generated wire types");
