import type { HostDevBridge } from "./hostDevBridge";

/**
 * Production no-op implementation of `HostDevBridge` containing zero
 * `__basalt*` global-name string literals so stock release bundles pass
 * `check:agent-docs --bundle` and ship no dev/bench hooks (ADR-0149).
 */
export function createNoopHostDevBridge(): HostDevBridge {
  return {
    enabled: false,
    setGlobal: () => false,
    getGlobal: () => undefined,
    deleteGlobal: () => {},
    setAppRuntime: () => false,
    clearAppRuntime: () => {},
    setAgentRegistry: () => false,
    clearAgentRegistry: () => {},
    setLastPaste: () => false,
    getReactProbe: () => undefined,
    setReactProbe: () => false,
    getCommitCount: () => 0,
    setHookTap: () => false,
    getProbe: () => undefined,
    setProbe: () => false,
    clearProbe: () => {},
    dispose: () => {},
  } as unknown as HostDevBridge;
}
