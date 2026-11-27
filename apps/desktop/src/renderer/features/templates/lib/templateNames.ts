import { invoke } from "@workspace/platform";

export function listTemplateNames(): Promise<string[]> {
  return invoke("list_templates");
}
