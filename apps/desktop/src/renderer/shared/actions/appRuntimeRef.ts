import type { App } from "../app/App";
import type { Workspace } from "../../features/workspace";
import type { HostPresentation } from "../app/hostPresentation";

/** Matches `WorkspacePersistenceController.flush()` outcomes. */
export type AppRuntimeFlushOutcome = "clean" | "written" | "failed";

/**
 * The structural slice of the live app runtime that commands, actions,
 * hooks and agent tools read. The concrete runtime is built by
 * `app-shell/appRuntime.ts` at boot and registered here.
 */
export interface AppRuntimeLike {
  readonly app: App;
  readonly workspace: Workspace;
  readonly vaultPath: string | null;
  readonly hostPresentation?: HostPresentation;
  flush(options?: { forceHarvest?: boolean }): Promise<AppRuntimeFlushOutcome>;
  dispose(): void;
}

let current: AppRuntimeLike | null = null;

export function setAppRuntime(runtime: AppRuntimeLike | null): void {
  current = runtime;
}

export function getAppRuntime(): AppRuntimeLike | null {
  return current;
}

export function clearAppRuntime(runtime?: AppRuntimeLike): void {
  if (runtime === undefined || current === runtime) current = null;
}
