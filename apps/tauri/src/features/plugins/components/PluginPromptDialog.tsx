import { useEffect, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogFooter } from "@workspace/ui/components/ui/dialog";
import { DialogFrame } from "@workspace/ui/components/ui/dialog-frame";
import { Input } from "@workspace/ui/components/ui/input";

import { usePluginsStore } from "../store";

/**
 * PluginPromptDialog — single-line input prompt requested by a WASM plugin via
 * `ui::prompt(title, placeholder)` (WIT 0.2.0). Submitting resolves the guest's
 * blocked call through `plugin_ui_prompt_result`; closing the dialog cancels it.
 */
export function PluginPromptDialog() {
  const prompt = usePluginsStore((s) => s.pendingPrompt);
  const resolvePrompt = usePluginsStore((s) => s.resolvePrompt);
  const [value, setValue] = useState("");

  useEffect(() => {
    setValue("");
  }, [prompt?.id]);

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
            onChange={(e) => setValue(e.target.value)}
            placeholder={prompt.placeholder ?? undefined}
          />
          <DialogFooter className="mt-4">
            <Button type="button" variant="sat-ghost" onClick={cancel}>Cancel</Button>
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