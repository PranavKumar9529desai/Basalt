import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import type { AppliedSettingsReport, ObsidianImportStatus } from "../types";

export interface OnboardingSnapshot {
  status: ObsidianImportStatus | null;
  force: boolean;
  busy: boolean;
  error: string | null;
  dontAskAgain: boolean;
}

export interface OnboardingStatePort {
  get(): OnboardingSnapshot;
  update(patch: Partial<OnboardingSnapshot>): void;
}

export interface OnboardingQueriesPort {
  planObsidianImport(args: {
    force: boolean;
  }): Promise<ObsidianImportStatus>;
  applyObsidianImport(args: {
    expected_generation: number;
    force: boolean;
  }): Promise<AppliedSettingsReport>;
  dismissObsidianImport(args: {
    expected_generation: number;
  }): Promise<unknown>;
}

export function defaultOnboardingQueries(): OnboardingQueriesPort {
  return {
    planObsidianImport: (args) =>
      getViewEndpoints().queries
        .plan_obsidian_import(args)
        .then(expectSuccess),
    applyObsidianImport: (args) =>
      getViewEndpoints().queries
        .apply_obsidian_import(args)
        .then(expectSuccess),
    dismissObsidianImport: (args) =>
      getViewEndpoints().queries
        .dismiss_obsidian_import(args)
        .then(expectSuccess),
  };
}

/**
 * Pure onboarding import workflow: request/apply/dismiss with epoch fencing
 * and an injected state port. React/zustand stay in the UI adapter; runtime
 * activation binds this controller to a plain memory state port.
 */
export class OnboardingController {
  private epoch = 0;
  private disposed = false;

  constructor(
    private readonly state: OnboardingStatePort,
    private readonly queries: () => OnboardingQueriesPort = defaultOnboardingQueries,
  ) {}

  getSnapshot(): OnboardingSnapshot {
    return this.state.get();
  }

  setStatus(status: ObsidianImportStatus | null, force = false): void {
    if (this.disposed) return;
    this.state.update({ status, force, error: null });
  }

  setBusy(busy: boolean): void {
    if (this.disposed) return;
    this.state.update({ busy });
  }

  setError(error: string | null): void {
    if (this.disposed) return;
    this.state.update({ error });
  }

  setDontAskAgain(dontAskAgain: boolean): void {
    if (this.disposed) return;
    this.state.update({ dontAskAgain });
  }

  reset(): void {
    if (this.disposed) return;
    this.epoch += 1;
    this.state.update({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.epoch += 1;
    this.state.update({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });
  }

  async requestObsidianImport(
    force: boolean,
    expectedVaultPath?: string,
  ): Promise<ObsidianImportStatus | null> {
    if (this.disposed) return null;
    const epoch = this.epoch;
    try {
      const status = await this.queries().planObsidianImport({ force });
      if (epoch !== this.epoch || this.disposed) return null;
      if (
        expectedVaultPath &&
        status.state === "pending" &&
        status.vault_path !== expectedVaultPath
      ) {
        return null;
      }
      this.setStatus(status, force);
      return status;
    } catch (error) {
      if (epoch !== this.epoch || this.disposed) return null;
      this.setError(String(error));
      return null;
    }
  }

  async applyObsidianImport(
    onApplied: (report: AppliedSettingsReport) => void,
  ): Promise<void> {
    if (this.disposed) return;
    const snapshot = this.state.get();
    if (snapshot.status?.state !== "pending" || snapshot.busy) return;
    const epoch = this.epoch;
    this.setBusy(true);
    this.setError(null);
    try {
      const report = await this.queries().applyObsidianImport({
        expected_generation: snapshot.status.generation,
        force: snapshot.force,
      });
      if (epoch !== this.epoch || this.disposed) return;
      onApplied(report);
      this.setStatus(null);
      this.setDontAskAgain(false);
    } catch (error) {
      if (epoch !== this.epoch || this.disposed) return;
      this.setError(String(error));
    } finally {
      if (epoch === this.epoch && !this.disposed) {
        this.setBusy(false);
      }
    }
  }

  async dismissObsidianImport(): Promise<void> {
    if (this.disposed) return;
    const snapshot = this.state.get();
    if (snapshot.status?.state !== "pending" || snapshot.busy) return;
    const epoch = this.epoch;
    if (snapshot.dontAskAgain) {
      this.setBusy(true);
      try {
        await this.queries().dismissObsidianImport({
          expected_generation: snapshot.status.generation,
        });
      } catch (error) {
        if (epoch !== this.epoch || this.disposed) return;
        this.setError(String(error));
        this.setBusy(false);
        return;
      }
      if (epoch !== this.epoch || this.disposed) return;
      this.setBusy(false);
    }
    this.setStatus(null);
    this.setDontAskAgain(false);
  }
}

export function createOnboardingController(
  state: OnboardingStatePort,
  queries?: () => OnboardingQueriesPort,
): OnboardingController {
  return new OnboardingController(state, queries);
}
