import { describe, expect, it } from "vitest";
import { createHostDevBridge, DEV_GLOBAL_KEYS } from "./hostDevBridge";

describe("HostDevBridge", () => {
  it("blocks all writes and reads when disabled (production gating)", () => {
    const target: Record<string, unknown> = {
      [DEV_GLOBAL_KEYS.agent]: "preexisting",
    };
    const bridge = createHostDevBridge({ enabled: false, target });

    expect(bridge.enabled).toBe(false);
    expect(bridge.setAppRuntime({ id: 1 })).toBe(false);
    expect(bridge.setAgentRegistry({ id: 2 })).toBe(false);
    expect(bridge.setLastPaste({ text: "secret" })).toBe(false);
    expect(bridge.setReactProbe({ id: 3 })).toBe(false);
    expect(bridge.setHookTap(() => {})).toBe(false);
    expect(bridge.setProbe({ id: 4 })).toBe(false);
    expect(bridge.getGlobal(DEV_GLOBAL_KEYS.appRuntime)).toBeUndefined();
    expect(bridge.getGlobal(DEV_GLOBAL_KEYS.agent)).toBeUndefined();
    expect(bridge.getReactProbe()).toBeUndefined();
    expect(bridge.getProbe()).toBeUndefined();
    expect(bridge.getCommitCount()).toBe(0);
    expect(DEV_GLOBAL_KEYS.appRuntime in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.lastPaste in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.reactProbe in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.hookTap in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.probe in target).toBe(false);
    expect(target[DEV_GLOBAL_KEYS.agent]).toBe("preexisting");
  });

  it("owns dev/bench/agent globals when enabled and clears only matching owners", () => {
    const target: Record<string, unknown> = {
      [DEV_GLOBAL_KEYS.commitCount]: 7,
    };
    const bridge = createHostDevBridge({ enabled: true, target });
    const r1 = { id: "r1" };
    const r2 = { id: "r2" };
    const agent = { version: "v1" };
    const probe = { begin: () => {} };

    expect(bridge.getCommitCount()).toBe(7);
    expect(bridge.setAppRuntime(r1)).toBe(true);
    expect(target[DEV_GLOBAL_KEYS.appRuntime]).toBe(r1);
    bridge.clearAppRuntime(r2);
    expect(target[DEV_GLOBAL_KEYS.appRuntime]).toBe(r1);
    bridge.clearAppRuntime(r1);
    expect(DEV_GLOBAL_KEYS.appRuntime in target).toBe(false);

    bridge.setAppRuntime(r2);
    bridge.setAgentRegistry(agent);
    bridge.setLastPaste({ text: "hello" });
    bridge.setReactProbe({ ok: true });
    bridge.setHookTap(() => {});
    bridge.setProbe(probe);
    bridge.clearProbe({ other: true });
    expect(target[DEV_GLOBAL_KEYS.probe]).toBe(probe);

    bridge.dispose();
    expect(DEV_GLOBAL_KEYS.appRuntime in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.agent in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.lastPaste in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.reactProbe in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.hookTap in target).toBe(false);
    expect(DEV_GLOBAL_KEYS.probe in target).toBe(false);
    expect(bridge.setAppRuntime(r1)).toBe(false);
  });
});
