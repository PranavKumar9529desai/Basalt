import { invoke } from "@tauri-apps/api/core";

export function listTemplateNames(): Promise<string[]> {
  return invoke<string[]>("list_templates");
}
