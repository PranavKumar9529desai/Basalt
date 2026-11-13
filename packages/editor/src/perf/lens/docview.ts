/**
 * docView inspection — what CM actually built, not what decorations claim.
 *
 * `EditorView.docView` is the tile tree CM renders from; the published types
 * hide it, so this reads it through a single documented cast. Traversal is
 * read-only: injecting nodes into `contentDOM` would corrupt the very
 * structure being inspected.
 */
import type { EditorView } from "@codemirror/view";

export interface DocViewNode {
  kind: string;
  from: number;
  to: number;
  tag: string;
  className: string;
  widget: string | null;
  children: DocViewNode[];
}

/** Subset of CM's `Tile` shape that exists in every 6.x release. */
interface DocViewTile {
  dom?: Node | null;
  length?: number;
  widget?: { constructor: { name: string } } | null;
  children?: readonly DocViewTile[];
  posAtStart?: number;
  posAtEnd?: number;
}

const MAX_NODES = 400;

function tileOf(view: EditorView): DocViewTile | undefined {
  // Published types omit `docView`; the tile tree is the only source of truth
  // for what CM rendered, so the cast is deliberate and read-only.
  const internal = view as unknown as {
    docView?: { tile?: DocViewTile };
  };
  return internal.docView?.tile;
}

/** Minifier-safe role name. The production-bench build mangles class names,
 *  and a report full of `t`/`e` is useless where the numbers matter most. */
function roleOf(tile: DocViewTile & Partial<Record<"isLine" | "isText" | "isWidget" | "isBlock" | "isComposite", () => boolean>>): string {
  if (tile.isLine?.()) return "Line";
  if (tile.isText?.()) return "Text";
  if (tile.isWidget?.()) return "Widget";
  if (tile.isBlock?.()) return "Block";
  if (tile.isComposite?.()) return "Composite";
  return tile.constructor.name;
}

function describe(tile: DocViewTile): DocViewNode {
  const dom = tile.dom ?? null;
  const element = dom && "className" in dom ? (dom as Element) : null;
  return {
    kind: roleOf(tile),
    from: tile.posAtStart ?? 0,
    to: tile.posAtEnd ?? 0,
    tag: element?.tagName?.toLowerCase() ?? "",
    className: element?.className ?? "",
    widget: tile.widget?.constructor.name ?? null,
    children: [],
  };
}

/** Flattened pre-order snapshot, bounded so a huge document cannot blow up the
 *  panel or the report. Omitted nodes are reported by the `truncated` flag. */
export function docViewSnapshot(
  view: EditorView,
): { nodes: DocViewNode[]; truncated: boolean } {
  const root = tileOf(view);
  const nodes: DocViewNode[] = [];
  let truncated = false;
  if (!root) return { nodes, truncated };

  const stack: DocViewTile[] = [root];
  while (stack.length > 0) {
    const tile = stack.pop();
    if (!tile) break;
    if (tile === root) {
      const children = tile.children ?? [];
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      continue;
    }
    if (nodes.length >= MAX_NODES) {
      truncated = true;
      break;
    }
    nodes.push(describe(tile));
    const children = tile.children ?? [];
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
  }
  return { nodes, truncated };
}

export interface OverlayRect {
  kind: string;
  from: number;
  to: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Viewport rects for the rendered tiles, relative to the editor's own box.
 *
 *  Called on demand (panel refresh), never per frame: `coordsAtPos` forces a
 *  layout read, and doing that inside the update cycle is how a debugging tool
 *  becomes the bug. */
export function overlayRects(view: EditorView, max = 80): OverlayRect[] {
  const { nodes } = docViewSnapshot(view);
  const root = view.dom.getBoundingClientRect();
  const out: OverlayRect[] = [];
  for (const node of nodes) {
    if (out.length >= max) break;
    if (node.to <= node.from) continue;
    // jsdom has no text-range layout; a rect-less environment yields no
    // overlay rather than throwing inside a diagnostic command.
    let start;
    let end;
    try {
      start = view.coordsAtPos(node.from);
      end = view.coordsAtPos(node.to);
    } catch {
      return out;
    }
    if (!start || !end) continue;
    // Mixing window and editor-local coordinates inflates heights by the
    // editor's offset; take the union in window space, then translate once.
    const leftWindow = Math.min(start.left, end.left);
    const topWindow = Math.min(start.top, end.top);
    const rightWindow = Math.max(start.right, end.right);
    const bottomWindow = Math.max(start.bottom, end.bottom);
    const left = leftWindow - root.left;
    const top = topWindow - root.top;
    const width = rightWindow - leftWindow;
    const height = bottomWindow - topWindow;
    if (width <= 0 || height <= 0) continue;
    out.push({ kind: node.kind, from: node.from, to: node.to, left, top, width, height });
  }
  return out;
}
