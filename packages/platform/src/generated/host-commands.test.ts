import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { TransportOutcome } from "../directTransport";
import * as platform from "../index";
import { createEndpointTables } from "./host-commands";
import { createDirectTransport } from "../directTransport";
import {
  binaryBodyEndpoints,
  bulkEndpoints,
  byteEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
} from "./endpoint-table";
import { ERROR_CODE_SET, ERROR_CODES } from "./error-codes";

function canonicalNames(file: URL, interfaceName: string): string[] {
  const source = ts.createSourceFile(
    interfaceName,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = source.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) &&
      statement.name.text === interfaceName,
  );
  if (!declaration) throw new Error(`missing interface ${interfaceName}`);
  return declaration.members
    .filter(ts.isPropertySignature)
    .map((member) => {
      const name = member.name;
      return name && (ts.isIdentifier(name) || ts.isStringLiteral(name))
        ? name.text
        : "";
    })
    .filter(Boolean);
}

function errorCodeUnionMembers(file: URL): string[] {
  const source = ts.createSourceFile(
    "ErrorCode",
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const alias = source.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === "ErrorCode",
  );
  if (!alias || !ts.isUnionTypeNode(alias.type)) {
    throw new Error("missing ErrorCode union type");
  }
  return alias.type.types.map((member) => {
    if (!ts.isLiteralTypeNode(member) || !ts.isStringLiteral(member.literal)) {
      throw new Error("ErrorCode union must contain string literals");
    }
    return member.literal.text;
  });
}

const coreFile = new URL("./core-contract.ts", import.meta.url);
const hostFile = new URL("../hostEndpoints.ts", import.meta.url);
const errorCodeFile = new URL("./types/ErrorCode.ts", import.meta.url);
const expectedQueries = canonicalNames(coreFile, "CoreEndpoints");
const expectedBulk = canonicalNames(coreFile, "BulkEndpoints");
const expectedBytes = canonicalNames(coreFile, "ByteEndpoints");
const expectedBinaryBody = canonicalNames(coreFile, "BinaryBodyEndpoints");
const expectedHostCommands = canonicalNames(hostFile, "HostEndpoints");
const expectedErrorCodes = errorCodeUnionMembers(errorCodeFile);

type Tables = ReturnType<typeof createEndpointTables>;
type Assert<T extends true> = T;
type _BulkNameIsNotAQueryName = Assert<
  "get_vault_tree" extends keyof Tables["queries"] ? false : true
>;

const { queries, bulk, bytes, binaryBody, hostCommands } = createEndpointTables(
  createDirectTransport(),
);

describe("generated host-command surface", () => {
  it("does not expose a string-keyed invoke", () => {
    expect(Object.prototype.hasOwnProperty.call(platform, "invoke")).toBe(
      false,
    );
  });

  it("exposes exactly one method per canonical endpoint", () => {
    expect(Object.keys(queries).sort()).toEqual([...expectedQueries].sort());
    expect(Object.keys(hostCommands).sort()).toEqual(
      [...expectedHostCommands].sort(),
    );
    expect(Object.keys(bulk).sort()).toEqual([...expectedBulk].sort());
    expect(Object.keys(bytes).sort()).toEqual([...expectedBytes].sort());
    expect(Object.keys(binaryBody).sort()).toEqual(
      [...expectedBinaryBody].sort(),
    );
  });

  it("keeps bulk, byte, binary-body, query, and host-command namespaces disjoint", () => {
    const all = [
      ...Object.keys(queries),
      ...Object.keys(hostCommands),
      ...Object.keys(bulk),
      ...Object.keys(bytes),
      ...Object.keys(binaryBody),
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it("publishes the runtime endpoint tables and error codes from the same contract", () => {
    expect([...queryEndpoints].sort()).toEqual([...expectedQueries].sort());
    expect([...hostCommandEndpoints].sort()).toEqual(
      [...expectedHostCommands].sort(),
    );
    expect([...bulkEndpoints].sort()).toEqual([...expectedBulk].sort());
    expect([...byteEndpoints].sort()).toEqual([...expectedBytes].sort());
    expect([...binaryBodyEndpoints].sort()).toEqual(
      [...expectedBinaryBody].sort(),
    );
    expect([...ERROR_CODES].sort()).toEqual([...expectedErrorCodes].sort());
    expect(ERROR_CODE_SET.size).toBe(ERROR_CODES.length);
  });

  it("types each method with its endpoint's result", () => {
    expectTypeOf(queries.boot).returns.toMatchTypeOf<
      Promise<TransportOutcome<unknown>>
    >();
    expectTypeOf(hostCommands.host_open_url)
      .parameter(0)
      .toMatchTypeOf<{ url: string } | undefined>();
    expectTypeOf(bulk.get_vault_tree).returns.toMatchTypeOf<
      Promise<TransportOutcome<Uint8Array>>
    >();
    expectTypeOf(bytes.save_attachment_bytes).returns.toMatchTypeOf<
      Promise<TransportOutcome<unknown>>
    >();
    expectTypeOf(binaryBody.open_note_bundle)
      .parameter(0)
      .toMatchTypeOf<{ path: string }>();
    expectTypeOf(binaryBody.open_note_bundle).returns.toMatchTypeOf<
      Promise<
        TransportOutcome<{
          metadata: {
            rev: string;
            viewState: string | null;
            fingerprint: string;
          };
          body: Uint8Array;
        }>
      >
    >();
    expectTypeOf(bytes.save_note_with_rev).returns.toMatchTypeOf<
      Promise<TransportOutcome<unknown>>
    >();
  });

  it("binds document reads and note bundle as generated binary-body endpoints", () => {
    expect([...binaryBodyEndpoints]).toEqual([
      "open_canvas_with_rev",
      "open_note_bundle",
      "read_calendar_with_rev",
      "read_drawing_with_rev",
      "read_kanban_with_rev",
    ]);
    expect(Object.keys(binaryBody).sort()).toEqual([...binaryBodyEndpoints].sort());
    expect(Object.keys(queries)).not.toContain("open_note_bundle");
    expect(Object.keys(queries)).not.toContain("open_canvas_with_rev");
    expect(Object.keys(queries)).toContain("open_note");
    expect(Object.keys(queries)).toContain("open_note_with_rev");
  });
});
