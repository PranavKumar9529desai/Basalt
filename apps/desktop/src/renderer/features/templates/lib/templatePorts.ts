/**
 * Host-injected template IO ports. The app-shell binds these to the live
 * runtime endpoints when a vault activates; the templates feature does not
 * reach for a global endpoint table itself.
 */
export interface TemplatePorts {
  listTemplateNames(): Promise<string[]>;
  readTemplate(name: string): Promise<string>;
}

let currentPorts: TemplatePorts | null = null;

export function configureTemplatePorts(ports: TemplatePorts | null): void {
  currentPorts = ports;
}

export function requireTemplatePorts(): TemplatePorts {
  if (!currentPorts) {
    throw new Error("Templates feature ports are not configured.");
  }
  return currentPorts;
}
