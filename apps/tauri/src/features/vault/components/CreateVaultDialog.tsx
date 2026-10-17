import type { FC } from "react";
import { useState, useEffect, useActionState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";

export interface CreateVaultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (parentPath: string, name: string) => Promise<boolean | void>;
  onPickParent?: () => Promise<string | null>;
  getDefaultParent?: () => Promise<string | null>;
  defaultParentPath?: string | null;
}

const FORBIDDEN_CHARS_REGEX = /[\\/:*?"<>|]/;

function hasForbiddenChars(str: string): boolean {
  if (FORBIDDEN_CHARS_REGEX.test(str)) return true;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) <= 31) return true;
  }
  return false;
}
const WINDOWS_RESERVED_NAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

function validateVaultName(name: string): string | null {
  if (name.length === 0) return null;
  if (hasForbiddenChars(name)) {
    return 'Vault name cannot contain special characters (\\, /, :, *, ?, ", <, >, |)';
  }
  if (name === "." || name === ".." || name.includes("..")) {
    return "Vault name cannot contain relative path segments (..)";
  }
  if (name.endsWith(".") || name.endsWith(" ")) {
    return "Vault name cannot end with a dot or space";
  }
  if (name.length > 255) {
    return "Vault name is too long (maximum 255 characters)";
  }
  const stem = name.split(".")[0]?.toUpperCase() ?? "";
  if (WINDOWS_RESERVED_NAMES.has(stem)) {
    return `Vault name cannot use reserved system device name "${stem}"`;
  }
  return null;
}

export const CreateVaultDialog: FC<CreateVaultDialogProps> = ({
  open,
  onOpenChange,
  onSubmit,
  onPickParent,
  getDefaultParent,
  defaultParentPath,
}) => {
  const [name, setName] = useState("");
  const [parentPath, setParentPath] = useState(defaultParentPath ?? "");
  const [clientError, setClientError] = useState<string | null>(null);

  const trimmedName = name.trim();
  const trimmedParent = parentPath.trim();
  const validationError = validateVaultName(name);

  const [actionState, formAction, isSubmitting] = useActionState<
    { error: string | null },
    FormData | undefined
  >(
    async (_prev, formData) => {
      const formName = (formData?.get("name") as string)?.trim() ?? trimmedName;
      const formParent = (formData?.get("parentPath") as string)?.trim() ?? trimmedParent;

      if (!formName) {
        return { error: "Please enter a vault name" };
      }
      const valErr = validateVaultName(formName);
      if (valErr) {
        return { error: valErr };
      }
      if (!formParent) {
        return { error: "Please choose a location for your vault" };
      }

      try {
        await onSubmit(formParent, formName);
        onOpenChange(false);
        return { error: null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    },
    { error: null },
  );

  // Load default parent directory on open if not already set
  useEffect(() => {
    if (open) {
      setName("");
      setClientError(null);
      if (!parentPath && getDefaultParent) {
        void getDefaultParent().then((def) => {
          if (def) setParentPath(def);
        });
      } else if (defaultParentPath) {
        setParentPath(defaultParentPath);
      }
    }
  }, [open, defaultParentPath, getDefaultParent, parentPath]);

  const handleBrowse = async () => {
    if (!onPickParent) return;
    try {
      const chosen = await onPickParent();
      if (chosen) {
        setParentPath(chosen);
        setClientError(null);
      }
    } catch (err) {
      console.error("[CreateVaultDialog] browse failed:", err);
    }
  };

  // Cross-platform separator detection: Windows drive or backslash vs Unix slash
  const isWindows = parentPath.includes("\\") || /^[a-zA-Z]:/.test(parentPath);
  const sep = isWindows ? "\\" : "/";
  const cleanParent = trimmedParent.replace(/[\\/]+$/, "");

  const destinationPath =
    cleanParent && trimmedName
      ? `${cleanParent}${sep}${trimmedName}`
      : cleanParent
        ? `${cleanParent}${sep}…`
        : "";

  const activeError = actionState.error || clientError || validationError;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    void formAction(fd);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] p-6">
        <DialogHeader className="gap-1.5">
          <DialogTitle className="text-base font-semibold text-[var(--sat-text-primary)]">
            Create New Vault
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--sat-text-muted)]">
            Initialize a new local Markdown workspace folder with instant
            indexing.
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} onSubmit={handleSubmit} className="flex flex-col gap-4 mt-2">
          <input type="hidden" name="parentPath" value={parentPath} />
          {/* Vault Name */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="vault-name-input"
              className="text-xs font-medium text-[var(--sat-text-secondary)]"
            >
              Vault Name
            </label>
            <Input
              id="vault-name-input"
              name="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (clientError) setClientError(null);
              }}
              placeholder="e.g. Personal Notes"
              className="bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] focus:border-[var(--sat-accent-primary)]"
            />
          </div>

          {/* Location Picker */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="vault-location-input"
              className="text-xs font-medium text-[var(--sat-text-secondary)]"
            >
              Location
            </label>
            <div className="flex gap-2">
              <Input
                id="vault-location-input"
                readOnly
                value={parentPath}
                placeholder="Choose parent directory…"
                className="flex-1 font-mono text-xs bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] select-all"
              />
              {onPickParent && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBrowse}
                  className="shrink-0 border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
                >
                  Browse…
                </Button>
              )}
            </div>
          </div>

          {/* Destination Path Preview */}
          {destinationPath && (
            <div className="p-3 rounded-lg bg-[var(--sat-surface-1)] border border-[var(--sat-layout-border)]/60 flex flex-col gap-1">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--sat-text-muted)]">
                Vault Destination
              </span>
              <span className="font-mono text-xs text-[var(--sat-accent-primary)] break-all select-all">
                {destinationPath}
              </span>
            </div>
          )}

          {/* Error Message */}
          {activeError && (
            <div className="p-2.5 rounded bg-[var(--sat-state-error)]/10 border border-[var(--sat-state-error)]/30 text-[var(--sat-state-error)] text-xs">
              {activeError}
            </div>
          )}

          <DialogFooter className="mt-2 flex gap-2 justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="default"
              disabled={
                isSubmitting ||
                !trimmedName ||
                !trimmedParent ||
                Boolean(validationError)
              }
              className="bg-[var(--sat-accent-primary)] hover:bg-[var(--sat-accent-hover)] text-white"
            >
              {isSubmitting ? "Creating…" : "Create Vault"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
