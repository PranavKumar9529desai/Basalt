export interface ObsidianImportPlan {
  entries: Array<{
    source: string;
    key: string;
    value: unknown;
    scope: "app" | "vault";
    status: "ready" | "conflict" | "skipped";
    reason: string | null;
  }>;
  counts: {
    app_settings: number;
    vault_settings: number;
    conflicts: number;
    skipped: number;
  };
}

export type ObsidianImportStatus =
  | {
      state: "pending";
      generation: number;
      vault_path: string;
      plan: ObsidianImportPlan;
    }
  | { state: "applied"; generation: number; applied_at: number; keys: number }
  | { state: "dismissed" }
  | { state: "nothing_to_import" };

export interface AppliedSettingsReport {
  applied: Record<string, unknown>;
  counts: ObsidianImportPlan["counts"];
}
