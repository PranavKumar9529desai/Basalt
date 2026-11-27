/** Every key sent to a Rust command must match its generated Args type. */
import ts from "typescript";
import { Glob } from "bun";
import path from "node:path";

const root = process.cwd();
const genDir = path.join(root, "packages/platform/src/generated/types");

const manifest = await Bun.file(path.join(root, "crates/basalt-napi/src/ipc/manifest.rs")).text();
const endpointArgs = new Map<string, string>();
for (const m of manifest.matchAll(/(?:sync|async|bulk_sync|bulk_async|sync_unit)_ep!\("([a-z0-9_]+)",\s*([A-Z][A-Za-z0-9]*)/g)) {
  endpointArgs.set(m[1]!, m[2]!);
}
for (const m of manifest.matchAll(/traced_text_ep!\("([a-z0-9_]+)",\s*"[a-z0-9_]+",\s*([A-Z][A-Za-z0-9]*)/g)) {
  endpointArgs.set(m[1]!, m[2]!);
}

const types = new Map<string, string[]>();
for (const file of new Glob("*.ts").scanSync(genDir)) {
  const sf = ts.createSourceFile(file, await Bun.file(path.join(genDir, file)).text(), ts.ScriptTarget.Latest, true);
  for (const stmt of sf.statements) {
    if (!ts.isTypeAliasDeclaration(stmt) || !ts.isTypeLiteralNode(stmt.type)) continue;
    types.set(path.basename(file, ".ts"), stmt.type.members
      .filter(ts.isPropertySignature)
      .map(m => m.name && (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name)) ? m.name.text : "")
      .filter(Boolean));
  }
}

const files = [
  ...new Glob("apps/desktop/src/**/*.{ts,tsx}").scanSync(root),
  ...new Glob("packages/*/src/**/*.{ts,tsx}").scanSync(root),
];
const errors: string[] = [];
for (const file of files) {
  if (file.includes("/generated/")) continue;
  const text = await Bun.file(path.join(root, file)).text();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const invoke = (ts.isIdentifier(callee) && callee.text === "invoke") ||
        (ts.isPropertyAccessExpression(callee) && callee.name.text === "invoke");
      if (invoke && node.arguments.length >= 2 && ts.isStringLiteral(node.arguments[0]!)) {
        const endpoint = node.arguments[0]!.text;
        const expected = types.get(endpointArgs.get(endpoint) ?? "");
        const payload = node.arguments[1]!;
        if (expected && ts.isObjectLiteralExpression(payload)) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          for (const prop of payload.properties) {
            if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
            const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : "";
            if (key && !expected.includes(key)) {
              errors.push(`${file}:${line} ${endpoint}: \`${key}\` — expected one of ${expected.join(", ")}`);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (errors.length) {
  console.error(`check:wire-args: ${errors.length} call site(s) use keys absent from the generated Args type:\n${errors.join("\n")}`);
  process.exit(1);
}
console.log("check:wire-args: all invoke payload keys match the generated contract");
