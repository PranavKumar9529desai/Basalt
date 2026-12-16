import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { TransportOutcome } from "../directTransport";
import * as platform from "../index";
import { createEndpointTables } from "./host-commands";
import { createDirectTransport } from "../directTransport";
import {
  bulkEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
} from "./endpoint-table";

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

const coreFile = new URL("./core-contract.ts", import.meta.url);
const hostFile = new URL("../hostEndpoints.ts", import.meta.url);
const expectedQueries = canonicalNames(coreFile, "CoreEndpoints");
const expectedBulk = canonicalNames(coreFile, "BulkEndpoints");
const expectedHostCommands = canonicalNames(hostFile, "HostEndpoints");

type Tables = ReturnType<typeof createEndpointTables>;
type Assert<T extends true> = T;
type _BulkNameIsNotAQueryName = Assert<
  "get_vault_tree" extends keyof Tables["queries"] ? false : true
>;

const { queries, bulk, hostCommands } = createEndpointTables(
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
  });

  it("keeps bulk, query and host-command namespaces disjoint", () => {
    const all = [
      ...Object.keys(queries),
      ...Object.keys(hostCommands),
      ...Object.keys(bulk),
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it("publishes the runtime endpoint table from the same contract", () => {
    expect([...queryEndpoints].sort()).toEqual([...expectedQueries].sort());
    expect([...hostCommandEndpoints].sort()).toEqual(
      [...expectedHostCommands].sort(),
    );
    expect([...bulkEndpoints].sort()).toEqual([...expectedBulk].sort());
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
  });
});
