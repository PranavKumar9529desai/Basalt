/**
 * Host-injected template IO ports. The app-shell binds these to the live
 * runtime endpoints when a vault activates; each templates presentation owns
 * its port binding without module state.
 */
export interface TemplatePorts {
  listTemplateNames(): Promise<string[]>;
  readTemplate(name: string): Promise<string>;
}
