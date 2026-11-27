export interface ProcessMetricSample {
  type: string;
  pid: number;
  rssKb: number;
  privateKb?: number;
  cpuPercent: number;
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
    result: { rgba: string; width: number; height: number } | null;
  };
  host_clipboard_read_payload: { args: Record<string, never>; result: unknown };
  host_clipboard_write_image: { args: { data: string }; result: void };
  host_widget_mint: { args: Record<string, unknown>; result: unknown };
  host_window: { args: { action: string }; result: unknown };
  host_spellcheck_get_languages: {
    args: Record<string, never>;
    result: { available: string[]; active: string[]; platform: string };
  };
  host_spellcheck_set_languages: { args: { languages: string[] }; result: void };
  host_spellcheck_add_word: { args: { word: string }; result: void };
  open_vault_dialog: { args: { title?: string }; result: string | null };
  open_in_system: { args: { path: string }; result: string | void };
  flush_and_close: { args: Record<string, never>; result: void };
  get_process_metrics: {
    args: Record<string, never>;
    result: ProcessMetricSample[];
  };
  host_bench_session: { args: Record<string, unknown>; result: unknown };
}

export type HostEndpoint = keyof HostEndpoints;
