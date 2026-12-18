/**
 * The insert module's public interface (ADR-0141), exposed on the existing
 * `@workspace/editor/insert` subpath. The root barrel is unchanged.
 */
export {
  INSERT_CATALOGUE,
  insertEntriesInGroup,
  insertEntry,
  insertMenuEntries,
  searchInsertEntries,
  tableSizeOptions,
  tableSourceForSize,
} from "./catalogue";
export {
  insertRegionBlocked,
  insertGateExtensions,
  invokeInsert,
  slashGateOpen,
  slashTokenAt,
  setInsertComposingEffect,
  insertComposingField,
  setSlashLatchEffect,
  slashLatchField,
  type SlashToken,
} from "./engine";
export { insertHostFacet } from "./host";
export { insertPlaceholderExtension } from "./placeholder";
export type {
  InsertEntry,
  InsertGroup,
  InsertHostCapabilities,
  InsertInvocation,
  InsertMenuMetadata,
  InsertPromptDescriptor,
  InsertRecipe,
  InsertRecipeContext,
} from "./types";
