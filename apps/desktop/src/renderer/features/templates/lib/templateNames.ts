import { requireTemplatePorts } from "./templatePorts";

export function listTemplateNames(): Promise<string[]> {
  return requireTemplatePorts().listTemplateNames();
}
