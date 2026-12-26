import type { SettingItemSpec } from "../../types";

export const GENERAL_SPECS: readonly SettingItemSpec[] = Object.freeze([
  {
    key: "autoUpdates",
    name: "Automatic updates",
    description: "Turn this off to prevent the app from checking for updates.",
    type: "toggle",
    keywords: ["update", "autoupdate", "check"],
  },
  {
    key: "earlyAccess",
    name: "Receive early access versions",
    description: "Auto-update to the latest early access version.",
    type: "toggle",
    keywords: ["beta", "update"],
  },
  {
    key: "language",
    name: "Language",
    description: "Change the display language.",
    type: "dropdown",
    options: [{ label: "English", value: "en" }],
  },
  {
    key: "enabledPlugins",
    name: "Core plugin enabled state",
    description:
      "Per-core-plugin enabled flags. Managed from the Core plugins manager.",
    type: "text",
    hidden: true,
    keywords: ["plugin", "core", "enable", "disable"],
  },
]);
