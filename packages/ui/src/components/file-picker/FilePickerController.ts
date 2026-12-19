import type { PickerCandidate, PickerControllerState, PickerSource } from "./types";

/** Default owner of picker state; transport is injected through the source. */
export class FilePickerController implements PickerControllerState {
  query = "";
  results: PickerCandidate[] = [];
  isLoading = false;
  error: string | null = null;
  isCreating = false;
  createError: string | null = null;
  readonly create = async (): Promise<boolean> => false;

  private seq = 0;
  private source: PickerSource;
  private open: boolean;
  private lastKind: string | undefined;
  private onChange: (() => void) | undefined;

  constructor(
    source: PickerSource,
    open: boolean,
    onChange?: () => void,
  ) {
    this.source = source;
    this.open = open;
    this.lastKind = source.kind;
    this.onChange = onChange;
    if (open) {
      void this.run("");
    } else {
      this.resetClosed();
    }
  }

  setOnChange(onChange: (() => void) | undefined): void {
    this.onChange = onChange;
  }

  private notify(): void {
    this.onChange?.();
  }

  private resetClosed(): void {
    this.seq += 1;
    this.query = "";
    this.results = [];
    this.isLoading = false;
    this.error = null;
    this.lastKind = this.source.kind;
  }

  private async run(text: string): Promise<void> {
    const current = ++this.seq;
    this.isLoading = true;
    this.error = null;
    this.notify();
    try {
      const next = await this.source.query(text.trim());
      if (current !== this.seq) return;
      this.results = next;
      this.isLoading = false;
      this.notify();
    } catch {
      if (current !== this.seq) return;
      this.results = [];
      this.isLoading = false;
      this.error = "Could not load files.";
      this.notify();
    }
  }

  setQuery = (value: string): void => {
    this.query = value;
    this.notify();
    void this.run(value);
  };

  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    if (!open) {
      this.resetClosed();
      this.notify();
      return;
    }
    this.lastKind = this.source.kind;
    void this.run("");
  }

  updateSource(source: PickerSource): void {
    const kindChanged = this.lastKind !== source.kind;
    this.source = source;
    if (!this.open) {
      this.resetClosed();
      this.notify();
      return;
    }
    if (!kindChanged) return;
    this.lastKind = source.kind;
    void this.run(this.query);
  }
}
