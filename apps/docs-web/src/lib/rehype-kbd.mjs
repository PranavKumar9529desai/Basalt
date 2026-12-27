/**
 * Turns shortcut-shaped inline code spans into tactile <kbd> keycaps.
 * Code blocks, fenced code, and IDs stay as <code>.
 */
const NAMED_KEYS =
  /^(?:cmd|command|cmdorctrl|mod|ctrl|control|meta|alt|option|opt|shift|super|win|esc|escape|enter|return|tab|space|spacebar|backspace|delete|del|arrowup|arrowdown|arrowleft|arrowright|up|down|left|right|home|end|pageup|pagedown|insert|f\d{1,2})$/i;

const SYMBOL_KEYS = new Set([
  "/",
  "?",
  "+",
  "-",
  "=",
  "[",
  "]",
  "\\",
  ",",
  ".",
  ";",
  "'",
  '"',
  "`",
  "|",
]);

function isSingleKey(part) {
  const trimmed = part.trim();
  if (!trimmed) return false;
  if (NAMED_KEYS.test(trimmed)) return true;
  if (SYMBOL_KEYS.has(trimmed)) return true;
  return trimmed.length === 1;
}

function isModifier(part) {
  return /^(?:cmd|command|cmdorctrl|mod|ctrl|control|meta|alt|option|opt|shift|super|win)$/i.test(
    part.trim(),
  );
}

function isShortcut(text) {
  if (!text || text.length > 48 || text.includes("\n")) return false;
  if (/\s/.test(text)) return false;

  if (text.endsWith("++")) {
    const prefix = text.slice(0, -2);
    const parts = prefix.split("+").filter(Boolean);
    return parts.length >= 1 && parts.some(isModifier) && parts.every((p) => isModifier(p) || isSingleKey(p));
  }

  if (text.includes("+")) {
    const parts = text.split("+");
    if (parts.some((p) => p.trim() === "")) return false;
    const last = parts[parts.length - 1];
    const mods = parts.slice(0, -1);
    if (mods.length === 0) return false;
    const modifierPart = (p) =>
      p.split("/").every((piece) => isModifier(piece)) || isModifier(p);
    return (
      mods.every(modifierPart) &&
      (isSingleKey(last) || last.split("/").every(isSingleKey))
    );
  }

  return NAMED_KEYS.test(text);
}

function textContent(node) {
  if (!node) return "";
  if (node.type === "text") return node.value ?? "";
  if (Array.isArray(node.children)) {
    return node.children.map(textContent).join("");
  }
  return "";
}

function walk(node, insidePre, transform) {
  if (!node || typeof node !== "object") return;
  const nowInPre = insidePre || (node.type === "element" && node.tagName === "pre");
  if (
    !nowInPre &&
    node.type === "element" &&
    node.tagName === "code" &&
    !node.properties?.className?.includes?.("language-")
  ) {
    const text = textContent(node).trim();
    if (isShortcut(text)) {
      transform(node, text);
      return;
    }
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) walk(child, nowInPre, transform);
  }
}

export default function rehypeKbd() {
  return (tree) => {
    walk(tree, false, (node, text) => {
      node.tagName = "kbd";
      node.properties = { className: ["kbd"] };
      node.children = [{ type: "text", value: text }];
    });
  };
}
