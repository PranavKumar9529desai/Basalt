export interface SearchHeaderShell {
  readonly headerOuter: HTMLDivElement;
  readonly headerLeft: HTMLDivElement;
  readonly headerRight: HTMLDivElement;
  readonly summaryEl: HTMLSpanElement;
}

export function createSearchHeaderShell(): SearchHeaderShell {
  const headerOuter = document.createElement("div");
  headerOuter.className =
    "flex items-center border-b border-[var(--sat-layout-divider)] pr-3";
  const headerLeft = document.createElement("div");
  headerLeft.className = "min-w-0 flex-1";
  const headerRight = document.createElement("div");
  headerRight.className = "flex shrink-0 items-center gap-2";
  headerOuter.append(headerLeft, headerRight);
  const summaryEl = document.createElement("span");
  summaryEl.className =
    "sat-type-micro font-mono tabular-nums text-[var(--sat-text-muted)] select-none";
  summaryEl.hidden = true;
  return { headerOuter, headerLeft, headerRight, summaryEl };
}

function createKeycap(text: string, wide = false): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `font-mono sat-type-micro bg-[var(--sat-surface-3)] ${
    wide ? "px-1.5" : "px-1"
  } py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]`;
  span.textContent = text;
  return span;
}

export function buildSearchFooter(escLabel: HTMLSpanElement): HTMLDivElement {
  const footer = document.createElement("div");
  footer.className =
    "h-9 px-5 flex items-center justify-between sat-type-label text-[var(--sat-text-muted)] select-none";
  const left = document.createElement("div");
  left.className = "flex items-center gap-4";

  const nav = document.createElement("span");
  nav.className = "flex items-center gap-1.5";
  nav.append(createKeycap("\u2191"), createKeycap("\u2193"));
  const navLabel = document.createElement("span");
  navLabel.textContent = "navigate";
  nav.appendChild(navLabel);

  const open = document.createElement("span");
  open.className = "flex items-center gap-1.5";
  open.append(createKeycap("\u21b5", true));
  const openLabel = document.createElement("span");
  openLabel.textContent = "open";
  open.appendChild(openLabel);

  const split = document.createElement("span");
  split.className = "flex items-center gap-1.5";
  split.append(createKeycap("\u2318\u21b5", true));
  const splitLabel = document.createElement("span");
  splitLabel.textContent = "open split";
  split.appendChild(splitLabel);

  left.append(nav, open, split);

  const right = document.createElement("span");
  right.className = "flex items-center gap-1.5";
  right.append(createKeycap("Esc", true), escLabel);
  footer.append(left, right);
  return footer;
}
