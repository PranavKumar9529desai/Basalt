/**
 * Periodic notes cadence and context types (Obsidian Periodic Notes parity).
 */

export type Periodicity =
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "yearly";

export interface PeriodicConfig {
  enabled: boolean;
  folder: string;
  format: string;
  template: string;
}

export interface PeriodicContext {
  period: Periodicity;
  anchorDate: Date;
  title?: string;
  dateFormat?: string;
  timeFormat?: string;
  /** Week start day: 0 for Sunday, 1 for Monday (defaults to 1 / Monday). */
  weekStartDay?: number;
}

export interface PeriodicSettingKeys {
  enabledKey: string;
  folderKey: string;
  formatKey: string;
  templateKey: string;
}
