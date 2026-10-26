import { invoke } from "@tauri-apps/api/core";
import { IconRefresh } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Switch } from "@workspace/ui/components/ui/switch";
import { useCallback, useEffect, useState } from "react";
import { APPEARANCE_SPECS } from "../../lib/specs/appearance";
import { applyThemeBundle } from "../../lib/theme-bundle";
import { useSettingsModalStore } from "../../store";
import { SettingsFields } from "../layout/SettingsFields";

interface SnippetItem {
  id: string;
  name: string;
  enabled: boolean;
  mtime: number;
}

interface ThemeBundleResponse {
  compiledCss: string;
  enabledSnippets: string[];
  customTheme?: string | null;
}

export function AppearanceSection() {
  const searchQuery = useSettingsModalStore((s) => s.searchQuery);
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadSnippets = useCallback(async () => {
    try {
      setLoading(true);
      const list = await invoke<SnippetItem[]>("list_snippets");
      setSnippets(list);
    } catch (e) {
      console.warn("Failed to list snippets:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnippets();
  }, [loadSnippets]);

  const handleToggle = async (snippetId: string, enabled: boolean) => {
    try {
      // Optimistic update
      setSnippets((prev) =>
        prev.map((s) => (s.id === snippetId ? { ...s, enabled } : s)),
      );
      const bundle = await invoke<ThemeBundleResponse>("set_snippet_enabled", {
        id: snippetId,
        enabled,
      });
      applyThemeBundle(bundle.compiledCss);
    } catch (e) {
      console.error("Failed to toggle snippet:", e);
      void loadSnippets();
    }
  };

  const filteredSnippets = snippets.filter((s) =>
    searchQuery
      ? s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.id.toLowerCase().includes(searchQuery.toLowerCase())
      : true,
  );

  return (
    <div className="space-y-8">
      <SettingsFields specs={APPEARANCE_SPECS} query={searchQuery} />

      <div className="rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--sat-layout-border)]/60">
          <div>
            <h3 className="text-sm font-medium text-[var(--sat-text-primary)]">
              CSS snippets
            </h3>
            <p className="text-xs text-[var(--sat-text-muted)] mt-0.5">
              Custom CSS snippets from your vault (.basalt/snippets/ or
              .obsidian/snippets/).
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title="Refresh snippets"
              aria-label="Refresh snippets"
              onClick={loadSnippets}
              disabled={loading}
              className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
            >
              <IconRefresh size={14} className={loading ? "animate-spin" : ""} />
            </Button>
          </div>
        </div>

        <div className="mt-3 divide-y divide-[var(--sat-layout-border)]/40">
          {filteredSnippets.length === 0 ? (
            <p className="py-3 text-xs text-[var(--sat-text-muted)] italic">
              {snippets.length === 0
                ? "No snippets found. Drop any .css file into .basalt/snippets/ to customize your workspace."
                : "No matching snippets for query."}
            </p>
          ) : (
            filteredSnippets.map((snippet) => (
              <div
                key={snippet.id}
                className="flex items-center justify-between py-2.5"
              >
                <div className="min-w-0 pr-4">
                  <div className="text-xs font-medium text-[var(--sat-text-primary)] truncate">
                    {snippet.name}
                  </div>
                  <div className="text-[11px] text-[var(--sat-text-muted)] truncate">
                    {snippet.id}
                  </div>
                </div>
                <Switch.Root
                  checked={snippet.enabled}
                  onCheckedChange={(checked) =>
                    void handleToggle(snippet.id, checked)
                  }
                  aria-label={`Toggle snippet ${snippet.name}`}
                >
                  <Switch.Thumb />
                </Switch.Root>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
