import { describe, expect, it, vi } from "vitest";
import type { EndpointTables } from "@workspace/platform";
import { EventBus } from "./EventBus";
import { VaultClient } from "./VaultClient";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeClient(
  treeImpl: (...args: unknown[]) => Promise<unknown>,
  revisionImpl: () => Promise<unknown> = async () => ({
    ok: true,
    value: { generation: 1, revision: 2 },
  }),
) {
  const getTree = vi.fn(treeImpl);
  const getRevision = vi.fn(revisionImpl);
  const events = new EventBus();
  const endpoints = {
    queries: { get_vault_revision: getRevision },
    bulk: { get_vault_tree: getTree },
    hostCommands: {},
  } as unknown as EndpointTables;
  return { client: new VaultClient(endpoints, events), events, getTree };
}

describe("VaultClient tree and revision flights", () => {
  it("shares one in-flight tree pull per sort order", async () => {
    const pending = deferred<{ ok: true; value: Uint8Array }>();
    const { client, getTree } = makeClient(() => pending.promise);
    const first = client.getTreeBytes("name-asc");
    const second = client.getTreeBytes("name-asc");
    const other = client.getTreeBytes("mtime-desc");
    expect(getTree).toHaveBeenCalledTimes(2);
    expect(getTree).toHaveBeenCalledWith({ sortOrder: "name-asc" });
    expect(getTree).toHaveBeenCalledWith({ sortOrder: "mtime-desc" });
    const bytes = new Uint8Array([1, 2, 3]);
    pending.resolve({ ok: true, value: bytes });
    await expect(first).resolves.toBe(bytes);
    await expect(second).resolves.toBe(bytes);
    await expect(other).resolves.toBe(bytes);
    client.dispose();
  });

  it("drops in-flight tree and revision flights on vault reset", async () => {
    const treeGate = deferred<{ ok: true; value: Uint8Array }>();
    const revisionGate = deferred<{ ok: true; value: unknown }>();
    let revisionCalls = 0;
    let treeCalls = 0;
    const { client, events, getTree } = makeClient(
      () => {
        treeCalls++;
        if (treeCalls === 1) return treeGate.promise;
        return Promise.resolve({ ok: true, value: new Uint8Array([9]) });
      },
      () => {
        revisionCalls++;
        if (revisionCalls === 1) return revisionGate.promise;
        return Promise.resolve({ ok: true, value: { generation: 2, revision: 3 } });
      },
    );

    const oldTree = client.getTreeBytes("old" as never);
    const oldRevision = client.getRevision();
    events.emit("vault:reset", {
      ingressEpoch: 1,
      generation: 1,
      reason: "core-respawn",
    });
    await expect(client.getTreeBytes("old" as never)).resolves.toEqual(
      new Uint8Array([9]),
    );
    await expect(client.getRevision()).resolves.toEqual({
      generation: 2,
      revision: 3,
    });
    expect(getTree).toHaveBeenCalledTimes(2);
    treeGate.resolve({ ok: true, value: new Uint8Array([1]) });
    revisionGate.resolve({ ok: true, value: { generation: 1, revision: 2 } });
    await oldTree;
    await oldRevision;
    client.dispose();
  });

  it("clears flights when the session switches vault", async () => {
    const first = deferred<{ ok: true; value: Uint8Array }>();
    let calls = 0;
    const { client, getTree } = makeClient(() => {
      calls++;
      return calls === 1
        ? first.promise
        : Promise.resolve({ ok: true, value: new Uint8Array([2]) });
    });
    const oldTree = client.getTreeBytes();
    client.setSessionInfo({ vaultPath: "/vault-a" });
    await expect(client.getTreeBytes()).resolves.toEqual(new Uint8Array([2]));
    expect(getTree).toHaveBeenCalledTimes(2);
    first.resolve({ ok: true, value: new Uint8Array([1]) });
    await oldTree;
    client.dispose();
  });
});
