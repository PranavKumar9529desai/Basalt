/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface SearchRuntimeActivation {
  readonly id: "search";
  dispose(): void;
}

export interface SearchRuntimeDescriptor {
  readonly id: "search";
  activate(): SearchRuntimeActivation;
}

export function activateSearchRuntime(): SearchRuntimeActivation {
  return {
    id: "search",
    dispose() {},
  };
}

export const searchRuntimeDescriptor: SearchRuntimeDescriptor = {
  id: "search",
  activate: activateSearchRuntime,
};
