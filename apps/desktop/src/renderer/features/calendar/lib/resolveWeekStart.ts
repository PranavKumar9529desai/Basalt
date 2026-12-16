/** Week-start integer (0=Sun..6=Sat). */
export type WeekStartsOn = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Resolve the week-start integer from the user setting or the system
 * locale's first day of week (Intl.Locale#weekInfo, modern runtimes).
 * Pure helper — no cross-feature imports.
 */
export function resolveWeekStart(
  setting: string,
  localeCode: string,
): WeekStartsOn {
  if (setting !== "auto" && setting !== "") {
    const n = Number(setting);
    if (!Number.isNaN(n) && n >= 0 && n <= 6) return n as WeekStartsOn;
  }
  try {
    type WeekInfoLocale = Intl.Locale & { weekInfo?: { firstDay: number } };
    const info = (new Intl.Locale(localeCode ?? "en") as WeekInfoLocale)
      .weekInfo;
    return info ? ((info.firstDay % 7) as WeekStartsOn) : 1;
  } catch {
    return 1;
  }
}
