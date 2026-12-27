import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://basalt-web.pages.dev",
  output: "static",
  vite: {
    server: {
      fs: {
        allow: ["../.."],
      },
    },
  },
});
