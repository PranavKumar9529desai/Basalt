import type { EndpointTables } from "@workspace/platform";
import { describe, expect, it, vi } from "vitest";

import { EventBus } from "./EventBus";
import { GraphClient } from "./GraphClient";

function makeEndpoints() {
  const open = vi.fn(
    async (): Promise<{ ok: true; value: Uint8Array }> => ({
      ok: true,
      value: new Uint8Array([1, 2]),
    }),
  );
  const step = vi.fn(
    async (): Promise<{ ok: true; value: Uint8Array }> => ({
      ok: true,
      value: new Uint8Array([3, 4]),
    }),
  );
  const close = vi.fn(async () => ({ ok: true as const, value: true }));
  const endpoints = {
    bulk: { graph_session_open: open, graph_session_step: step },
    queries: { graph_session_close: close },
  } as unknown as EndpointTables;
  return { endpoints, open, step, close };
}

describe("GraphClient", () => {
  it("binds open/step/close endpoints to the owned session", async () => {
    const { endpoints, open, step, close } = makeEndpoints();
    const client = new GraphClient(endpoints);
    const sessionId = client.createSession("tab-1");

    await expect(client.open(sessionId, { query: "foo" })).resolves.toEqual({
      ok: true,
      stale: false,
      value: new Uint8Array([1, 2]),
    });
    expect(open).toHaveBeenCalledWith({ query: "foo", sessionId });

    await expect(client.step(sessionId, { reheat: true })).resolves.toEqual({
      ok: true,
      stale: false,
      value: new Uint8Array([3, 4]),
    });
    expect(step).toHaveBeenCalledWith({ reheat: true, sessionId });

    await expect(client.close(sessionId)).resolves.toBe(true);
    expect(close).toHaveBeenCalledWith({ sessionId });
    client.dispose();
  });

  it("resets sessions on vault:reset and fences late results", async () => {
    let resolveOpen!: (value: { ok: true; value: Uint8Array }) => void;
    const { endpoints, open, close } = makeEndpoints();
    open.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOpen = resolve;
        }),
    );
    const events = new EventBus();
    const client = new GraphClient(endpoints, events);
    const sessionId = client.createSession("tab-1");
    const pending = client.open(sessionId, {});
    expect(events.listenerCount()).toBe(1);

    events.emit("vault:reset", {
      ingressEpoch: 2,
      generation: null,
      reason: "vault-switch",
    });
    expect(client.activeSessionCount).toBe(0);
    expect(close).toHaveBeenCalledWith({ sessionId });

    resolveOpen({ ok: true, value: new Uint8Array([9]) });
    await expect(pending).resolves.toEqual({ ok: false, stale: true });
    client.dispose();
    expect(events.listenerCount()).toBe(0);
  });
});
