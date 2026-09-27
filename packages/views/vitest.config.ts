import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@workspace/views",
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
