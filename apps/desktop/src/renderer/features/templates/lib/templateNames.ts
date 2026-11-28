import { expectSuccess, queries } from "@workspace/platform";

export function listTemplateNames(): Promise<string[]> {
  return queries.list_templates().then(expectSuccess);
}
