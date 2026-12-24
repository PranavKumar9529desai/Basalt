import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@workspace/app-api",
    environment: "node",
    include: ["src/**/*.test.ts"],
    maxWorkers: 4,
  },
});
