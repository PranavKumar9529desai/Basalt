import { vi, type Mock } from "vitest";
import type {
  BlockHost,
  BlockSource,
  BlockUi,
  DataState,
} from "../../src/block-widgets/registry";

/** A fenced block as the kernel hands it to a spec (fences included in `text`,
 *  inner text in `body`, matching `blockBody`/`blockInfo`). */
export function blockSource(
  fence: string,
  body: string,
  over: Partial<BlockSource> = {},
): BlockSource {
  const text = "```" + fence + "\n" + body + "\n```";
  return {
    text,
    content: text,
    prefix: "",
    body,
    info: fence,
    from: 0,
    to: text.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content: string) => content,
    ...over,
  };
}

/** The `BlockUi` surface a mounted spec sees, with the spies a test asserts on
 *  and the disposers it must run. */
export interface FakeBlockUi<T> {
  ui: BlockUi<T>;
  controller: AbortController;
  disposers: Array<() => void>;
  edit: Mock;
  reveal: Mock;
  openImage: Mock;
  select: Mock;
  isSelected: Mock;
  contextMenu: Mock;
  measure: Mock;
}

export function blockUi<T>(
  state: DataState<T>,
  host: BlockHost = {},
): FakeBlockUi<T> {
  const controller = new AbortController();
  const disposers: Array<() => void> = [];
  const edit = vi.fn(() => true);
  const reveal = vi.fn();
  const openImage = vi.fn();
  const select = vi.fn();
  const isSelected = vi.fn(() => false);
  const contextMenu = vi.fn();
  const measure = vi.fn();
  const ui: BlockUi<T> = {
    signal: controller.signal,
    state,
    host,
    // No document behind a fake UI: the only line a spec can resolve is the
    // block-relative position itself. Tests that need real line arithmetic
    // mount through an EditorView.
    lineAt: (pos: number) => ({ from: pos, to: pos, number: 1, text: "" }),
    edit,
    reveal,
    openImage,
    select,
    isSelected,
    contextMenu,
    measure,
    onDispose: (fn) => disposers.push(fn),
  };
  return {
    ui,
    controller,
    disposers,
    edit,
    reveal,
    openImage,
    select,
    isSelected,
    contextMenu,
    measure,
  };
}
