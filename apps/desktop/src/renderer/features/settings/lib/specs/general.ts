import type { SettingItemSpec } from "../../types";

export const GENERAL_SPECS: SettingItemSpec[] = [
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
];
