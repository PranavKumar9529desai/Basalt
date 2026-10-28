import { describe, expect, it, vi } from "vitest";
import { CancellationTokenSource } from "./cancellation";

describe("CancellationTokenSource", () => {
  it("requests cancellation and aborts signal", () => {
    const cts = new CancellationTokenSource();
    const token = cts.token;

    expect(token.isCancellationRequested).toBe(false);
    expect(token.signal.aborted).toBe(false);

    cts.cancel();

    expect(token.isCancellationRequested).toBe(true);
    expect(token.signal.aborted).toBe(true);
  });

  it("fires onCancellationRequested listeners on cancel", () => {
    const cts = new CancellationTokenSource();
    const token = cts.token;
    const listener = vi.fn();

    token.onCancellationRequested(listener);
    expect(listener).not.toHaveBeenCalled();

    cts.cancel();
    expect(listener).toHaveBeenCalledTimes(1);

    // Repeated cancel is a safe no-op
    cts.cancel();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("immediately fires listeners registered on an already cancelled token", () => {
    const cts = new CancellationTokenSource();
    cts.cancel();

    const listener = vi.fn();
    cts.token.onCancellationRequested(listener);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes listeners via returned IDisposable", () => {
    const cts = new CancellationTokenSource();
    const listener = vi.fn();

    const sub = cts.token.onCancellationRequested(listener);
    sub.dispose();

    cts.cancel();
    expect(listener).not.toHaveBeenCalled();
  });

  it("disposes by cancelling", () => {
    const cts = new CancellationTokenSource();
    cts.dispose();
    expect(cts.token.isCancellationRequested).toBe(true);
  });
});
