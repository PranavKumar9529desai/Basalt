// Lazy UI entry for the onboarding feature.
export { ObsidianImportPrompt } from "./components/ObsidianImportPrompt";

export type { ObsidianImportStatus } from "./types";

// TEMPORARY (until T14): pre-existing compatibility imports from the legacy
// store facade. Runtime API lives only in `./runtime`.
export { requestObsidianImport, useOnboardingStore } from "./store";
