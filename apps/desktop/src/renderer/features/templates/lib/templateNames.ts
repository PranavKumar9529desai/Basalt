import { invoke } from "@workspace/platform";

export function listTemplateNames(): Promise<string[]> {
  return invoke<string[]>("list_templates");
}
