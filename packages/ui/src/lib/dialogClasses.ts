/** Base chrome classes shared by the Dialog adapter and imperative prompts. */
export const DIALOG_OVERLAY_CLASS =
  "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:fill-mode-both bg-[var(--sat-overlay-scrim)] backdrop-blur-[2px] duration-100 fixed inset-0 isolate";

export const DIALOG_CONTENT_CLASS =
  "bg-[var(--sat-editor-popover-bg)] data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-closed:fill-mode-both grid max-h-[85vh] max-w-[calc(100%-2rem)] gap-4 overflow-auto rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] p-4 sat-type-body shadow-[var(--sat-shadow-lg)] duration-100 sm:max-w-[560px] fixed top-1/2 left-1/2 w-full -translate-x-1/2 -translate-y-1/2 outline-hidden";
