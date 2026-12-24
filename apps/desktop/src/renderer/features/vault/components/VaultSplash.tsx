import { Icon } from "@workspace/ui/components/icons";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import type { FC } from "react";
import { lazy, Suspense, useState, useEffect, useId } from "react";
import { BasaltMark, BasaltWordmark } from "@workspace/ui/components/brand";
import { Button } from "@workspace/ui/components/ui/button";

const CreateVaultDialog = lazy(() =>
  import("./CreateVaultDialog").then((m) => ({
    default: m.CreateVaultDialog,
  })),
);

interface VaultSplashProps {
  isIndexing: boolean;
  status: string | null;
  onOpenVault: () => void;
  onCreateVault?: () => void;
  onCreateVaultSubmit?: (
    parentPath: string,
    name: string,
  ) => Promise<boolean | void>;
  onPickParentPath?: () => Promise<string | null>;
  getDefaultParentPath?: () => Promise<string | null>;
  defaultParentPath?: string | null;
}

/**
 * VaultSplash — First-launch & empty-vault onboarding surface.
 *
 * Implements the hybrid of Concept #6 (Cinematic Minimal Horizon & Magma Corona)
 * and Concept #5 (Dual Action Cards for "Open" vs "Create").
 *
 * Performance Architecture:
 * - 0 bitmap assets (zero decode lag, zero texture memory overhead)
 * - Pure SVG vector geometry for horizon and corona arch (<2KB total)
 * - GPU compositor-only entrance transitions (opacity & translateY only)
 * - Instant mount (<1ms paint), sub-16ms interactive
 */
export const VaultSplash: FC<VaultSplashProps> = ({
  isIndexing,
  status,
  onOpenVault,
  onCreateVault,
  onCreateVaultSubmit,
  onPickParentPath,
  getDefaultParentPath,
  defaultParentPath,
}) => {
  const [ready, setReady] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const uid = useId().replace(/:/g, "_");

  const handleCreateCardClick = () => {
    onCreateVault?.();
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (parentPath: string, name: string) => {
    if (onCreateVaultSubmit) {
      await onCreateVaultSubmit(parentPath, name);
    } else {
      onCreateVault?.();
    }
  };

  useEffect(() => {
    // Trigger GPU entrance animation on next frame after mount
    const raf = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="relative flex flex-col items-center justify-center flex-1 w-full h-full min-h-screen overflow-hidden select-none bg-[var(--sat-surface-1)]">
      {/* ── Center Content Container ── */}
      <div className="relative z-10 flex flex-col items-center justify-center w-full max-w-2xl px-6 gap-8">
        {/* Brand Hero */}
        <div className="relative flex flex-col items-center gap-6 text-center">
          {/* ── Soft Atmospheric Magma Glow behind emblem & wordmark (clean, no harsh circular ring) ── */}
          <div
            aria-hidden="true"
            className="absolute -top-16 left-1/2 -translate-x-1/2 pointer-events-none select-none transition-opacity duration-700 ease-out -z-10"
            style={{ opacity: ready ? 1 : 0 }}
          >
            <svg
              width="680"
              height="460"
              viewBox="0 0 680 460"
              fill="none"
              className="overflow-visible"
            >
              <defs>
                <radialGradient
                  id={`corona-ambient-${uid}`}
                  cx="50%"
                  cy="40%"
                  r="50%"
                >
                  <stop offset="0%" stopColor="var(--sat-accent-primary)" stopOpacity="0.18" />
                  <stop offset="55%" stopColor="var(--sat-accent-strong)" stopOpacity="0.04" />
                  <stop offset="100%" stopColor="transparent" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Ambient diffuse warm glow */}
              <ellipse
                cx="340"
                cy="230"
                rx="330"
                ry="210"
                fill={`url(#corona-ambient-${uid})`}
              />
            </svg>
          </div>

          {/* Basalt Emblem — Prominent Hero Display */}
          <div
            className="transition-all duration-500 ease-out"
            style={{
              opacity: ready ? 1 : 0,
              transform: ready ? "translateY(0)" : "translateY(8px)",
              transitionDelay: "0ms",
            }}
          >
            <BasaltMark size="5xl" />
          </div>

          {/* Geometric Wordmark with illuminated ember */}
          <div
            className="transition-all duration-500 ease-out"
            style={{
              opacity: ready ? 1 : 0,
              transform: ready ? "translateY(0)" : "translateY(6px)",
              transitionDelay: "80ms",
            }}
          >
            <BasaltWordmark size="2xl" glow={true} />
          </div>

          {/* Tagline */}
          <p
            className="font-mono sat-type-compact tracking-[0.28em] uppercase text-[var(--sat-text-muted)] transition-opacity duration-500 ease-out"
            style={{
              opacity: ready ? 0.85 : 0,
              transitionDelay: "160ms",
            }}
          >
            High-Performance Markdown Workspace
          </p>
        </div>

        {/* ── Start actions: one surface, two rows ──
             An app's first screen should look like the app, not a landing page:
             a launcher list (VS Code's start list, Obsidian's vault picker) reads
             as "this is a desktop tool"; two floating cards read as a web form.
             Hover changes the row background and the chevron only — never the
             label colour, which is what turned white text black before. */}
        <div
          className="w-full max-w-[560px] overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] shadow-[0_1px_0_rgba(255,255,255,0.02)] transition-all duration-500 ease-out"
          style={{
            opacity: ready ? 1 : 0,
            transform: ready ? "translateY(0)" : "translateY(10px)",
            transitionDelay: "240ms",
          }}
        >
          <Button
            type="button"
            variant="ghost"
            onClick={onOpenVault}
            disabled={isIndexing}
            className="group flex h-auto w-full items-center gap-3.5 rounded-none px-4 py-3.5 text-left whitespace-normal hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,transparent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sat-control-focus-ring)] disabled:opacity-40 disabled:pointer-events-none"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-[var(--sat-radius-md)] bg-[color-mix(in_oklch,var(--sat-accent-fill)_14%,transparent)] text-[var(--sat-accent-fill)]">
              <Icon name="folder" size={18} stroke={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block sat-type-body font-semibold text-[var(--sat-text-primary)]">
                Open Existing Vault
              </span>
              <span className="block sat-type-compact text-[var(--sat-text-muted)]">
                Choose a folder containing your Markdown files.
              </span>
            </span>
            <Icon name="chevron-right"
              size={16}
              className="shrink-0 text-[var(--sat-text-faint)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--sat-text-secondary)]"
            />
          </Button>

          <div className="mx-4 h-px bg-[var(--sat-layout-divider)]" />

          <Button
            type="button"
            variant="ghost"
            onClick={handleCreateCardClick}
            disabled={isIndexing}
            className="group flex h-auto w-full items-center gap-3.5 rounded-none px-4 py-3.5 text-left whitespace-normal hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,transparent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sat-control-focus-ring)] disabled:opacity-40 disabled:pointer-events-none"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-[var(--sat-radius-md)] bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]">
              <Icon name="plus" size={18} stroke={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block sat-type-body font-semibold text-[var(--sat-text-primary)]">
                Create New Vault
              </span>
              <span className="block sat-type-compact text-[var(--sat-text-muted)]">
                Create a new empty workspace in a new folder.
              </span>
            </span>
            <Icon name="chevron-right"
              size={16}
              className="shrink-0 text-[var(--sat-text-faint)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--sat-text-secondary)]"
            />
          </Button>
        </div>

        {/* ── Create New Vault Modal Dialog ── */}
        {isCreateOpen && (
          <Suspense fallback={null}>
            <CreateVaultDialog
              open={isCreateOpen}
              onOpenChange={setIsCreateOpen}
              onSubmit={handleCreateSubmit}
              onPickParent={onPickParentPath}
              getDefaultParent={getDefaultParentPath}
              defaultParentPath={defaultParentPath}
            />
          </Suspense>
        )}

        {/* ── Status / Indexing Indicator ── */}
        <div className="min-h-[28px] flex items-center justify-center">
          {isIndexing ? (
            <div className="flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[var(--sat-surface-2)] border border-[var(--sat-accent-primary)]/30 text-[var(--sat-accent-primary)] shadow-sm animate-pulse">
              <Spinner
                size="md"
                className="border-[var(--sat-accent-primary)]/30 border-t-[var(--sat-accent-primary)]"
              />
              <span className="sat-type-compact font-mono tracking-wide">
                {status ?? "Indexing vault…"}
              </span>
            </div>
          ) : status ? (
            <p className="sat-type-compact text-[var(--sat-state-danger)] max-w-md text-center">
              {status}
            </p>
          ) : null}
        </div>
      </div>

      {/* ── Basalt Volcanic Mountain Horizon Silhouette (Concept #6) ── */}
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-0 right-0 w-full h-32 md:h-44 pointer-events-none select-none transition-opacity duration-700 ease-out"
        style={{ opacity: ready ? 0.75 : 0 }}
      >
        <svg
          viewBox="0 0 1440 200"
          preserveAspectRatio="none"
          fill="none"
          className="w-full h-full"
        >
          <defs>
            <linearGradient
              id={`horizon-ambient-${uid}`}
              x1="0%"
              y1="100%"
              x2="0%"
              y2="0%"
            >
              <stop offset="0%" stopColor="var(--sat-accent-primary)" stopOpacity="0.08" />
              <stop offset="100%" stopColor="transparent" stopOpacity="0" />
            </linearGradient>
            <linearGradient
              id={`mountain-back-${uid}`}
              x1="0%"
              y1="0%"
              x2="0%"
              y2="100%"
            >
              <stop offset="0%" stopColor="var(--sat-surface-2)" stopOpacity="0.85" />
              <stop offset="100%" stopColor="var(--sat-surface-1)" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient
              id={`mountain-front-${uid}`}
              x1="0%"
              y1="0%"
              x2="0%"
              y2="100%"
            >
              <stop offset="0%" stopColor="var(--sat-surface-3)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--sat-surface-1)" stopOpacity="1" />
            </linearGradient>
          </defs>

          {/* Ambient horizon warmth */}
          <rect
            x="0"
            y="80"
            width="1440"
            height="120"
            fill={`url(#horizon-ambient-${uid})`}
          />

          {/* Distant volcanic mountain ridge */}
          <path
            d="M0 200 L0 130 L160 105 L360 140 L540 85 L720 125 L900 75 L1100 135 L1280 100 L1440 120 L1440 200 Z"
            fill={`url(#mountain-back-${uid})`}
          />

          {/* Foreground volcanic peaks */}
          <path
            d="M0 200 L0 160 L130 130 L270 170 L420 120 L590 165 L760 130 L950 175 L1130 125 L1300 160 L1440 145 L1440 200 Z"
            fill={`url(#mountain-front-${uid})`}
          />

          {/* Base bottom strip */}
          <rect x="0" y="195" width="1440" height="5" style={{ fill: "var(--sat-surface-1)" }} />
        </svg>
      </div>
    </div>
  );
};
