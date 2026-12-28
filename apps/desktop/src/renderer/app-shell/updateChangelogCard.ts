import type { AppUpdateSnapshot } from "@workspace/platform";
import {
  mountVanillaButton,
  mountVanillaProgress,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaProgress,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  clampProgress,
  DisposableStore,
  formatVersion,
  safeHttpUrl,
} from "@workspace/utils/pure";

const PLACEHOLDER_NOTES =
  /^(?:no (?:release )?notes(?: available)?|n\/a|none|tbd|todo|coming soon|placeholder)\.?$/i;
const PRIMARY_BUTTON_CLASS =
  "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-transparent bg-[var(--sat-accent-primary)] px-3 sat-type-compact font-medium text-[var(--sat-text-on-accent)] transition-colors hover:bg-[var(--sat-accent-strong)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sat-control-focus-ring)] disabled:cursor-default disabled:opacity-60";
const LINK_CLASS =
  "sat-type-compact text-[var(--sat-text-secondary)] underline decoration-[var(--sat-layout-border)] underline-offset-2 transition-colors hover:text-[var(--sat-text-primary)] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sat-control-focus-ring)]";

export interface UpdateCardActions {
  readonly now: () => number;
  readonly openUrl: (url: string) => void;
  readonly runPrimary: () => void;
}

export interface UpdateCardHandle {
  sync(snapshot: AppUpdateSnapshot): void;
  dispose(): void;
}

interface CardRefs {
  releaseKey: string;
  errorEl: HTMLElement;
  progressHost: HTMLElement;
  progress: VanillaProgress;
  progressLabel: HTMLElement;
  primaryButton: VanillaControl<VanillaButtonOptions>;
}

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
});

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, raw: string) => {
    const key = raw.toLowerCase();
    if (key in NAMED_HTML_ENTITIES) return NAMED_HTML_ENTITIES[key];
    if (key.startsWith("#")) {
      const code =
        key.startsWith("#x")
          ? Number.parseInt(key.slice(2), 16)
          : Number.parseInt(key.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return match;
  });
}

/**
 * Normalize HTML or Markdown release bodies into plain lines for `textContent`:
 * strips tags and script/style content and keeps list items and headings.
 */
export function normalizeReleaseNotesText(notes: string): string {
  let text = notes.replace(/\r\n?/g, "\n");
  text = text.replace(/<!--[\s\S]*?-->/g, "");
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<hr\b[^>]*>/gi, "\n");
  text = text.replace(/<li\b[^>]*>/gi, "\n- ");
  text = text.replace(/<\/li\s*>/gi, "\n");
  text = text.replace(/<\/?(?:ul|ol)\b[^>]*>/gi, "\n");
  text = text.replace(/<h([1-6])\b[^>]*>/gi, (_match, level: string) => {
    const depth = Number(level) <= 2 ? 2 : 3;
    return `\n${"#".repeat(depth)} `;
  });
  text = text.replace(/<\/h[1-6]\s*>/gi, "\n");
  text = text.replace(
    /<\/?(?:p|div|section|article|header|footer|tr|table|blockquote)\b[^>]*>/gi,
    "\n",
  );
  text = text.replace(/<[^>]+>/g, "");
  text = decodeHtmlEntities(text);
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

export function formatRelativeReleaseDate(
  releaseDate: string | null | undefined,
  nowMs: number,
): string | null {
  if (!releaseDate) return null;
  const timestamp = Date.parse(releaseDate);
  if (!Number.isFinite(timestamp)) return null;
  const diffMs = timestamp - nowMs;
  const future = diffMs > 0;
  const abs = Math.abs(diffMs);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const pick = (value: number, unit: string): string => {
    const rounded = Math.round(value);
    const label = `${rounded} ${unit}${rounded === 1 ? "" : "s"}`;
    return future ? `in ${label}` : `${label} ago`;
  };
  if (abs < minute) return future ? "in a moment" : "just now";
  if (abs < hour) return pick(abs / minute, "minute");
  if (abs < day) return pick(abs / hour, "hour");
  if (abs < 30 * day) return pick(abs / day, "day");
  if (abs < 365 * day) return pick(abs / (30 * day), "month");
  return pick(abs / (365 * day), "year");
}

export function isPlaceholderReleaseNotes(
  notes: string | null | undefined,
): boolean {
  const raw = normalizeReleaseNotesText(notes ?? "");
  if (!raw) return true;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s#>*\-\d.]+/, "").trim())
    .filter(Boolean);
  if (lines.length === 0) return true;
  return lines.every((line) => PLACEHOLDER_NOTES.test(line));
}

export function renderReleaseNotes(notes: string, container: HTMLElement): void {
  container.replaceChildren();
  let list: HTMLUListElement | null = null;
  for (const rawLine of normalizeReleaseNotesText(notes).split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      list = null;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      list = null;
      const tag = heading[1].length <= 2 ? "h4" : "h5";
      const element = document.createElement(tag);
      element.className =
        "sat-type-compact font-semibold text-[var(--sat-text-primary)]";
      element.textContent = heading[2].trim();
      container.appendChild(element);
      continue;
    }
    const bullet = /^(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    if (bullet) {
      if (!list) {
        list = document.createElement("ul");
        list.className = "ml-4 flex list-disc flex-col gap-1";
        container.appendChild(list);
      }
      const item = document.createElement("li");
      item.className = "sat-type-compact leading-snug";
      item.textContent = bullet[1].trim();
      list.appendChild(item);
      continue;
    }
    list = null;
    const paragraph = document.createElement("p");
    paragraph.className = "sat-type-compact leading-snug";
    paragraph.textContent = line;
    container.appendChild(paragraph);
  }
}

function releaseKeyOf(snapshot: AppUpdateSnapshot): string {
  return [
    snapshot.availableVersion ?? "",
    snapshot.releaseDate ?? "",
    snapshot.releaseNotes ?? "",
    snapshot.releaseUrl ?? "",
  ].join("\u0000");
}

function primaryLabel(snapshot: AppUpdateSnapshot): string {
  if (snapshot.status === "downloading") return "Downloading…";
  if (!snapshot.canAutoInstall) return "Download release";
  if (snapshot.status === "downloaded") return "Restart to update";
  if (snapshot.status === "error") {
    return snapshot.availableVersion ? "Retry download" : "Retry";
  }
  return "Download update";
}

export function mountUpdateCard(
  content: HTMLDivElement,
  initial: AppUpdateSnapshot,
  actions: UpdateCardActions,
): UpdateCardHandle {
  let store = new DisposableStore();
  let refs: CardRefs | null = null;
  let destroyed = false;

  const sync = (snapshot: AppUpdateSnapshot) => {
    if (destroyed) return;
    if (!refs || refs.releaseKey !== releaseKeyOf(snapshot)) {
      build(snapshot);
      return;
    }
    const errorEl = refs.errorEl;
    errorEl.textContent = snapshot.error ?? "";
    errorEl.hidden = !snapshot.error;

    const percent = Math.round(clampProgress(snapshot.progress));
    const downloading = snapshot.status === "downloading";
    refs.progressHost.hidden = !downloading;
    if (downloading) {
      refs.progress.update({ value: clampProgress(snapshot.progress) });
      refs.progressLabel.textContent = `${percent}%`;
    }

    const label = primaryLabel(snapshot);
    refs.primaryButton.update({
      ariaLabel: label,
      disabled: downloading,
      className: PRIMARY_BUTTON_CLASS,
    });
    refs.primaryButton.element.textContent = label;
    refs.primaryButton.element.hidden = downloading;
  };

  const build = (snapshot: AppUpdateSnapshot) => {
    store.dispose();
    store = new DisposableStore();
    content.replaceChildren();
    content.setAttribute("data-basalt-update-card", "");
    content.setAttribute(
      "aria-label",
      `Basalt update ${formatVersion(snapshot.availableVersion)}`,
    );

    const header = document.createElement("div");
    header.className = "flex items-baseline justify-between gap-2";
    const versionEl = document.createElement("div");
    versionEl.setAttribute("data-basalt-update-version", "");
    versionEl.className =
      "sat-type-title font-semibold tabular-nums text-[var(--sat-text-primary)]";
    versionEl.textContent = `Basalt ${formatVersion(snapshot.availableVersion)}`;
    const dateText = formatRelativeReleaseDate(snapshot.releaseDate, actions.now());
    const dateEl = document.createElement("div");
    dateEl.setAttribute("data-basalt-update-date", "");
    dateEl.className =
      "sat-type-compact tabular-nums text-[var(--sat-text-muted)]";
    dateEl.textContent = dateText ?? "";
    if (!dateText) dateEl.hidden = true;
    header.append(versionEl, dateEl);
    content.appendChild(header);

    if (
      !isPlaceholderReleaseNotes(snapshot.releaseNotes) &&
      snapshot.releaseNotes
    ) {
      const notesSection = document.createElement("section");
      notesSection.setAttribute("data-basalt-update-notes", "");
      notesSection.className = "flex min-h-0 flex-col gap-1.5";
      const notesHeading = document.createElement("h4");
      notesHeading.className =
        "sat-type-micro uppercase tracking-wide text-[var(--sat-text-muted)]";
      notesHeading.textContent = "What's changed";
      const notesBody = document.createElement("div");
      notesBody.setAttribute("data-basalt-update-notes-body", "");
      notesBody.className =
        "flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-[6px] pr-1 text-[var(--sat-text-secondary)]";
      renderReleaseNotes(snapshot.releaseNotes, notesBody);
      notesSection.append(notesHeading, notesBody);
      content.appendChild(notesSection);
    }

    const errorEl = document.createElement("p");
    errorEl.setAttribute("data-basalt-update-error", "");
    errorEl.setAttribute("role", "alert");
    errorEl.className =
      "sat-type-compact leading-snug text-[var(--sat-accent-red)]";
    errorEl.hidden = true;
    content.appendChild(errorEl);

    const actionsRow = document.createElement("div");
    actionsRow.className = "flex items-center justify-between gap-2 pt-0.5";

    const releaseUrl = safeHttpUrl(snapshot.releaseUrl);
    if (releaseUrl) {
      const link = document.createElement("a");
      link.setAttribute("data-basalt-update-github-link", "");
      link.className = LINK_CLASS;
      link.href = releaseUrl;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = "View on GitHub";
      store.addEventListener(link, "click", (event) => {
        event.preventDefault();
        actions.openUrl(releaseUrl);
      });
      actionsRow.appendChild(link);
    } else {
      actionsRow.appendChild(document.createElement("span"));
    }

    const primaryButton = mountVanillaButton({
      type: "button",
      ariaLabel: primaryLabel(snapshot),
      className: PRIMARY_BUTTON_CLASS,
      attributes: { "data-basalt-update-primary": "" },
      onClick: () => actions.runPrimary(),
    });
    primaryButton.element.textContent = primaryLabel(snapshot);
    actionsRow.appendChild(primaryButton.element);
    content.appendChild(actionsRow);

    const progressHost = document.createElement("div");
    progressHost.setAttribute("data-basalt-update-progress-host", "");
    progressHost.className = "flex flex-col gap-1.5";
    progressHost.hidden = true;
    const progressRow = document.createElement("div");
    progressRow.className = "flex items-center justify-between gap-2";
    const progressTitle = document.createElement("span");
    progressTitle.className =
      "sat-type-compact text-[var(--sat-text-secondary)]";
    progressTitle.textContent = "Downloading update";
    const progressLabel = document.createElement("span");
    progressLabel.setAttribute("data-basalt-update-percent", "");
    progressLabel.className =
      "sat-type-compact tabular-nums text-[var(--sat-text-muted)]";
    progressLabel.textContent = "0%";
    progressRow.append(progressTitle, progressLabel);
    const progress = mountVanillaProgress({
      value: 0,
      min: 0,
      max: 100,
      ariaLabel: "Update download progress",
      className: "flex w-full flex-col gap-1",
      trackClassName:
        "h-1.5 w-full overflow-hidden rounded-[6px] bg-[var(--sat-surface-3)]",
      indicatorClassName:
        "h-full rounded-[6px] bg-[var(--sat-accent-primary)] transition-[width] duration-150 ease-out motion-reduce:transition-none",
      attributes: { "data-basalt-update-progress": "" },
    });
    progressHost.append(progressRow, progress.element);
    content.appendChild(progressHost);
    store.add(() => progress.destroy());
    store.add(() => primaryButton.destroy());

    refs = {
      releaseKey: releaseKeyOf(snapshot),
      errorEl,
      progressHost,
      progress,
      progressLabel,
      primaryButton,
    };
    sync(snapshot);
  };

  sync(initial);

  return {
    sync,
    dispose() {
      if (destroyed) return;
      destroyed = true;
      store.dispose();
      refs = null;
      content.replaceChildren();
    },
  };
}
