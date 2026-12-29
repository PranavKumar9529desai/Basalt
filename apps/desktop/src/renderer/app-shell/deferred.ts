export function scheduleDeferredPreloads(): void {
  setTimeout(() => {
    void import("@workspace/ui/styles/obsidian-bridge.css");
    void import("@fontsource-variable/newsreader/opsz.css");
    void import("@fontsource-variable/newsreader/opsz-italic.css");
    void import("../features/settings");
  }, 500);
}
