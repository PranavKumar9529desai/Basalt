/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface TagsRuntimeActivation {
  readonly id: "tags";
  dispose(): void;
}

export interface TagsRuntimeDescriptor {
  readonly id: "tags";
  activate(): TagsRuntimeActivation;
}

export function activateTagsRuntime(): TagsRuntimeActivation {
  return {
    id: "tags",
    dispose() {},
  };
}

export const tagsRuntimeDescriptor: TagsRuntimeDescriptor = {
  id: "tags",
  activate: activateTagsRuntime,
};
