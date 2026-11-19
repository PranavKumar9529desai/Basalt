/**
 * Command icons resolve through Basalt's own glyph registry, not a third-party
 * icon library. The canonical geometry and the semantic-name table live in
 * `@workspace/ui/components/icons/glyphs`; this alias keeps the command
 * service's small `resolveIcon(name)` surface unchanged.
 *
 * `LEGACY_COMMAND_ICON_ALIASES` there still maps old Tabler names (e.g. IconX)
 * so plugin-declared icons and any not-yet-migrated metadata keep rendering.
 */
export { resolveCommandIcon as resolveIcon } from "@workspace/ui/components/icons";
