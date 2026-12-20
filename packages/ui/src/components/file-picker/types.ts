import type { IconDescriptor } from "../icons";
import type { PromptKeyEvent } from "../prompt/PromptNav";
import type { PromptFooterHint } from "../prompt/PromptFooter";

/** One declarative row. The shared renderer owns the markup. */
export interface PickerCandidate {
  /** Stable identity — normally a canonical vault-relative path. */
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  trailing?: string;
  /** Match offsets into `title`, as emitted by the suggest matcher. */
  highlights?: readonly number[];
  /** Optional leading adornment (e.g. a leaf icon) rendered before the title. */
  leading?: IconDescriptor;
  /** Stacked rows put the subtitle below the title; default is one line. */
  stacked?: boolean;
}

/** Everything that varies between file pickers. */
export interface PickerSource {
  query: (text: string) => Promise<PickerCandidate[]>;
  placeholder: string;
  emptyLabel: string;
  /** Prefix for the input's `aria-controls` and listbox ids. */
  idPrefix: string;
  kinds?: readonly string[];
  kind?: string;
  onKindChange?: (kind: string) => void;
  /** Whether the create row is available; the caller owns canonical detection. */
  canCreate?: boolean;
  footerHints?: readonly PromptFooterHint[];
  leadingIcon?: IconDescriptor;
  /** Rows moved by PageUp/PageDown in the results list. */
  pageSize?: number;
  /**
   * Surface-controlled Tab behavior. The shell consumes Tab and supplies the
   * highlighted ordinary candidate (null for the create row / empty list).
   */
  onTab?: (context: {
    query: string;
    candidate: PickerCandidate | null;
    event: PromptKeyEvent;
  }) => void;
}

/** The state contract shared by the internal controller and controlled callers. */
export interface PickerControllerState {
  query: string;
  setQuery: (value: string) => void;
  results: PickerCandidate[];
  isLoading: boolean;
  error: string | null;
  create: () => Promise<boolean>;
  isCreating: boolean;
  createError: string | null;
}

export interface FilePickerProps {
  open: boolean;
  source: PickerSource;
  onConfirm: (candidate: PickerCandidate, event: Event) => void;
  onClose: () => void;
  /** Supply state from an owning store; otherwise the module owns it. */
  controller?: PickerControllerState;
  maxWidth?: string;
}
