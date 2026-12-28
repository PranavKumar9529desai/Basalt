export interface ClipboardPayload {
  html: string | null;
  plain: string;
  sourceUrl: string | null;
  formats: string[];
  truncated: boolean;
}

export interface ProcessMetricSample {
  type: string;
  pid: number;
  rssKb: number;
  privateKb?: number;
  cpuPercent: number;
}

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "error";

/** Immutable main-process update state pushed over `app://update-state`. */
export interface AppUpdateSnapshot {
  readonly status: AppUpdateStatus;
  readonly currentVersion: string;
  readonly availableVersion: string | null;
  readonly releaseDate: string | null;
  readonly releaseNotes: string | null;
  readonly releaseUrl: string | null;
  readonly progress: number | null;
  readonly error: string | null;
  readonly autoCheckUpdates: boolean;
  readonly canAutoInstall: boolean;
  readonly supported: boolean;
}

export interface HostEndpoints {
  host_open_url: { args: { url: string }; result: void };
  host_open_path: { args: { path: string }; result: void };
  host_reveal_in_folder: { args: { path: string }; result: void };
  host_clipboard_read_text: { args: Record<string, never>; result: string };
  host_clipboard_write_text: { args: { text: string }; result: void };
  host_clipboard_write_html: { args: { html: string; fallback?: string }; result: void };
  host_clipboard_read_image: {
    args: Record<string, never>;
    result: { data: string; mime: string } | null;
  };
  host_clipboard_read_payload: {
    args: Record<string, never>;
    result: ClipboardPayload;
  };
  host_clipboard_write_image: { args: { data: string }; result: void };
  host_widget_mint: { args: { path: string }; result: string | null };
  host_window: { args: { action: string }; result: boolean | void };
  host_spellcheck_get_languages: {
    args: Record<string, never>;
    result: { available: string[]; active: string[]; platform: string };
  };
  host_spellcheck_set_languages: {
    args: { languages: string[] };
    result: string[];
  };
  host_spellcheck_add_word: { args: { word: string }; result: boolean };
  host_trash_paths: { args: { paths: string[] }; result: { success: boolean } };
  open_vault_dialog: { args: { title?: string }; result: string | null };
  open_in_system: { args: { path: string }; result: string | void };
  flush_and_close: { args: Record<string, never>; result: void };
  get_process_metrics: {
    args: Record<string, never>;
    result: ProcessMetricSample[];
  };
  host_bench_session: { args: Record<string, unknown>; result: unknown };
  host_update_get_state: {
    args: Record<string, never>;
    result: AppUpdateSnapshot;
  };
  host_update_check: {
    args: Record<string, never>;
    result: AppUpdateSnapshot;
  };
  host_update_download: {
    args: Record<string, never>;
    result: AppUpdateSnapshot;
  };
  host_update_install: {
    args: Record<string, never>;
    result: AppUpdateSnapshot;
  };
  host_update_set_auto_check: {
    args: { enabled: boolean };
    result: AppUpdateSnapshot;
  };
}

export type HostEndpoint = keyof HostEndpoints;
