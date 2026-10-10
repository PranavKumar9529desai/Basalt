import { create } from "zustand";
import type { ContentFeatures, ExportOptions } from "./types";
import { DEFAULT_EXPORT_OPTIONS, EMPTY_CONTENT_FEATURES } from "./types";
import { hasLeadingFrontmatter } from "@workspace/editor";

interface ExportStore {
  isOpen: boolean;
  noteContent: string | null;
  noteName: string | null;
  fileName: string;
  options: ExportOptions;
  contentFeatures: ContentFeatures;
  open: (content: string, name: string) => void;
  close: () => void;
  setOptions: (opts: Partial<ExportOptions>) => void;
  setFileName: (name: string) => void;
}

export const useExportStore = create<ExportStore>()((set) => ({
  isOpen: false,
  noteContent: null,
  noteName: null,
  fileName: "",
  options: DEFAULT_EXPORT_OPTIONS,
  contentFeatures: EMPTY_CONTENT_FEATURES,

  open: (content, name) => {
    const contentFeatures = detectFeatures(content);
    set({
      isOpen: true,
      noteContent: content,
      noteName: name,
      fileName: name,
      contentFeatures,
    });
  },
  close: () =>
    set({
      isOpen: false,
      noteContent: null,
      noteName: null,
      fileName: "",
      contentFeatures: EMPTY_CONTENT_FEATURES,
    }),
  setOptions: (opts) => set((s) => ({ options: { ...s.options, ...opts } })),
  setFileName: (name) => set({ fileName: name }),
}));

function detectFeatures(content: string): ContentFeatures {
  return {
    hasFrontmatter: hasLeadingFrontmatter(content),
    // Markdown image syntax + Obsidian ![[embed]] (ADR-027 real media).
    hasImages: /!\[[^\]]*\]\([^)]+\)|!\[\[[^\]]+\]\]/.test(content),
    hasTables: /^\s*\|.+\|\s*$/m.test(content),
    hasCodeBlocks: /^(```|~~~)/m.test(content),
  };
}
