import {
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ViewServices, ViewTabInfo } from "@workspace/views";
import { basenameWithoutMd } from "@workspace/ui";

/**
 * Inline note title rendered inside the scroller slot (ADR-016): the note's
 * live title in display mode; clicking it swaps to an edit input with the
 * whole name selected. Enter commits the rename (backend rewrites wikilinks,
 * the shared orchestrator repoints the tab), Esc cancels, and blur commits
 * if the name changed (Obsidian semantics).
 *
 * Mounted in its own React root (first child of `.cm-scroller`) so title
 * state never re-renders the CodeMirror editor — the typing hot path stays
 * React-free.
 */
export function InlineTitle({
  tab,
  services,
  autoEdit,
  renameEpoch,
  onSubmit,
}: {
  tab: ViewTabInfo;
  services: ViewServices;
  /** Enter edit mode with the name selected on mount (note creation). */
  autoEdit?: boolean;
  /**
   * Monotonic per-tab rename intent from chrome (F2, ⋮ menu). Any epoch
   * higher than the one observed at mount means "start a rename now" — the
   * mount-time baseline means switching tabs never re-enters edit mode.
   */
  renameEpoch?: number;
  /** Called after an explicit title submit succeeds. */
  onSubmit?: () => void;
}) {
  const [mode, setMode] = useState<"display" | "edit">("display");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [spellcheck, setSpellcheck] = useState(
    () => services.getEditorSettings?.()?.spellcheck ?? true,
  );

  useEffect(() => {
    setSpellcheck(services.getEditorSettings?.()?.spellcheck ?? true);
    return services.onEditorSettingsChanged?.((next) => {
      setSpellcheck(next.spellcheck);
    });
  }, [services]);

  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);
  const pendingRef = useRef(false);
  // Sync mirrors for the unmount cleanup — state reads there are stale.
  const modeRef = useRef<"display" | "edit">("display");
  const valueRef = useRef("");
  // The stem the current edit session started from — blur only commits when
  // the value actually changed.
  const sourceStemRef = useRef(basenameWithoutMd(tab.title));
  const servicesRef = useRef(services);
  servicesRef.current = services;

  // Live title: the tabs store repoints path/title on rename before the leaf
  // re-renders, so read through getTabInfo first.
  const liveTitle = services.getTabInfo(tab.id)?.title ?? tab.title;
  const liveStem = basenameWithoutMd(liveTitle);

  const startEdit = (stem: string) => {
    sourceStemRef.current = stem;
    setValue(stem);
    setError(null);
    cancelledRef.current = false;
    setMode("edit");
  };

  useEffect(() => {
    modeRef.current = mode;
    valueRef.current = value;
  }, [mode, value]);

  // Commit an in-progress rename when the title unmounts (tab switch) so an
  // interrupted edit is never silently lost. Async-fails on unmount have no
  // UI left to surface — the tab simply keeps its old title.
  useEffect(() => {
    const id = tab.id;
    const path = tab.path;
    return () => {
      if (modeRef.current !== "edit") return;
      if (pendingRef.current || cancelledRef.current) return;
      const next = valueRef.current.trim();
      if (!next || next === sourceStemRef.current) return;
      void servicesRef.current.renameNote({ id, path }, next);
    };
  }, [tab.id, tab.path, servicesRef]);

  // On mount: honor creation-time rename intent and clear the store flag.
  useEffect(() => {
    if (autoEdit) {
      startEdit(liveStem);
      servicesRef.current.clearRenameOnOpen?.(tab.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once-per-tab auto-edit; re-running would reopen a renamed note
  }, []);

  // External rename intent (F2 / ⋮ menu). The mount-time epoch is the
  // baseline: an epoch equal to the one observed on mount is the pre-existing
  // value from a previous signal and MUST NOT re-enter edit mode after a tab
  // switch. Only a strictly newer signal does.
  const mountedEpochRef = useRef(renameEpoch ?? 0);
  useEffect(() => {
    const epoch = renameEpoch ?? 0;
    if (epoch > mountedEpochRef.current) {
      mountedEpochRef.current = epoch;
      startEdit(liveStem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a newer rename epoch may re-enter edit mode; startEdit is a stable local setter
  }, [renameEpoch, liveStem]);

  // Select-all whenever the input mounts/enters edit mode. `focus()` first:
  // a freshly-inserted input (note creation / rename) is not focused yet, and
  // `select()` alone on an unfocused element is a no-op, so the name would
  // never be highlighted away from the default caret position.
  useLayoutEffect(() => {
    if (mode === "edit" && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [mode]);

  const exitEdit = () => {
    setMode("display");
    setError(null);
  };

  const commit = async (submit = false) => {
    // Synchronous guard: Enter-then-blur in the same tick would otherwise
    // double-commit while the async rename is in flight.
    if (pendingRef.current) return;
    const next = value.trim();
    if (!next) {
      setError("name cannot be empty");
      inputRef.current?.select();
      return;
    }
    if (next === sourceStemRef.current) {
      exitEdit();
      if (submit) onSubmit?.();
      return;
    }
    pendingRef.current = true;
    setPending(true);
    const result = await servicesRef.current.renameNote(
      { id: tab.id, path: tab.path },
      next,
    );
    pendingRef.current = false;
    setPending(false);
    if (result.ok) {
      sourceStemRef.current = next;
      exitEdit();
      if (submit) onSubmit?.();
    } else {
      setError(result.error);
      inputRef.current?.select();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit(true);
    } else if (e.key === "Escape") {
      cancelledRef.current = true;
      exitEdit();
    } else if (e.key === "ArrowDown") {
      const property = inputRef.current
        ?.closest(".cm-scroller")
        ?.querySelector<HTMLElement>(".cm-fm-key");
      if (property) {
        e.preventDefault();
        property.focus();
      }
    }
  };

  const focusFirstProperty = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowDown") return;
    const property = e.currentTarget
      .closest(".cm-scroller")
      ?.querySelector<HTMLElement>(".cm-fm-key");
    if (property) {
      e.preventDefault();
      property.focus();
    }
  };

  const handleBlur = () => {
    // Ignore cancellation (Esc) and in-flight commits.
    if (cancelledRef.current || pendingRef.current) return;
    if (mode !== "edit") return;
    const next = value.trim();
    if (!next || next === sourceStemRef.current) {
      exitEdit();
      return;
    }
    void commit();
  };

  if (mode === "display") {
    return (
      // eslint-disable-next-line basalt/no-raw-button-in-apps -- Editor-surface chrome (exempt: CM6 inline title must stay React-free)
      <button
        type="button"
        className="block w-full cursor-text select-text border-none bg-transparent p-0 text-left"
        onClick={() => startEdit(liveStem)}
        onKeyDown={focusFirstProperty}
        onMouseDown={(e) => e.stopPropagation()}
        data-basalt-inline-title="true"
        title="Click to rename"
      >
        {liveStem}
      </button>
    );
  }

  return (
    <div className="block w-full">
      {/* eslint-disable-next-line basalt/no-raw-input-in-apps -- Editor-surface chrome (exempt: CM6 inline title must stay React-free) */}
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onMouseDown={(e) => e.stopPropagation()}
        data-basalt-inline-title="true"
        disabled={pending}
        spellCheck={spellcheck}
        aria-label="Note title"
        className="block w-full bg-transparent py-0 outline-hidden"
      />
      {error && (
        <div className="pt-1 sat-type-compact text-[var(--sat-state-danger,var(--sat-accent-primary))]">
          {error}
        </div>
      )}
    </div>
  );
}
