/**
 * Vendored React presentation primitives for the quarantined Canvas/Drawing
 * vendor islands. React stays confined to the vendor folders (ADR-0151);
 * these replace the removed first-party React adapters in `@workspace/ui`.
 * Mirrored under features/canvas and features/drawing because features may
 * not import each other; keep both copies identical.
 */
import {
  createContext,
  createElement,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ContextType,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { resolveIconName, resolveIconTarget, type IconName } from "@workspace/icons";
import { cn } from "@workspace/ui/lib/utils";
import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import type { PreviewAlign, PreviewSize, PreviewVariant } from "@workspace/ui/components/preview";

export type { PickerCandidate };
export type VendorPreviewAlign = PreviewAlign;
export type VendorPreviewVariant = PreviewVariant;
export type VendorPreviewSize = PreviewSize;

const SVG_ATTR_NAMES: Record<string, string> = {
  "text-anchor": "textAnchor",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-family": "fontFamily",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
};

function svgAttrs(attrs: Readonly<Record<string, string>>): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const [name, value] of Object.entries(attrs)) {
    mapped[SVG_ATTR_NAMES[name] ?? name] = value;
  }
  return mapped;
}

export interface VendorIconProps {
  name?: string;
  size?: number;
  stroke?: number;
  className?: string;
  fill?: string;
  focusable?: string | boolean;
  "aria-hidden"?: boolean | "true" | "false";
}

const iconCache = new Map<string, (props: VendorIconProps) => ReactNode>();

export function resolveVendorIcon(name: string | undefined): ((props: VendorIconProps) => ReactNode) | undefined {
  const target = resolveIconTarget(name);
  if (!target) return undefined;
  const key = target.name;
  let component = iconCache.get(key);
  if (!component) {
    component = function VendorResolvedIcon(props: VendorIconProps): ReactNode {
      const { size = 16, stroke = 1.75, className, fill, ...rest } = props;
      const hasStroke = target.frame.stroke !== null;
      return createElement(
        "svg",
        {
          ...rest,
          "aria-hidden": rest["aria-hidden"] ?? true,
          xmlns: "http://www.w3.org/2000/svg",
          width: size,
          height: size,
          viewBox: target.frame.viewBox,
          fill: fill ?? target.frame.fill,
          stroke: hasStroke ? (target.frame.stroke ?? undefined) : undefined,
          strokeWidth: hasStroke ? stroke : undefined,
          strokeLinecap: hasStroke ? "round" : undefined,
          strokeLinejoin: hasStroke ? "round" : undefined,
          className,
        },
        target.parts.map(([tag, attrs, text], index) =>
          createElement(tag, { key: index, ...svgAttrs(attrs) }, text),
        ),
      );
    };
    iconCache.set(key, component);
  }
  return component;
}

export function VendorIcon(props: VendorIconProps) {
  const Component = resolveVendorIcon(props.name);
  return Component ? Component(props) : null;
}

export { resolveIconName };
export type { IconName };

export const VendorButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    size?: string;
    render?: ReactNode;
  }
>(function VendorButton({ className, variant: _variant, size: _size, render, ...props }, ref) {
  if (render && !props.children) return <>{render}</>;
  return (
    <button
      ref={ref}
      type={props.type ?? "button"}
      className={cn(
        "inline-flex items-center justify-center gap-1 rounded-md border border-transparent px-2 sat-type-body transition-colors disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});

export const VendorInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function VendorInput({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          "w-full rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]",
          className,
        )}
        {...props}
      />
    );
  },
);

export const VendorTextarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function VendorTextarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        "w-full resize-none rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-3 monospace sat-type-body text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]",
        className,
      )}
      {...props}
    />
  );
});

export function VendorTooltip({ children }: { children?: ReactNode }) {
  return <span className="group relative inline-flex">{children}</span>;
}

export function VendorTooltipTrigger({
  render,
  children,
}: {
  render?: ReactNode;
  children?: ReactNode;
}) {
  return <>{render ?? children}</>;
}

export function VendorTooltipContent({
  children,
  className,
  side = "bottom",
  sideOffset = 4,
}: {
  children?: ReactNode;
  side?: string;
  sideOffset?: number;
  className?: string;
}) {
  const sideClass =
    side === "top"
      ? "bottom-full left-1/2 -translate-x-1/2"
      : side === "left"
        ? "right-full top-1/2 -translate-y-1/2"
        : side === "right"
          ? "left-full top-1/2 -translate-y-1/2"
          : "top-full left-1/2 -translate-x-1/2";
  const offsetStyle =
    side === "top"
      ? { marginBottom: sideOffset }
      : side === "left"
        ? { marginRight: sideOffset }
        : side === "right"
          ? { marginLeft: sideOffset }
          : { marginTop: sideOffset };
  return (
    <span
      role="tooltip"
      style={offsetStyle}
      className={cn(
        "pointer-events-none absolute z-[1100] w-max max-w-[300px] whitespace-nowrap rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] px-2.5 py-1.5 sat-type-compact leading-normal text-[var(--sat-text-primary)] opacity-0 shadow-[var(--sat-shadow-md)] transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
        sideClass,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function VendorHighlightedText({
  text,
  query,
}: {
  text: string;
  query: string;
}) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const lowerText = text.toLowerCase();
  const lowerQuery = q.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let index = 0;
  while (cursor < text.length) {
    const hit = lowerText.indexOf(lowerQuery, cursor);
    if (hit < 0) {
      parts.push(text.slice(cursor));
      break;
    }
    if (hit > cursor) parts.push(text.slice(cursor, hit));
    parts.push(
      <mark key={`h-${index++}`} className="bg-transparent font-semibold text-[var(--sat-accent-primary)]">
        {text.slice(hit, hit + q.length)}
      </mark>,
    );
    cursor = hit + q.length;
  }
  return <>{parts}</>;
}

interface MenuContextValue {
  open: boolean;
  close: () => void;
}
const MenuContext = createContext<MenuContextValue>({ open: true, close: () => {} });

export function VendorContextMenu({
  open,
  onOpenChange,
  children,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  const value = useMemo(
    () => ({ open: open ?? true, close: () => onOpenChange?.(false) }),
    [open, onOpenChange],
  );
  return <MenuContext.Provider value={value}>{children}</MenuContext.Provider>;
}

export function VendorContextMenuContent({
  anchor,
  children,
  className,
}: {
  anchor?: { getBoundingClientRect: () => DOMRect } | null;
  children?: ReactNode;
  className?: string;
}) {
  const ctx = useContext(MenuContext);
  const { open, close } = ctx;
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let closed = false;
    const closeOnce = () => {
      if (closed) return;
      closed = true;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeOnce();
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      closeOnce();
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("mousedown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onPointerDown, true);
    };
  }, [open, close]);
  if (!open) return null;
  const rect = anchor?.getBoundingClientRect();
  return (
    <div
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      className={cn(
        "fixed z-[1000] min-w-[180px] rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-lg",
        className,
      )}
      style={{ left: rect?.left ?? 0, top: rect?.top ?? 0 }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        ctx.close();
      }}
    >
      {children}
    </div>
  );
}

export function VendorContextMenuItem({
  children,
  onClick,
  className,
}: {
  children?: ReactNode;
  onClick?: () => void;
  variant?: string;
  className?: string;
}) {
  const ctx = useContext(MenuContext);
  return (
    <button
      type="button"
      role="menuitem"
      className={cn(
        "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left sat-type-body text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)]",
        className,
      )}
      onClick={() => {
        onClick?.();
        ctx.close();
      }}
    >
      {children}
    </button>
  );
}

export function VendorContextMenuSeparator() {
  return <hr className="my-1 border-[var(--sat-layout-border)]" />;
}

export interface VendorPickerSource {
  query: (text: string) => Promise<PickerCandidate[]>;
  placeholder?: string;
  emptyLabel?: string;
  idPrefix?: string;
  kinds?: readonly string[];
  kind?: string;
  onKindChange?: (value: string) => void;
}

export function VendorFilePicker({
  open,
  source,
  onClose,
  onConfirm,
}: {
  open: boolean;
  source: VendorPickerSource;
  onClose: () => void;
  onConfirm: (candidate: PickerCandidate) => void;
}) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<PickerCandidate[]>([]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void source.query(text).then((next) => {
      if (!cancelled) setItems(next);
    }).catch(() => {
      if (!cancelled) setItems([]);
    });
    return () => {
      cancelled = true;
    };
  }, [open, text, source]);
  if (!open) return null;
  return (
    <dialog
      open
      aria-label={source.placeholder ?? "Select item"}
      className="pointer-events-auto flex max-h-[70vh] w-[420px] flex-col gap-2 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-2 shadow-xl"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      tabIndex={-1}
    >
      <div className="flex items-center gap-2">
        <VendorInput
          autoFocus
          value={text}
          placeholder={source.placeholder}
          onChange={(event) => setText(event.target.value)}
        />
        <VendorButton onClick={onClose}>Close</VendorButton>
      </div>
      {source.kinds && (
        <div className="flex flex-wrap gap-1">
          {source.kinds.map((kind) => (
            <VendorButton
              key={kind}
              variant={kind === source.kind ? "default" : "ghost"}
              onClick={() => source.onKindChange?.(kind)}
            >
              {kind}
            </VendorButton>
          ))}
        </div>
      )}
      <div className="max-h-[50vh] overflow-auto">
        {items.length === 0 ? (
          <div className="p-2 sat-type-compact text-[var(--sat-text-muted)]">
            {source.emptyLabel ?? "No results"}
          </div>
        ) : (
          items.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              className="flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-[var(--sat-wash-hover)]"
              onClick={() => {
                onConfirm(candidate);
                onClose();
              }}
            >
              <span className="sat-type-body text-[var(--sat-text-primary)]">{candidate.title}</span>
              {candidate.subtitle && (
                <span className="sat-type-compact text-[var(--sat-text-muted)]">{candidate.subtitle}</span>
              )}
            </button>
          ))
        )}
      </div>
    </dialog>
  );
}

export function VendorPreviewFrame({
  fit,
  variant = "compact",
  align,
  padding,
  className,
  children,
}: {
  fit?: string;
  variant?: PreviewVariant;
  align?: PreviewAlign;
  padding?: string;
  virtualWidth?: number;
  widthHint?: number;
  maxUpscale?: number;
  intrinsicSize?: PreviewSize | null;
  className?: string;
  children: ReactNode | ((size: PreviewSize | null) => ReactNode);
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<PreviewSize | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const content = typeof children === "function" ? children(size) : children;
  const style: CSSProperties = {
    alignItems: align === "top" ? "flex-start" : "center",
    justifyContent: "center",
  };
  return (
    <div
      ref={ref}
      data-preview-frame={fit ?? variant}
      className={cn("flex h-full w-full overflow-hidden", padding === "compact" && "p-2", className)}
      style={style}
    >
      {content}
    </div>
  );
}

export type VendorMenuContext = ContextType<typeof MenuContext>;
