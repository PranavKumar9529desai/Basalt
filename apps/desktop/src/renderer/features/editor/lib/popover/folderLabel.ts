/**
 * Folder-link hover label, split out of `HoverPopoverManager` so the popover
 * manager stays a lifecycle/placement owner and this stays pure DOM building.
 *
 * A folder target (`[[docs/]]`) is a Basalt extension — Obsidian has no folder
 * links — so the label is deliberately smaller than the note preview: a
 * folder glyph, the vault path, a "Folder link" badge, and a reveal action.
 * No body, no child editor, no document read.
 */
import { createIconSvg } from "@workspace/ui/components/icons";

export function createFolderLabel(
  target: string,
  path: string,
  onReveal: (target: string) => void,
): HTMLElement {
  const popoverEl = document.createElement("div");
  popoverEl.className =
    "sat-hover-popover cm-wikilink-preview-tooltip cm-folder-link-popover";

  const header = document.createElement("div");
  header.className = "cm-wikilink-preview-header";

  const titleGroup = document.createElement("div");
  titleGroup.className = "cm-wikilink-preview-title";

  const folderIcon = createIconSvg("folder-filled", {
    className: "cm-wikilink-preview-icon",
  });
  if (folderIcon) titleGroup.appendChild(folderIcon);

  const pathSpan = document.createElement("span");
  pathSpan.className = "cm-wikilink-preview-name cm-folder-link-path";
  pathSpan.textContent = path;
  titleGroup.appendChild(pathSpan);
  header.appendChild(titleGroup);

  const actionsGroup = document.createElement("div");
  actionsGroup.className = "cm-wikilink-preview-actions";

  const badge = document.createElement("span");
  badge.className = "cm-wikilink-preview-subpath cm-folder-link-badge";
  badge.textContent = "Folder link";
  actionsGroup.appendChild(badge);

  const revealBtn = document.createElement("button");
  revealBtn.type = "button";
  revealBtn.className = "cm-wikilink-preview-open";
  revealBtn.setAttribute("aria-label", "Reveal folder in file explorer");
  const revealIcon = createIconSvg("external-link", {
    stroke: 2,
    className: "cm-wikilink-preview-open-icon",
  });
  if (revealIcon) revealBtn.appendChild(revealIcon);
  revealBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onReveal(target);
  });
  actionsGroup.appendChild(revealBtn);
  header.appendChild(actionsGroup);

  popoverEl.appendChild(header);
  return popoverEl;
}
