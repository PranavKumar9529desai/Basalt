import { defineConfig } from "vitest/config";

// Retained empty project slot so the root Vitest project list remains valid
// while the legacy @workspace/views package is absent.
export default defineConfig({
  test: {
    include: [],
  },
});
