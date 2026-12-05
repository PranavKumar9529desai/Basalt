import { Icon } from "@workspace/ui/components/icons";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { PreviewAlign, PreviewVariant } from "@workspace/views";
import type {
  CanvasPreviewCard,
  CanvasPreviewFileCard,
  CanvasPreviewLinkCard,
  CanvasPreviewScene,
  CanvasPreviewTextCard,
  CanvasTextLine,
} from "../lib/preview-scene";

export interface CanvasPreviewStageProps {
  scene: CanvasPreviewScene;
  resolveAsset?: (target: string) => string | null;
  noteLinesByFile?: Record<string, CanvasTextLine[]>;
  query?: string;
  variant?: PreviewVariant;
  align?: PreviewAlign;
}

function TextLinesView({
  lines,
  query,
}: {
  lines: CanvasTextLine[];
  query: string;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-2.5">
      {lines.map((line, index) => {
        const content = query ? (
          <HighlightedText text={line.text} query={query} />
        ) : (
          line.text
        );

        if (line.kind === "heading") {
          return (
            <div
              key={index}
              className="truncate sat-type-body font-semibold text-[var(--sat-text-primary)]"
            >
              {content}
            </div>
          );
        }

        if (line.kind === "task") {
          return (
            <div
              key={index}
              className="flex items-start gap-1.5 sat-type-label text-[var(--sat-text-secondary)]"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 flex h-3 w-3 shrink-0 items-center justify-center rounded-[3px] border",
                  line.checked
                    ? "border-transparent bg-[var(--sat-accent-fill)] text-[var(--sat-text-inverse)]"
                    : "border-[var(--sat-layout-border)]",
                )}
              >
                {line.checked && <Icon name="check" className="h-2 w-2" />}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  line.checked && "line-through opacity-70",
                )}
              >
                {content}
              </span>
            </div>
          );
        }

        if (line.kind === "bullet") {
          return (
            <div
              key={index}
              className="flex items-start gap-1.5 sat-type-label text-[var(--sat-text-secondary)]"
            >
              <span
                aria-hidden="true"
                className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--sat-text-muted)]"
              />
              <span className="min-w-0 flex-1 truncate">{content}</span>
            </div>
          );
        }

        if (line.kind === "quote") {
          return (
            <div
              key={index}
              className="truncate border-l-2 border-[var(--sat-accent-fill)]/50 pl-2 sat-type-label italic text-[var(--sat-text-secondary)]"
            >
              {content}
            </div>
          );
        }

        return (
          <p
            key={index}
            className="truncate sat-type-label text-[var(--sat-text-secondary)]"
          >
            {content}
          </p>
        );
      })}
    </div>
  );
}

function TextCardBody({
  card,
  query,
}: {
  card: CanvasPreviewTextCard;
  query: string;
}) {
  if (card.lines.length === 0) {
    return (
      <div className="flex flex-col gap-1.5 p-2.5 opacity-40">
        <div className="h-2.5 w-3/4 rounded-sm bg-[var(--sat-surface-3)]" />
        <div className="h-2 w-full rounded-sm bg-[var(--sat-surface-2)]" />
      </div>
    );
  }

  return <TextLinesView lines={card.lines} query={query} />;
}

function FileCardBody({
  card,
  imageUrl,
  noteLines,
  simplified,
  query,
}: {
  card: CanvasPreviewFileCard;
  imageUrl: string | null;
  noteLines: CanvasTextLine[] | undefined;
  simplified: boolean;
  query: string;
}) {
  const iconName = card.mediaKind === "image" ? "photo" : "file-text";

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 py-1.5">
        <Icon
          name={iconName}
          className="h-3.5 w-3.5 shrink-0 text-[var(--sat-text-muted)]"
        />
        <span className="min-w-0 flex-1 truncate sat-type-label font-medium text-[var(--sat-text-primary)]">
          {query ? <HighlightedText text={card.stem} query={query} /> : card.stem}
        </span>
        {card.subpath && (
          <span className="shrink-0 truncate rounded bg-[var(--sat-surface-3)] px-1 py-px sat-type-micro text-[var(--sat-text-muted)]">
            {card.subpath}
          </span>
        )}
      </div>

      {!simplified && imageUrl ? (
        <div className="min-h-0 flex-1 overflow-hidden bg-[var(--sat-surface-2)]">
          <img
            src={imageUrl}
            alt={card.stem}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </div>
      ) : !simplified && noteLines && noteLines.length > 0 ? (
        <TextLinesView lines={noteLines} query={query} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-2.5">
          <div className="h-2 w-4/5 rounded-sm bg-[var(--sat-surface-3)]" />
          <div className="h-2 w-full rounded-sm bg-[var(--sat-surface-2)]" />
          <div className="h-2 w-2/3 rounded-sm bg-[var(--sat-surface-2)]" />
        </div>
      )}
    </div>
  );
}

function LinkCardBody({
  card,
  simplified,
  query,
}: {
  card: CanvasPreviewLinkCard;
  simplified: boolean;
  query: string;
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 py-1.5">
        <Icon
          name="link"
          className="h-3.5 w-3.5 shrink-0 text-[var(--sat-accent-primary)]"
        />
        <span className="min-w-0 flex-1 truncate sat-type-label font-medium text-[var(--sat-text-primary)]">
          {query ? (
            <HighlightedText text={card.domain} query={query} />
          ) : (
            card.domain
          )}
        </span>
      </div>
      {!simplified && (
        <div className="flex min-h-0 flex-1 flex-col justify-between p-2.5">
          <span className="truncate sat-type-micro text-[var(--sat-text-muted)]">
            {card.path || card.url}
          </span>
          <div className="h-2 w-1/2 rounded-sm bg-[var(--sat-surface-2)]" />
        </div>
      )}
    </div>
  );
}

function renderCardContent(
  card: CanvasPreviewCard,
  scene: CanvasPreviewScene,
  resolveAsset: ((target: string) => string | null) | undefined,
  noteLinesByFile: Record<string, CanvasTextLine[]> | undefined,
  query: string,
) {
  switch (card.kind) {
    case "text":
      return <TextCardBody card={card} query={query} />;
    case "file": {
      const imageUrl =
        !scene.simplified && card.mediaKind === "image"
          ? (resolveAsset?.(card.file) ?? null)
          : null;
      return (
        <FileCardBody
          card={card}
          imageUrl={imageUrl}
          noteLines={noteLinesByFile?.[card.file]}
          simplified={scene.simplified}
          query={query}
        />
      );
    }
    case "link":
      return (
        <LinkCardBody
          card={card}
          simplified={scene.simplified}
          query={query}
        />
      );
  }
}

/**
 * Presentational canvas preview stage: dot-grid backdrop, scaled document
 * plane, group containers with top-left label tabs, SVG edges with markers
 * and label pills, and read-only HTML cards.
 */
export function CanvasPreviewStage({
  scene,
  resolveAsset,
  noteLinesByFile,
  query = "",
  variant = "full",
  align = "center",
}: CanvasPreviewStageProps) {
  const { minX, minY, width, height } = scene.bounds;
  const scaledWidth = Math.max(1, scene.bounds.width * scene.scale);
  const scaledHeight = Math.max(1, scene.bounds.height * scene.scale);

  return (
    <div
      data-canvas-preview-stage={variant}
      data-canvas-simplified={scene.simplified ? "true" : "false"}
      className={cn(
        "flex h-full w-full overflow-hidden rounded",
        variant === "compact" ? "bg-transparent" : "bg-[var(--sat-surface-1)]",
        align === "top" ? "items-start justify-center" : "items-center justify-center",
      )}
      style={{
        backgroundImage:
          "radial-gradient(var(--sat-layout-border) 1px, transparent 1px)",
        backgroundSize: variant === "compact" ? "12px 12px" : "16px 16px",
      }}
    >
      <div
        className="relative shrink-0 overflow-visible"
        style={{ width: scaledWidth, height: scaledHeight }}
      >
        <div
          className="pointer-events-none relative select-none"
          style={{
            width,
            height,
            transform: `scale(${scene.scale})`,
            transformOrigin: "top left",
          }}
        >
          {/* Groups behind edges and cards */}
          {scene.groups.map((group) => (
            <div
              key={group.id}
              data-canvas-node-type="group"
              className={cn(
                "absolute rounded-xl border-2",
                group.focused && "ring-4 ring-[var(--sat-accent-fill)]/35",
              )}
              style={{
                left: group.x - minX,
                top: group.y - minY,
                width: group.width,
                height: group.height,
                borderColor: group.borderColor,
                backgroundColor: `color-mix(in srgb, ${group.borderColor} 10%, transparent)`,
              }}
            >
              {group.label && (
                <div className="absolute left-0 top-0 -translate-y-full px-1 pb-1">
                  <span
                    className="inline-block rounded-t-md px-2 py-0.5 sat-type-body font-medium text-[var(--sat-text-primary)]"
                    style={{ backgroundColor: group.borderColor }}
                  >
                    {query ? (
                      <HighlightedText text={group.label} query={query} />
                    ) : (
                      group.label
                    )}
                  </span>
                </div>
              )}
            </div>
          ))}

          {/* Edges */}
          <svg
            aria-label={`Canvas diagram: ${scene.cardsCount} ${
              scene.cardsCount === 1 ? "card" : "cards"
            }, ${scene.connectionsCount} ${
              scene.connectionsCount === 1 ? "connection" : "connections"
            }`}
            width={width}
            height={height}
            viewBox={`${minX} ${minY} ${width} ${height}`}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            <defs>
              {scene.markers.map((marker) => (
                <marker
                  key={marker.id}
                  id={marker.id}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="4"
                  markerHeight="4"
                  markerUnits="strokeWidth"
                  orient="auto-start-reverse"
                >
                  <path
                    d="M0,0 L10,5 L0,10 z"
                    style={{ fill: marker.color }}
                  />
                </marker>
              ))}
            </defs>
            {scene.edges.map((edge) => (
              <path
                key={edge.id}
                d={edge.d}
                markerStart={
                  edge.fromMarkerId ? `url(#${edge.fromMarkerId})` : undefined
                }
                markerEnd={
                  edge.toMarkerId ? `url(#${edge.toMarkerId})` : undefined
                }
                style={{
                  fill: "none",
                  stroke: edge.stroke,
                  strokeWidth: edge.strokeWidth,
                }}
              />
            ))}
          </svg>

          {/* Cards */}
          {scene.cards.map((card) => (
            <div
              key={card.id}
              data-canvas-node-type={card.kind}
              data-canvas-focused={card.focused ? "true" : undefined}
              className={cn(
                "absolute overflow-hidden rounded-lg border-2 bg-[var(--sat-surface-1)] shadow-sm",
                card.focused && "ring-4 ring-[var(--sat-accent-fill)]/35",
              )}
              style={{
                left: card.x - minX,
                top: card.y - minY,
                width: card.width,
                height: card.height,
                borderColor: card.focused
                  ? "var(--sat-accent-fill)"
                  : card.borderColor,
              }}
            >
              {renderCardContent(card, scene, resolveAsset, noteLinesByFile, query)}
            </div>
          ))}

          {/* Edge label pills above cards */}
          {scene.edges.map(
            (edge) =>
              edge.label && (
                <div
                  key={`${edge.id}-label`}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro text-[var(--sat-text-secondary)] shadow-sm"
                  style={{
                    left: edge.labelX - minX,
                    top: edge.labelY - minY,
                  }}
                >
                  {query ? (
                    <HighlightedText text={edge.label} query={query} />
                  ) : (
                    edge.label
                  )}
                </div>
              ),
          )}
        </div>
      </div>
    </div>
  );
}
