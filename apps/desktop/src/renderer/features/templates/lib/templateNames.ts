import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";

export function listTemplateNames(): Promise<string[]> {
  return getViewEndpoints().queries.list_templates().then(expectSuccess);
}
