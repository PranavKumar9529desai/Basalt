import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig } from "vite";

// Self-contained leaf renderer: one inlined `dist/index.html` (JS + CSS in
// one file) so the plugin ships zero sibling assets. Mounted by the host in
// a sandboxed iframe over the asset:// protocol — no dev server, no imports
// from the app, no node builtins.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100 * 1024 * 1024,
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
