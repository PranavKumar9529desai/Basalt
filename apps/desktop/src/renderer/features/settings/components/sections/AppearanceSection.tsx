import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Switch } from "@workspace/ui/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useSnippets } from "../../hooks/useSnippets";
import { APPEARANCE_SPECS } from "../../lib/specs/appearance";
import { useSettingsModalStore } from "../../store";
import { SettingsFields } from "../layout/SettingsFields";

export function AppearanceSection() {
  const searchQuery = useSettingsModalStore((s) => s.searchQuery);
  const { snippets, loading, refresh, toggleSnippet } = useSnippets();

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
            <h3 className="sat-type-body font-medium text-[var(--sat-text-primary)]">
              CSS snippets
            </h3>
            <p className="sat-type-compact text-[var(--sat-text-muted)] mt-0.5">
              Custom CSS snippets from your vault (.basalt/snippets/ or
              .obsidian/snippets/).
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Refresh snippets"
                    onClick={refresh}
                    disabled={loading}
                    className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                  >
                    <Icon name="refresh"
                      size={14}
                      className={loading ? "animate-spin" : ""}
                    />
                  </Button>
                }
              />
              <TooltipContent side="bottom">Refresh snippets</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="mt-3 divide-y divide-[var(--sat-layout-border)]/40">
          {filteredSnippets.length === 0 ? (
            <p className="py-3 sat-type-compact text-[var(--sat-text-muted)] italic">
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
                  <div className="sat-type-compact font-medium text-[var(--sat-text-primary)] truncate">
                    {snippet.name}
                  </div>
                  <div className="sat-type-label text-[var(--sat-text-muted)] truncate">
                    {snippet.id}
                  </div>
                </div>
                <Switch.Root
                  checked={snippet.enabled}
                  onCheckedChange={(checked) =>
                    void toggleSnippet(snippet.id, checked)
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
