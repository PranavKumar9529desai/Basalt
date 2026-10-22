import { mergeSettings } from "../../features/settings";
import type { AppliedSettingsReport } from "../../features/onboarding/types";

export function mergeImportedSettings(report: AppliedSettingsReport) {
  mergeSettings(report.applied);
}
