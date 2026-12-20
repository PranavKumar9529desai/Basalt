import { createIconSvg } from "@workspace/ui/components/icons";
import type { FrontmatterEntry } from "../types";
import { valueType } from "./utils";

type FrontmatterIconName =
  | "file-text"
  | "calendar"
  | "clock"
  | "tag"
  | "link"
  | "list"
  | "check"
  | "hash"
  | "note";

const ICON_LABELS: Record<FrontmatterIconName, string> = {
  "file-text": "Note",
  calendar: "Date",
  clock: "Date time",
  tag: "Tag",
  link: "Link",
  list: "List",
  check: "Checkbox",
  hash: "Number",
  note: "Text",
};

function resolveIconName(entry: FrontmatterEntry): FrontmatterIconName {
  const key = entry.key.trim().toLowerCase();
  if (key === "title") return "file-text";
  if (key === "created_at" || key === "created at") return "calendar";
  if (
    key === "last_updated_at" ||
    key === "updated_at" ||
    key === "last updated at"
  ) {
    return "clock";
  }
  if (key === "tags") return "tag";
  if (key === "aliases") return "link";
  if (key === "status") return "check";
  if (key === "summary") return "note";
  if (key === "type") return "file-text";

  const value = entry.value;
  switch (valueType(value)) {
    case "list":
      return "list";
    case "checkbox":
      return "check";
    case "datetime":
      return "clock";
    case "date":
      return "calendar";
    case "number":
      return "hash";
    case "link":
      return "link";
    default:
      return "note";
  }
}

export function createFrontmatterIcon(entry: FrontmatterEntry): HTMLElement {
  const name = resolveIconName(entry);
  const wrap = document.createElement("span");
  wrap.className = "cm-fm-icon";
  wrap.setAttribute("aria-hidden", "true");
  wrap.title = ICON_LABELS[name];
  const icon = createIconSvg(name, { size: 16, stroke: 2 });
  if (icon) wrap.appendChild(icon);
  return wrap;
}
