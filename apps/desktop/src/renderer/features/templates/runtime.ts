/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface TemplatesRuntimeActivation {
  readonly id: "templates";
  dispose(): void;
}

export interface TemplatesRuntimeDescriptor {
  readonly id: "templates";
  activate(): TemplatesRuntimeActivation;
}

export function activateTemplatesRuntime(): TemplatesRuntimeActivation {
  return {
    id: "templates",
    dispose() {},
  };
}

export const templatesRuntimeDescriptor: TemplatesRuntimeDescriptor = {
  id: "templates",
  activate: activateTemplatesRuntime,
};
