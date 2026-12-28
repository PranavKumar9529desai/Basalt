import type { SettingItemSpec } from "../../types";

export const AUTO_CHECK_UPDATES_SPEC: SettingItemSpec = Object.freeze({
  key: "autoCheckUpdates",
  name: "Check for updates automatically",
  description:
    "Check GitHub Releases for new Basalt versions in the background after startup.",
  type: "toggle",
  hidden: true,
  keywords: ["update", "updates", "auto", "check"],
});

export const GENERAL_SPECS: readonly SettingItemSpec[] = Object.freeze([
  {
    key: "autoUpdates",
    name: "Automatic updates",
    description: "Turn this off to prevent the app from checking for updates.",
    type: "toggle",
    keywords: ["update", "autoupdate", "check"],
  },
  AUTO_CHECK_UPDATES_SPEC,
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
    key: "gpuPreference",
    name: "Graphics acceleration",
    description:
      'Which GPU Chromium renders with. macOS honours "Prefer discrete GPU" directly; Windows and Linux choose per app/system (Windows: Settings → Display → Graphics) because Chromium has no supported per-app override there. Takes effect after a restart.',
    type: "dropdown",
    options: [
      { label: "Automatic", value: "auto" },
      { label: "Prefer discrete GPU", value: "discrete" },
    ],
    keywords: [
      "gpu",
      "graphics",
      "acceleration",
      "nvidia",
      "performance",
      "webgl",
    ],
  },
]);
