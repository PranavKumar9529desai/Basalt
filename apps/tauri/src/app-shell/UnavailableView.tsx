interface UnavailableViewProps {
  viewType?: string;
}

export function UnavailableView({ viewType = "unknown" }: UnavailableViewProps) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-[var(--sat-text-muted)] select-none">
      <div className="text-sm font-medium text-[var(--sat-text-primary)]">
        View unavailable: {viewType}
      </div>
      <div className="mt-1 text-xs">
        The plugin or registered view for this tab is not currently available.
      </div>
    </div>
  );
}
