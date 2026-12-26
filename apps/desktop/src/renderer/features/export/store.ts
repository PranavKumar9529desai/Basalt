import { createSignalStore, type SignalStore } from "@workspace/utils/pure";
import type { ContentFeatures, ExportOptions } from "./types";
import { DEFAULT_EXPORT_OPTIONS } from "./types";
import { detectFeatures, EMPTY_CONTENT_FEATURES } from "./lib/contentFeatures";

export interface ExportState {
  isOpen: boolean;
  noteContent: string | null;
  noteName: string | null;
  notePath: string | null;
  fileName: string;
  options: ExportOptions;
  contentFeatures: ContentFeatures;
  open: (content: string, name: string, path: string | null) => void;
  close: () => void;
  setOptions: (opts: Partial<ExportOptions>) => void;
  setFileName: (name: string) => void;
}

export type ExportStore = SignalStore<ExportState>;

export function createExportStore(): ExportStore {
  return createSignalStore<ExportState>((set) => ({
    isOpen: false,
    noteContent: null,
    noteName: null,
    notePath: null,
    fileName: "",
    options: DEFAULT_EXPORT_OPTIONS,
    contentFeatures: EMPTY_CONTENT_FEATURES,

    open: (content, name, path) => {
      const contentFeatures = detectFeatures(content);
      set({
        isOpen: true,
        noteContent: content,
        noteName: name,
        notePath: path,
        fileName: name,
        contentFeatures,
      });
    },
    close: () =>
      set({
        isOpen: false,
        noteContent: null,
        noteName: null,
        notePath: null,
        fileName: "",
        contentFeatures: EMPTY_CONTENT_FEATURES,
      }),
    setOptions: (opts) => set((s) => ({ options: { ...s.options, ...opts } })),
    setFileName: (name) => set({ fileName: name }),
  }));
}
