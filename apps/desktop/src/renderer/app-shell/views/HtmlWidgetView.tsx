import { useEffect, useRef, useState } from "react";

import { mintWidget } from "@workspace/platform";
import {
  getOrCreateBootTransport,
  getSharedEndpoints,
} from "../../shared/session/bootTransport";
import { basename } from "@workspace/ui";
import { AssetViewer } from "@workspace/ui/components/asset-viewer";
import { useEventListener } from "@workspace/utils/react";
import { Button } from "@workspace/ui/components/ui/button";
import { ViewHeader } from "@workspace/ui/components/view-header";
import { prefetchNote } from "../../features/editor";

/** A widget URL is minted once per tab path; `null` means the host refused. */
type MintState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "unavailable" };

type SourceState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; text: string }
  | { status: "error" };

export interface HtmlWidgetViewProps {
  /** Vault-relative path of the `.html` asset. */
  path: string;
  onOpenSystem?: () => void;
}

/**
 * Leaf for an `.html` asset: the only place a widget is mounted.
 *
 * The host mints an opaque `widget://` URL for this path and `AssetViewer`
 * renders it in a sandboxed frame. Chrome (kind, sandbox markers, source view,
 * reload) lives here because it is state; the viewer stays presentational.
 * There is deliberately no `postMessage` bridge in v1 — the frame is
 * render-only.
 */
export function HtmlWidgetView({ path, onOpenSystem }: HtmlWidgetViewProps) {
  const name = basename(path);
  const [mint, setMint] = useState<MintState>({ status: "loading" });
  const [showSource, setShowSource] = useState(false);
  const [source, setSource] = useState<SourceState>({ status: "idle" });
  const [reloadToken, setReloadToken] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const sourceButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    void mintWidget(getSharedEndpoints(), path).then((url) => {
      if (cancelled) return;
      setMint(url ? { status: "ready", url } : { status: "unavailable" });
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  const requestedSourceRef = useRef<string | null>(null);

  useEffect(() => {
    if (!showSource || requestedSourceRef.current === path) return;
    requestedSourceRef.current = path;
    setSource({ status: "loading" });
    void prefetchNote(path, getOrCreateBootTransport()).then(
      (text) => setSource({ status: "ready", text }),
      () => {
        // Allow the next toggle to retry a failed read.
        requestedSourceRef.current = null;
        setSource({ status: "error" });
      },
    );
  }, [showSource, path]);

  // Escape releases focus held on the frame element. Nothing here traps focus:
  // the frame has no negative tabindex and no key handler stops Tab. Keys typed
  // *inside* the frame's document cannot cross the sandbox boundary without a
  // bridge (v1 has none), so this handler only covers focus the host document
  // itself gave to the frame.
  useEventListener<KeyboardEvent>(window, "keydown", (event) => {
    if (event.key !== "Escape") return;
    const frame = shellRef.current?.querySelector("iframe");
    if (frame && document.activeElement === frame) {
      sourceButtonRef.current?.focus();
    }
  });

  const sourceBody =
    source.status === "ready" ? (
      // React escapes text children; the widget's markup is never parsed.
      <pre className="h-full w-full overflow-auto bg-[var(--sat-surface-1)] p-4 font-mono sat-type-label text-[var(--sat-text-primary)]">
        {source.text}
      </pre>
    ) : (
      <div className="flex h-full w-full items-center justify-center p-6 text-center sat-type-compact text-[var(--sat-text-muted)]">
        {source.status === "error" ? `Could not read ${name}` : "Loading source…"}
      </div>
    );

  return (
    <div ref={shellRef} className="flex h-full w-full flex-col">
      <ViewHeader
        title={
          <div className="flex min-w-0 items-center gap-2 sat-type-compact text-[var(--sat-text-muted)]">
            <span className="shrink-0 font-medium text-[var(--sat-text-primary)]">
              HTML
            </span>
            <span className="shrink-0">Sandboxed</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">No network</span>
          </div>
        }
        actions={
          <>
            {/* oxlint-disable-next-line basalt/no-aria-pressed-on-button -- the visible label swaps with state; a Toggle would change the accessible name (spec §6.1) */}
            <Button
              ref={sourceButtonRef}
              type="button"
              size="xs"
              variant={showSource ? "secondary" : "ghost"}
              aria-pressed={showSource}
              onClick={() => setShowSource((shown) => !shown)}
            >
              {showSource ? "Preview" : "Source"}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={showSource || mint.status !== "ready"}
              onClick={() => setReloadToken((token) => token + 1)}
            >
              Reload
            </Button>
          </>
        }
      />
      <div className="min-h-0 flex-1">
        {showSource ? (
          sourceBody
        ) : mint.status === "loading" ? (
          <div className="flex h-full w-full items-center justify-center p-6 text-center sat-type-compact text-[var(--sat-text-muted)]">
            Loading widget…
          </div>
        ) : (
          <AssetViewer
            // A new key unmounts the previous frame, which is the reload.
            key={reloadToken}
            url={null}
            kind="html"
            widgetUrl={mint.status === "ready" ? mint.url : null}
            name={name}
            onOpenSystem={onOpenSystem}
          />
        )}
      </div>
    </div>
  );
}
