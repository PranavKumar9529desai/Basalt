/**
 * Folder-link hover label, split out of `HoverPopoverManager` so the popover
 * manager stays a lifecycle/placement owner and this stays pure DOM building.
 *
 * A folder target (`[[docs/]]`) is a Basalt extension — Obsidian has no folder
 * links — so the label is deliberately smaller than the note preview: a
 * folder glyph, the vault path, a "Folder link" badge, and a reveal action.
 * No body, no child editor, no document read.
 */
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

  const folderIcon = glyph("cm-wikilink-preview-icon");
  folderIcon.appendChild(
    filled(
      "M2 6.5A2.5 2.5 0 0 1 4.5 4h3.6c.5 0 1 .2 1.4.6L11 6h8.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5z",
    ),
  );
  titleGroup.appendChild(folderIcon);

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
  revealBtn.title = "Reveal folder in file explorer";
  const revealIcon = glyph("cm-wikilink-preview-open-icon");
  revealIcon.appendChild(
    stroke(
      "M11 13l9-9M15 4h5v5M12 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6",
    ),
  );
  revealBtn.appendChild(revealIcon);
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

/** Outline icon shell (stroke follows the surrounding text color). */
function glyph(className?: string): SVGSVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  if (className) el.setAttribute("class", className);
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", "2");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  return el;
}

/** Solid silhouette — a 2px-stroked 24px glyph turns to mush at 12–14px. */
function filled(d: string): SVGPathElement {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "currentColor");
  path.setAttribute("stroke", "none");
  return path;
}

function stroke(d: string): SVGPathElement {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  return path;
}
