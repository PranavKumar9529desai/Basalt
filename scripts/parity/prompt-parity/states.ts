/**
 * State-pinned prompt-parity matrix. Each state opens its surface through the
 * public prompt path, drives the exact query/selection/pointer state, and
 * declares expected DOM invariants asserted before the screenshot is taken.
 */
import {
  CANVAS_ASSET_PICKER,
  CANVAS_NOTE_PICKER,
  PALETTE,
  SEARCH_MODAL,
  SWITCHER,
  TEMPLATE_PICKER,
  type DomSnapshot,
  type PromptDriver,
  type SurfaceSelectors,
} from "./driver";

export interface StateExpect {
  query: string;
  rows: number | { min: number; max?: number };
  selectedIndex: number | null;
  activeDescendant: string | null;
  scrollTop: number | { min?: number; max?: number };
  selectedRowId?: string;
  selectedRowTextContains?: string;
  selectedPinned?: boolean;
  selectedPinPressed?: boolean | null;
  selectedRowHeightMin?: number;
  createRow?: boolean;
  minHighlighted?: number;
  containsText?: string[];
  absentText?: string[];
  orderedText?: string[];
  placeholder?: string;
  pinPressed?: Record<string, boolean>;
  segmentedLabel?: string;
  segmentedChecked?: string;
  dialogWithinViewport?: boolean;
}

export interface StateSpec {
  name: string;
  surface: SurfaceSelectors;
  captureSelector: string;
  viewport: { width: number; height: number };
  theme: string;
  reducedMotion: boolean;
  margin: number;
  scale: 1 | 2;
  prepare: (driver: PromptDriver) => Promise<void>;
  expect: StateExpect;
}

const WIDE = { width: 1280, height: 900 };
const NARROW = { width: 520, height: 760 };
const DARK = "dark";
const LIGHT = "catppuccin-latte";

async function setPaletteQuery(
  driver: PromptDriver,
  query: string,
  ready: (snapshot: DomSnapshot) => boolean,
): Promise<void> {
  await driver.setInput(PALETTE.inputSelector, query);
  await driver.waitFor(
    `palette query ${JSON.stringify(query)} applied`,
    async () => {
      const snap = await driver.readDom(PALETTE);
      return snap.inputValue === query && !snap.loading && ready(snap);
    },
    5_000,
  );
}

async function pushVaultStep(driver: PromptDriver): Promise<void> {
  await driver.openPalette();
  await setPaletteQuery(
    driver,
    "change vault",
    (snap) => snap.rowCount > 0 && snap.dialogText.includes("Change Vault Location"),
  );
  await driver.pressKey(PALETTE.inputSelector, "Enter");
  await driver.waitFor(
    "palette vault step mounted",
    async () => {
      const snap = await driver.readDom(PALETTE);
      return (
        snap.inputValue === "" &&
        snap.inputPlaceholder === "Select a vault to open..." &&
        snap.rowCount === 3
      );
    },
    5_000,
  );
}

async function setTemplateQueryAndWait(
  driver: PromptDriver,
  query: string,
  ready: (snapshot: DomSnapshot) => boolean,
): Promise<void> {
  await driver.setTemplateQuery(query);
  await driver.waitFor(
    `template query ${JSON.stringify(query)} applied`,
    async () => {
      const snap = await driver.readDom(TEMPLATE_PICKER);
      return snap.inputValue === query && !snap.loading && ready(snap);
    },
    4_000,
  );
}

async function setCanvasQueryAndWait(
  driver: PromptDriver,
  kind: "note" | "asset",
  query: string,
  ready: (snapshot: DomSnapshot) => boolean,
): Promise<void> {
  const surface = kind === "note" ? CANVAS_NOTE_PICKER : CANVAS_ASSET_PICKER;
  await driver.setInput(surface.inputSelector, query);
  await driver.waitFor(
    `${kind} picker query ${JSON.stringify(query)} applied`,
    async () => {
      const snap = await driver.readDom(surface);
      return snap.inputValue === query && !snap.loading && ready(snap);
    },
    5_000,
  );
}

export const STATES: readonly StateSpec[] = [
  // ------------------------------------------------------------------ palette
  {
    name: "palette-empty",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
    },
    expect: {
      query: "",
      rows: 20,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "Insert Template",
      selectedPinned: true,
      selectedPinPressed: true,
      createRow: false,
      containsText: ["Open Settings", "Create New Note", "Copy vault-relative path"],
      orderedText: [
        "Insert Template",
        "Open Settings",
        "Create New Note",
        "Copy vault-relative path of active note",
        "Save active file",
        "Search Vault",
        "Add external link",
      ],
      pinPressed: {
        "Pin Insert Template": true,
        "Pin Open Settings": true,
        "Pin Create New Note": true,
      },
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-filtered",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await setPaletteQuery(
        driver,
        "new",
        (snap) => snap.rowCount > 0 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "new",
      rows: 20,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "New Tab",
      createRow: false,
      minHighlighted: 1,
      containsText: ["Ctrl+N", "Ctrl+Shift+D", "Create New Drawing"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-pinned-selected",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await setPaletteQuery(
        driver,
        "settings",
        (snap) => snap.rowCount === 3 && snap.dialogText.includes("Open Settings"),
      );
    },
    expect: {
      query: "settings",
      rows: 3,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "Open Settings",
      selectedPinned: true,
      selectedPinPressed: true,
      minHighlighted: 1,
      containsText: ["Import Obsidian Settings", "Ctrl+,"],
      pinPressed: { "Pin Open Settings": true },
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-hover-row",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await driver.hoverRow("#command-palette-results-item-6");
      await driver.waitFor(
        "palette hover selected row 6",
        async () => {
          const snap = await driver.readDom(PALETTE);
          return (
            snap.selectedIndex === 6 &&
            snap.selectedRow?.id === "command-palette-results-item-6"
          );
        },
        3_000,
      );
    },
    expect: {
      query: "",
      rows: 20,
      selectedIndex: 6,
      activeDescendant: "command-palette-results-item-6",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-6",
      selectedRowTextContains: "Add external link",
      selectedPinned: false,
      createRow: false,
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-no-match",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await setPaletteQuery(
        driver,
        "zzzzqqq",
        (snap) => snap.rowCount === 0 && snap.dialogText.includes("No commands found."),
      );
    },
    expect: {
      query: "zzzzqqq",
      rows: 0,
      selectedIndex: null,
      activeDescendant: null,
      scrollTop: 0,
      selectedRowId: undefined,
      createRow: false,
      containsText: ["No commands found."],
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-step-vault-initial",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: pushVaultStep,
    expect: {
      query: "",
      rows: 3,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "Prompt Parity Vault",
      placeholder: "Select a vault to open...",
      createRow: false,
      containsText: [
        "Prompt Parity Secondary Vault With A Deliberately Long Display Name",
        "Browse local file system",
        "active",
      ],
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-step-vault-filtered",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await pushVaultStep(driver);
      await setPaletteQuery(
        driver,
        "parity",
        (snap) => snap.rowCount === 2 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "parity",
      rows: 2,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "Prompt Parity Vault",
      minHighlighted: 1,
      placeholder: "Select a vault to open...",
      containsText: ["active", "Prompt Parity Secondary Vault"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-step-vault-no-results",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await pushVaultStep(driver);
      await setPaletteQuery(
        driver,
        "zzzz",
        (snap) => snap.rowCount === 0 && snap.dialogText.includes("No vaults found."),
      );
    },
    expect: {
      query: "zzzz",
      rows: 0,
      selectedIndex: null,
      activeDescendant: null,
      scrollTop: 0,
      placeholder: "Select a vault to open...",
      containsText: ["No vaults found."],
      createRow: false,
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-step-vault-long-name",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: pushVaultStep,
    expect: {
      query: "",
      rows: 3,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "Prompt Parity Vault",
      placeholder: "Select a vault to open...",
      containsText: ["Prompt Parity Secondary Vault With A Deliberately Long Display Name"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-far-down",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await driver.pressKey(PALETTE.inputSelector, "ArrowDown", 25);
      await driver.waitFor(
        "palette selected row 25",
        async () => {
          const snap = await driver.readDom(PALETTE);
          return (
            snap.selectedIndex === 25 &&
            snap.selectedRow?.id === "command-palette-results-item-25"
          );
        },
        5_000,
      );
    },
    expect: {
      query: "",
      rows: 28,
      selectedIndex: 25,
      activeDescendant: "command-palette-results-item-25",
      scrollTop: 594,
      selectedRowId: "command-palette-results-item-25",
      createRow: false,
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-narrow",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: NARROW,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await setPaletteQuery(
        driver,
        "note",
        (snap) => snap.rowCount > 0 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "note",
      rows: 20,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "Move Tab to Pane on the Left",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-light",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: LIGHT,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
      await setPaletteQuery(
        driver,
        "new",
        (snap) => snap.rowCount > 0 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "new",
      rows: 20,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedRowTextContains: "New Tab",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "palette-reduced-motion",
    surface: PALETTE,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: true,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openPalette();
    },
    expect: {
      query: "",
      rows: 20,
      selectedIndex: 0,
      activeDescendant: "command-palette-results-item-0",
      scrollTop: 0,
      selectedRowId: "command-palette-results-item-0",
      selectedPinned: true,
      dialogWithinViewport: true,
    },
  },

  // ----------------------------------------------------------------- switcher
  {
    name: "switcher-empty",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher();
    },
    expect: {
      query: "",
      rows: 16,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      selectedRowTextContains: "Projects/Project Atlas",
      createRow: false,
      orderedText: [
        "Projects/Project Atlas",
        "Boards/Prompt Board.canvas",
        "Projects/Beta Roadmap",
        "Notes/Scratchpad",
        "Library/Reference Note 01",
        "Notes/Reading Queue",
        "Notes/Meeting Notes",
        "Projects/Alpha Plan",
      ],
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-filtered",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("meeting");
      await driver.waitFor(
        "switcher meeting rows",
        async () => (await driver.readDom(SWITCHER)).rowCount === 5,
        5_000,
      );
    },
    expect: {
      query: "meeting",
      rows: 5,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      selectedRowTextContains: "Templates/Meeting",
      createRow: false,
      minHighlighted: 1,
      containsText: ["Notes/Meeting Notes", "Projects/Meeting Notes"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-partial-create-hidden",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("proj");
      await driver.waitFor(
        "switcher proj rows",
        async () => (await driver.readDom(SWITCHER)).rowCount === 3,
        5_000,
      );
    },
    expect: {
      query: "proj",
      rows: 3,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      selectedRowTextContains: "Templates/Project Plan",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-create-fallback",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("A Brand New Note");
      await driver.waitFor(
        "switcher create row",
        async () => {
          const snap = await driver.readDom(SWITCHER);
          return (
            snap.createRow !== null &&
            snap.selectedRow?.id === "quick-switcher-create"
          );
        },
        5_000,
      );
    },
    expect: {
      query: "A Brand New Note",
      rows: 1,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-create",
      scrollTop: 0,
      selectedRowId: "quick-switcher-create",
      selectedRowTextContains: "Create new note: A Brand New Note",
      createRow: true,
      containsText: ["Create new note: A Brand New Note"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-collision-create-hidden",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("Project Atlas");
      await driver.waitFor(
        "switcher collision rows",
        async () => {
          const snap = await driver.readDom(SWITCHER);
          return snap.rowCount > 0 && snap.createRow === null;
        },
        5_000,
      );
    },
    expect: {
      query: "Project Atlas",
      rows: 1,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      selectedRowTextContains: "Projects/Project Atlas",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-tab-drill",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("proj");
      await driver.waitFor(
        "switcher proj rows before tab",
        async () => (await driver.readDom(SWITCHER)).rowCount === 3,
        5_000,
      );
      await driver.pressKey(SWITCHER.inputSelector, "Tab");
      await driver.waitFor(
        "switcher tab drill applied",
        async () => {
          const snap = await driver.readDom(SWITCHER);
          return (
            snap.inputValue === "Project Plan" &&
            snap.rowCount === 1 &&
            snap.selectedRow?.id === "quick-switcher-results-item-0"
          );
        },
        5_000,
      );
    },
    expect: {
      query: "Project Plan",
      rows: 1,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      selectedRowTextContains: "Templates/Project Plan",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-long-filename",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("superlongunbrokentoken");
      await driver.waitFor(
        "switcher long filename row",
        async () => (await driver.readDom(SWITCHER)).rowCount === 1,
        5_000,
      );
    },
    expect: {
      query: "superlongunbrokentoken",
      rows: 1,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      selectedRowTextContains: "Notes/Quick switcher long filename",
      selectedRowHeightMin: 50,
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-far-down",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher();
      await driver.pressKey(SWITCHER.inputSelector, "ArrowDown", 14);
      await driver.waitFor(
        "switcher selected row 14",
        async () => {
          const snap = await driver.readDom(SWITCHER);
          return (
            snap.selectedIndex === 14 &&
            snap.selectedRow?.id === "quick-switcher-results-item-14"
          );
        },
        5_000,
      );
    },
    expect: {
      query: "",
      rows: 20,
      selectedIndex: 14,
      activeDescendant: "quick-switcher-results-item-14",
      scrollTop: 334,
      selectedRowId: "quick-switcher-results-item-14",
      createRow: false,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-narrow",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: NARROW,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher();
    },
    expect: {
      query: "",
      rows: 16,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      containsText: ["navigate", "open", "new tab", "split", "create", "dismiss"],
      createRow: false,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-light",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: LIGHT,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher("proj");
      await driver.waitFor(
        "switcher light rows",
        async () => (await driver.readDom(SWITCHER)).rowCount === 3,
        5_000,
      );
    },
    expect: {
      query: "proj",
      rows: 3,
      selectedIndex: 0,
      activeDescendant: "quick-switcher-results-item-0",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-0",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "switcher-hover-row",
    surface: SWITCHER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSwitcher();
      await driver.hoverRow("#quick-switcher-results-item-2");
      await driver.waitFor(
        "switcher hover selected row 2",
        async () => {
          const snap = await driver.readDom(SWITCHER);
          return (
            snap.selectedIndex === 2 &&
            snap.selectedRow?.id === "quick-switcher-results-item-2"
          );
        },
        3_000,
      );
    },
    expect: {
      query: "",
      rows: 16,
      selectedIndex: 2,
      activeDescendant: "quick-switcher-results-item-2",
      scrollTop: 0,
      selectedRowId: "quick-switcher-results-item-2",
      selectedRowTextContains: "Projects/Beta Roadmap",
      createRow: false,
      dialogWithinViewport: true,
    },
  },

  // ---------------------------------------------------------------- templates
  {
    name: "template-unfiltered",
    surface: TEMPLATE_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openTemplatePicker();
    },
    expect: {
      query: "",
      rows: 5,
      selectedIndex: 0,
      activeDescendant: "template-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "template-picker-results-item-0",
      selectedRowTextContains: "Meeting",
      createRow: false,
      orderedText: ["Meeting", "Weekly Review", "Daily Note", "Project Plan", "Recipe"],
      placeholder: "Insert template…",
      dialogWithinViewport: true,
    },
  },
  {
    name: "template-filtered",
    surface: TEMPLATE_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openTemplatePicker();
      await setTemplateQueryAndWait(
        driver,
        "meet",
        (snap) => snap.rowCount === 1 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "meet",
      rows: 1,
      selectedIndex: 0,
      activeDescendant: "template-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "template-picker-results-item-0",
      selectedRowTextContains: "Meeting",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "template-no-match",
    surface: TEMPLATE_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openTemplatePicker();
      await setTemplateQueryAndWait(
        driver,
        "zzzz",
        (snap) => snap.rowCount === 0,
      );
    },
    expect: {
      query: "zzzz",
      rows: 0,
      selectedIndex: null,
      activeDescendant: null,
      scrollTop: 0,
      createRow: false,
      containsText: ["No templates yet — add Markdown files to your template folder"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "template-narrow",
    surface: TEMPLATE_PICKER,
    captureSelector: "[data-palette]",
    viewport: NARROW,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openTemplatePicker();
    },
    expect: {
      query: "",
      rows: 5,
      selectedIndex: 0,
      activeDescendant: "template-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "template-picker-results-item-0",
      createRow: false,
      dialogWithinViewport: true,
    },
  },

  // ------------------------------------------------------------------- search
  {
    name: "search-empty",
    surface: SEARCH_MODAL,
    captureSelector: "[data-search-dialog]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSearch();
    },
    expect: {
      query: "",
      rows: 0,
      selectedIndex: null,
      activeDescendant: null,
      scrollTop: 0,
      placeholder: "Search in vault…",
      createRow: false,
      containsText: ["Search your vault", "Select a match to preview"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "search-results",
    surface: SEARCH_MODAL,
    captureSelector: "[data-search-dialog]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSearch("anchor");
      await driver.waitFor(
        "search results rendered",
        async () => {
          const snap = await driver.readDom(SEARCH_MODAL);
          return snap.rowCount > 0 && !snap.loading;
        },
        5_000,
      );
    },
    expect: {
      query: "anchor",
      rows: 20,
      selectedIndex: 0,
      activeDescendant: "search-result-0",
      scrollTop: 0,
      selectedRowId: "search-result-0",
      createRow: false,
      containsText: ["Scratchpad", "anchor basalt"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "search-narrow",
    surface: SEARCH_MODAL,
    captureSelector: "[data-search-dialog]",
    viewport: NARROW,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openSearch("anchor");
      await driver.waitFor(
        "search narrow results rendered",
        async () => {
          const snap = await driver.readDom(SEARCH_MODAL);
          return snap.rowCount > 0 && !snap.loading;
        },
        5_000,
      );
    },
    expect: {
      query: "anchor",
      rows: 18,
      selectedIndex: 0,
      activeDescendant: "search-result-0",
      scrollTop: 0,
      selectedRowId: "search-result-0",
      createRow: false,
      dialogWithinViewport: true,
    },
  },

  // ----------------------------------------------------------- canvas pickers
  {
    name: "canvas-note-unfiltered",
    surface: CANVAS_NOTE_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("note");
    },
    expect: {
      query: "",
      rows: 16,
      selectedIndex: 0,
      activeDescendant: "canvas-note-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "canvas-note-picker-results-item-0",
      selectedRowTextContains: "Projects/Archive/2024 Retrospective",
      createRow: false,
      placeholder: "Search note to add to canvas...",
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-note-filtered",
    surface: CANVAS_NOTE_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("note");
      await setCanvasQueryAndWait(
        driver,
        "note",
        "meeting",
        (snap) => snap.rowCount > 0 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "meeting",
      rows: 5,
      selectedIndex: 0,
      activeDescendant: "canvas-note-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "canvas-note-picker-results-item-0",
      selectedRowTextContains: "Templates/Meeting",
      createRow: false,
      minHighlighted: 1,
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-note-no-match",
    surface: CANVAS_NOTE_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("note");
      await setCanvasQueryAndWait(
        driver,
        "note",
        "zzzzqqq",
        (snap) => snap.rowCount === 0 && snap.dialogText.includes("No matching notes found"),
      );
    },
    expect: {
      query: "zzzzqqq",
      rows: 0,
      selectedIndex: null,
      activeDescendant: null,
      scrollTop: 0,
      createRow: false,
      containsText: ["No matching notes found"],
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-asset-all",
    surface: CANVAS_ASSET_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("asset");
      await driver.setAssetKind("all");
      await driver.waitFor(
        "asset all rows",
        async () => {
          const snap = await driver.readDom(CANVAS_ASSET_PICKER);
          return snap.rowCount === 6;
        },
        5_000,
      );
    },
    expect: {
      query: "",
      rows: 6,
      selectedIndex: 0,
      activeDescendant: "canvas-asset-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "canvas-asset-picker-results-item-0",
      createRow: false,
      placeholder: "Search media or asset in vault...",
      segmentedLabel: "File kind",
      segmentedChecked: "all",
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-asset-kind-image",
    surface: CANVAS_ASSET_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("asset");
      await driver.setAssetKind("image");
      await driver.waitFor(
        "asset image rows",
        async () => {
          const snap = await driver.readDom(CANVAS_ASSET_PICKER);
          return snap.rowCount === 3;
        },
        5_000,
      );
    },
    expect: {
      query: "",
      rows: 3,
      selectedIndex: 0,
      activeDescendant: "canvas-asset-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "canvas-asset-picker-results-item-0",
      createRow: false,
      segmentedLabel: "File kind",
      segmentedChecked: "image",
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-asset-filtered",
    surface: CANVAS_ASSET_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("asset");
      await driver.setAssetKind("all");
      await setCanvasQueryAndWait(
        driver,
        "asset",
        "diagram",
        (snap) => snap.rowCount === 1 && snap.highlightedCount > 0,
      );
    },
    expect: {
      query: "diagram",
      rows: 1,
      selectedIndex: 0,
      activeDescendant: "canvas-asset-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "canvas-asset-picker-results-item-0",
      selectedRowTextContains: "diagram.png",
      createRow: false,
      minHighlighted: 1,
      segmentedChecked: "all",
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-asset-no-match",
    surface: CANVAS_ASSET_PICKER,
    captureSelector: "[data-palette]",
    viewport: WIDE,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("asset");
      await driver.setAssetKind("all");
      await setCanvasQueryAndWait(
        driver,
        "asset",
        "zzzzqqq",
        (snap) => snap.rowCount === 0 && snap.dialogText.includes("No media found in vault"),
      );
    },
    expect: {
      query: "zzzzqqq",
      rows: 0,
      selectedIndex: null,
      activeDescendant: null,
      scrollTop: 0,
      createRow: false,
      containsText: ["No media found in vault"],
      segmentedChecked: "all",
      dialogWithinViewport: true,
    },
  },
  {
    name: "canvas-asset-narrow",
    surface: CANVAS_ASSET_PICKER,
    captureSelector: "[data-palette]",
    viewport: NARROW,
    theme: DARK,
    reducedMotion: false,
    margin: 12,
    scale: 2,
    prepare: async (driver) => {
      await driver.openCanvasPicker("asset");
      await driver.setAssetKind("all");
      await driver.waitFor(
        "asset narrow rows",
        async () => {
          const snap = await driver.readDom(CANVAS_ASSET_PICKER);
          return snap.rowCount === 6;
        },
        5_000,
      );
    },
    expect: {
      query: "",
      rows: 6,
      selectedIndex: 0,
      activeDescendant: "canvas-asset-picker-results-item-0",
      scrollTop: 0,
      selectedRowId: "canvas-asset-picker-results-item-0",
      createRow: false,
      segmentedLabel: "File kind",
      segmentedChecked: "all",
      dialogWithinViewport: true,
    },
  },
];
