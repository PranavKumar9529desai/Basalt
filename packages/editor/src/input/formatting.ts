import type { EditorView } from "@codemirror/view";

/**
 * Pure CM6 Markdown formatting operations for editor authoring and toolbars.
 *
 * Implements toggle wrapping for inline markers (bold, italic, strikethrough,
 * code, highlight, link) and line-start prefixes (headings).
 */

/**
 * Wrap or unwrap the primary selection in `view` with prefix and optional suffix.
 * If text is already wrapped, unwraps it. Preserves and updates selection bounds.
 */
export function wrapSelection(
  view: EditorView,
  prefix: string,
  suffix = prefix,
): boolean {
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const selectedText = view.state.sliceDoc(from, to);

  // 1. Check if selection itself is already wrapped internally
  if (
    selectedText.startsWith(prefix) &&
    selectedText.endsWith(suffix) &&
    selectedText.length >= prefix.length + suffix.length
  ) {
    const innerText = selectedText.slice(prefix.length, -suffix.length);
    view.dispatch({
      changes: {
        from,
        to,
        insert: innerText,
      },
      selection: {
        anchor: from,
        head: from + innerText.length,
      },
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  // 2. Check if text immediately outside selection is already wrapped with prefix/suffix
  const outerBeforeFrom = from - prefix.length;
  const outerAfterTo = to + suffix.length;
  if (
    outerBeforeFrom >= 0 &&
    outerAfterTo <= doc.length &&
    doc.sliceString(outerBeforeFrom, from) === prefix &&
    doc.sliceString(to, outerAfterTo) === suffix
  ) {
    view.dispatch({
      changes: [
        { from: outerBeforeFrom, to: from, insert: "" },
        { from: to, to: outerAfterTo, insert: "" },
      ],
      selection: {
        anchor: outerBeforeFrom,
        head: outerBeforeFrom + selectedText.length,
      },
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  // 3. Wrap selection with prefix and suffix
  view.dispatch({
    changes: {
      from,
      to,
      insert: `${prefix}${selectedText}${suffix}`,
    },
    selection: {
      anchor: from + prefix.length,
      head: to + prefix.length,
    },
    userEvent: "format.wrap",
  });
  view.focus();
  return true;
}

/**
 * Toggle or cycle a line prefix at the start of the line containing the selection.
 */
export function applyToLineStart(view: EditorView, prefix: string): boolean {
  const { from } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);

  if (line.text.startsWith(prefix)) {
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from + prefix.length,
        insert: "",
      },
      userEvent: "format.linePrefix",
    });
  } else {
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from,
        insert: prefix,
      },
      userEvent: "format.linePrefix",
    });
  }
  view.focus();
  return true;
}

/** Toggle bold formatting (`**`). */
export function formatBold(view: EditorView): boolean {
  return wrapSelection(view, "**");
}

/** Toggle italic formatting (`*`). */
export function formatItalic(view: EditorView): boolean {
  return wrapSelection(view, "*");
}

/** Toggle strikethrough formatting (`~~`). */
export function formatStrikethrough(view: EditorView): boolean {
  return wrapSelection(view, "~~");
}

/** Toggle inline code formatting (`` ` ``). */
export function formatCode(view: EditorView): boolean {
  return wrapSelection(view, "`");
}

/** Toggle highlight formatting (`==`). */
export function formatHighlight(view: EditorView): boolean {
  return wrapSelection(view, "==");
}

/** Toggle markdown link formatting (`[text](url)`). */
export function formatLink(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);

  // Check if already in markdown link form [text](url)
  const linkMatch = /^\[(.*)\]\((.*)\)$/.exec(text);
  if (linkMatch) {
    const rawText = linkMatch[1];
    view.dispatch({
      changes: { from, to, insert: rawText },
      selection: { anchor: from, head: from + rawText.length },
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  // Check if wikilink form [[text]]
  if (text.startsWith("[[") && text.endsWith("]]") && text.length >= 4) {
    const inner = text.slice(2, -2);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length },
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  return wrapSelection(view, "[", "](url)");
}

/**
 * Cycle heading levels (# -> ## -> ### -> plain line) for line at selection.
 */
export function formatHeading(view: EditorView): boolean {
  const { from } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const match = /^(#{1,6})\s+/.exec(line.text);

  if (!match) {
    // Plain line -> Heading 1
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: "# " },
      userEvent: "format.heading",
    });
    view.focus();
    return true;
  }

  const currentLevel = match[1].length;
  const matchLen = match[0].length;

  if (currentLevel >= 3) {
    // Cycle back to plain text
    view.dispatch({
      changes: { from: line.from, to: line.from + matchLen, insert: "" },
      userEvent: "format.heading",
    });
  } else {
    // Increment heading level (H1 -> H2 -> H3)
    const newPrefix = `${"#".repeat(currentLevel + 1)} `;
    view.dispatch({
      changes: { from: line.from, to: line.from + matchLen, insert: newPrefix },
      userEvent: "format.heading",
    });
  }

  view.focus();
  return true;
}
