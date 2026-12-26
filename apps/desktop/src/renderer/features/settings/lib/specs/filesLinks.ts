import type { SettingItemSpec } from "../../types";

/**
 * Files & links options specs (ADR-030 §1 (Settings Tab Registry).D / spec §5.4).
 */
export const FILES_LINKS_SPECS: readonly SettingItemSpec[] = Object.freeze([
  {
    key: "defaultNoteLocation",
    name: "Default location for new notes",
    description: "Where newly created notes are saved.",
    type: "dropdown",
    options: [
      { label: "Vault root", value: "vault-root" },
      { label: "Same folder as current note", value: "same-folder" },
      { label: "Specified folder", value: "specified-folder" },
    ],
    keywords: ["new note", "location", "folder"],
  },
  {
    key: "newLinkFormat",
    name: "New link format",
    description: "How new internal links are formatted.",
    type: "dropdown",
    options: [
      { label: "[[Wikilink]]", value: "wikilink" },
      { label: "[Markdown](file.md)", value: "markdown" },
    ],
    keywords: ["link", "wikilink", "markdown"],
  },
  {
    key: "autoUpdateLinks",
    name: "Automatically update internal links",
    description:
      "Update links inside all notes when a note is renamed or moved.",
    type: "toggle",
    keywords: ["rename", "move", "links"],
  },
  {
    key: "attachmentFolder",
    name: "Attachment folder path",
    description:
      "Folder where pasted or dragged attachments are stored. Ignored while an attachment path template is set.",
    type: "text",
    placeholder: "_attachments",
    keywords: ["attachment", "folder", "paste"],
  },
  {
    key: "attachmentOrganization",
    name: "Attachment organization",
    description:
      "How attachments are arranged inside the attachment folder. Ignored while an attachment path template is set.",
    type: "dropdown",
    options: [
      { label: "Flat", value: "flat" },
      { label: "By note", value: "by_note" },
      { label: "By date", value: "by_date" },
      { label: "By type", value: "by_type" },
      { label: "Vault root", value: "vault_root" },
      { label: "Same folder as note", value: "same_folder" },
      { label: "Subfolder under note's folder", value: "subfolder" },
    ],
    keywords: ["attachment", "organization", "folder"],
  },
  {
    key: "attachmentPathTemplate",
    name: "Attachment path template",
    description:
      "Vault-relative folder for new attachments. Tokens: ${notepath}, ${notename}, ${parent}, ${originalname}, ${date}, ${date:FORMAT}, ${md5}, ${extension}, ${filetype}, ${attachmentfolder}.",
    type: "text",
    placeholder: "${attachmentfolder}/${notename}",
    keywords: ["attachment", "template", "folder", "path", "token"],
  },
  {
    key: "attachmentNameTemplate",
    name: "Attachment name template",
    description:
      "File name for new attachments, without extension. Uses the same tokens as the path template; collisions get a -1, -2 suffix.",
    type: "text",
    placeholder: "${notename}-${date}",
    keywords: ["attachment", "template", "name", "filename", "token"],
  },
  {
    key: "attachmentDateFormat",
    name: "Attachment date format",
    description:
      "Format for bare ${date}: YYYY, YY, MM, M, DD, D, HH, H, mm, m, ss, s, SSS, and [literal] escapes.",
    type: "text",
    placeholder: "YYYYMMDD",
    keywords: ["attachment", "template", "date", "format"],
  },
  {
    key: "defaultPasteMode",
    name: "Default paste mode",
    description:
      "How rich content pasted from the clipboard is inserted into notes.",
    type: "dropdown",
    options: [
      { label: "Smart", value: "smart" },
      { label: "Keep formatting", value: "keep-formatting" },
      { label: "Plain text", value: "plain-text" },
    ],
    keywords: ["paste", "clipboard", "html", "formatting"],
  },
  {
    key: "pastedUrlMode",
    name: "Paste URLs as links",
    description: "When a pasted URL turns the selected text into a link.",
    type: "dropdown",
    options: [
      { label: "Always", value: "always" },
      { label: "Smart", value: "smart" },
      { label: "Never", value: "never" },
    ],
    keywords: ["paste", "url", "link", "internal link"],
  },
  // Paste ingestion (rich content). Math normalization from pasted LaTeX is
  // deliberately not configurable — it is always on, so there is no key.
  {
    key: "pasteMediaFetch",
    name: "Fetch images from pasted content",
    description:
      "Save images a paste links to into the attachment folder. Off keeps the remote URLs, which may expire.",
    type: "dropdown",
    options: [
      { label: "All HTTPS hosts", value: "all" },
      { label: "AI chats only", value: "ai-only" },
      { label: "Off", value: "off" },
    ],
    keywords: ["paste", "image", "media", "fetch", "download", "clipboard"],
  },
  {
    key: "pasteShowProvenance",
    name: "Show paste source",
    description:
      "Label the paste chooser with where the content came from (for example Claude or ChatGPT).",
    type: "toggle",
    keywords: ["paste", "source", "provenance", "claude", "chatgpt"],
  },
  {
    key: "attachmentNaming",
    name: "Attachment naming",
    description:
      "Template for attachment file names when no explicit name template is set.",
    type: "dropdown",
    options: [
      { label: "Original file name", value: "{original_name}" },
      { label: "Note name with counter", value: "{note_name}-{n}" },
      { label: "Date and original name", value: "{date}-{original_name}" },
    ],
    keywords: ["attachment", "naming", "filename", "rename"],
  },
  {
    key: "renameAttachmentsWithNote",
    name: "Rename attachments with note",
    description:
      "Automatically rename attachments when their parent note is renamed or moved.",
    type: "toggle",
    keywords: ["attachment", "rename", "move", "note"],
  },
  {
    key: "fileSortOrder",
    name: "File explorer sort order",
    description:
      "Order used by the file explorer tree (also available from its toolbar).",
    type: "dropdown",
    options: [
      { label: "File name (A to Z)", value: "name-asc" },
      { label: "File name (Z to A)", value: "name-desc" },
      { label: "Modified time (new to old)", value: "mtime-desc" },
      { label: "Modified time (old to new)", value: "mtime-asc" },
      { label: "Created time (new to old)", value: "ctime-desc" },
      { label: "Created time (old to new)", value: "ctime-asc" },
    ],
    keywords: ["file", "explorer", "sort", "order"],
  },
  {
    key: "autoRevealActiveFile",
    name: "Auto-reveal active file",
    description:
      "Scroll the file explorer to and expand the folder of the active note.",
    type: "toggle",
    keywords: ["file", "explorer", "reveal", "active"],
  },
  {
    key: "mermaidVaultTrust",
    name: "Trust Mermaid diagrams in this vault",
    description:
      "Allow Mermaid diagrams in this vault to use security-sensitive directives.",
    type: "toggle",
    keywords: ["mermaid", "diagram", "trust", "security"],
  },
  {
    key: "fileAssociations",
    name: "File associations",
    description:
      "Pattern to view-type overrides such as `*.excalidraw.md`: `note`. Managed as a JSON map; leave hidden unless editing by hand.",
    type: "text",
    hidden: true,
    keywords: ["file", "association", "view", "pattern"],
  },
  {
    key: "attachmentOverrides",
    name: "Attachment template overrides",
    description:
      "Per-note or per-folder attachment path/name/date template overrides keyed by vault-relative path.",
    type: "text",
    hidden: true,
    keywords: ["attachment", "override", "template", "folder", "note"],
  },
  {
    key: "attachmentExcludePaths",
    name: "Attachment override exclusions",
    description:
      "Folder prefixes whose notes always use the global attachment templates.",
    type: "text",
    hidden: true,
    keywords: ["attachment", "exclude", "folder", "override"],
  },
  {
    key: "attachmentExcludeExtensions",
    name: "Attachment extension exclusions",
    description:
      "Lowercase extensions (without dot) that always keep their original file name.",
    type: "text",
    hidden: true,
    keywords: ["attachment", "exclude", "extension", "rename"],
  },
]);
