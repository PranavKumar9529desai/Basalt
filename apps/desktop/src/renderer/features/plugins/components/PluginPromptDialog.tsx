import { useEffect, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogFooter } from "@workspace/ui/components/ui/dialog";
import { DialogFrame } from "@workspace/ui/components/ui/dialog-frame";
import { Input } from "@workspace/ui/components/ui/input";

import { usePluginsStore } from "../store";

/// Mirrors the backend `PROMPT_TIMEOUT` (120 s) in `ports/prompt.rs` — same
/// ceiling so the frontend and the guest agree on when an unanswered prompt
/// is abandoned.
const PROMPT_TIMEOUT_MS = 120_000;

/**
 * PluginPromptDialog — single-line input prompt requested by a WASM plugin via
 * `ui::prompt(title, placeholder)` (WIT 0.2.0). Submitting resolves the guest's
 * blocked call through `plugin_ui_prompt_result`; closing the dialog cancels it.
 */
export function PluginPromptDialog() {
  const prompt = usePluginsStore((s) => s.pendingPrompt);
  const resolvePrompt = usePluginsStore((s) => s.resolvePrompt);
  const [value, setValue] = useState("");
  const promptId = prompt?.id;

  useEffect(() => {
    setValue("");

    if (!promptId) return;
    // Mirror the backend PROMPT_TIMEOUT: auto-cancel a prompt the user never
    // answered so it cannot render as a ghost modal. The backend's
    // recv_timeout is the authoritative backstop (frontend timer races it).
    const timeout = setTimeout(() => {
      void resolvePrompt(promptId, null);
    }, PROMPT_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [promptId, resolvePrompt]);

  if (!prompt) return null;

  const submit = () => void resolvePrompt(prompt.id, value);
  const cancel = () => void resolvePrompt(prompt.id, null);

  return (
    <Dialog open={true} onOpenChange={(open) => !open && cancel()}>
      <DialogFrame title={prompt.title}>
        <form
          className="py-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Input
            value={value}
            aria-label={prompt.title || "Plugin prompt"}
            onChange={(e) => setValue(e.target.value)}
            placeholder={prompt.placeholder ?? undefined}
          />
          <DialogFooter className="mt-4">
            <Button type="button" variant="sat-ghost" onClick={cancel}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="sat-primary"
              disabled={value.trim().length === 0}
            >
              OK
            </Button>
          </DialogFooter>
        </form>
      </DialogFrame>
    </Dialog>
  );
}
