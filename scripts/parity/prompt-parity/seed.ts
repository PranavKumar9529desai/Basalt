/**
 * Seed the deterministic prompt-parity workspace through app actions, then
 * wait for the vault's workspace snapshot to persist. Captures relaunch the
 * app on that snapshot so pins, command recents, note MRU, template recents
 * and open tabs all hydrate through the normal boot path.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { PromptDriver, TEMPLATE_PICKER } from "./driver";
import type { Session } from "../../agent/session";

const NOTE_TABS = [
  "Projects/Alpha Plan.md",
  "Notes/Meeting Notes.md",
  "Notes/Reading Queue.md",
  "Library/Reference Note 01.md",
  "Notes/Scratchpad.md",
  "Projects/Beta Roadmap.md",
  "Boards/Prompt Board.canvas",
] as const;

const TEMPLATE_RECENTS_SEED = [
  { query: "weekly", name: "Weekly Review" },
  { query: "meeting", name: "Meeting" },
] as const;

const PIN_SEED = [
  { query: "insert template", name: "Insert Template" },
  { query: "open settings", name: "Open Settings" },
  { query: "create new note", name: "Create New Note" },
] as const;

const EXPECTED_PERSISTED = [
  '"pinnedCommands":["templates:insert","app:open-settings","app:new-file"]',
  '"recentTemplates":["Meeting.md","Weekly Review.md"]',
  '"recentFiles":["Projects/Project Atlas.md","Boards/Prompt Board.canvas","Projects/Beta Roadmap.md","Notes/Scratchpad.md","Library/Reference Note 01.md","Notes/Reading Queue.md","Notes/Meeting Notes.md","Projects/Alpha Plan.md"]',
  '"commandRecents":["file:copy-relative-path","editor:save","search:open","templates:insert"]',
] as const;

/** Structured seed state mirrored into every capture manifest. */
export const SEED_MANIFEST = {
  openTabs: [...NOTE_TABS, "Projects/Project Atlas.md"],
  activeTab: "Projects/Project Atlas.md",
  recentFiles: [
    "Projects/Project Atlas.md",
    "Boards/Prompt Board.canvas",
    "Projects/Beta Roadmap.md",
    "Notes/Scratchpad.md",
    "Library/Reference Note 01.md",
    "Notes/Reading Queue.md",
    "Notes/Meeting Notes.md",
    "Projects/Alpha Plan.md",
  ],
  templateRecents: ["Meeting.md", "Weekly Review.md"],
  pinnedCommands: ["templates:insert", "app:open-settings", "app:new-file"],
  commandRecents: [
    "file:copy-relative-path",
    "editor:save",
    "search:open",
    "templates:insert",
  ],
  templates: [
    "Daily Note.md",
    "Meeting.md",
    "Project Plan.md",
    "Recipe.md",
    "Weekly Review.md",
  ],
  templateFolder: "Templates",
  canvas: "Boards/Prompt Board.canvas",
} as const;

export async function seedWorkspace(api: Session, vaultPath: string): Promise<void> {
  const driver = new PromptDriver(api, api.cdp);

  for (const notePath of NOTE_TABS) {
    const opened = await api.call<{ path: string; tabId: string }>("note_open", {
      path: notePath,
      mode: "tab",
    });
    if (opened.path !== notePath) {
      throw new Error(`seed: note_open returned ${opened.path} for ${notePath}`);
    }
    await driver.sleep(120);
  }

  for (const template of TEMPLATE_RECENTS_SEED) {
    await driver.openTemplatePicker();
    await driver.setTemplateQuery(template.query);
    await driver.waitFor(
      `seed template row ${template.name}`,
      async () => {
        const snap = await driver.readDom(TEMPLATE_PICKER);
        return (
          snap.rowCount === 1 &&
          snap.selectedRow?.text.toLowerCase().includes(template.name.toLowerCase()) === true
        );
      },
      4_000,
    );
    await driver.pressKey(TEMPLATE_PICKER.inputSelector, "Enter");
    await driver.waitFor(
      `seed template picker closed after ${template.name}`,
      async () => {
        const state = await api.call<{ templatePicker: boolean }>("ui_state");
        const snap = await driver.readDom(TEMPLATE_PICKER);
        return !state.templatePicker && !snap.dialogPresent;
      },
      4_000,
    );
    await driver.sleep(80);
  }

  await api.call("note_open", { path: "Projects/Project Atlas.md", mode: "tab" });
  await driver.sleep(250);

  for (const id of ["search:open", "editor:save", "file:copy-relative-path"]) {
    const result = await api.call<{ executed: boolean }>("command_execute", { id });
    if (!result.executed) throw new Error(`seed: command ${id} did not execute`);
    await driver.sleep(150);
    if (id === "search:open") {
      await api.call("search_modal", { open: false });
      await driver.sleep(100);
    }
  }

  await driver.openPalette();
  for (const pin of PIN_SEED) {
    await driver.setInput(
      'input[aria-controls="command-palette-results"]',
      pin.query,
    );
    const label = `Pin ${pin.name}`;
    let ref = "";
    await driver.waitFor(
      `seed pin toggle ${label}`,
      async () => {
        const found = await api.call<{
          items: Array<{ ref: string; label: string }>;
        }>("ui_query", { kind: "toggle", limit: 50 });
        const item = found.items.find((entry) => entry.label === label);
        if (!item) return false;
        ref = item.ref;
        return true;
      },
      3_000,
      60,
    );
    await api.call("ui_act", {
      steps: [{ ref, action: "setPressed", args: [true] }],
    });
    await driver.waitFor(
      `seed pin pressed ${label}`,
      async () => {
        const found = await api.call<{
          items: Array<{ label: string; pressed?: boolean }>;
        }>("ui_query", { kind: "toggle", limit: 50 });
        return found.items.some(
          (entry) => entry.label === label && entry.pressed === true,
        );
      },
      3_000,
      60,
    );
  }

  await driver.closeAllOverlays();

  const redbPath = path.join(vaultPath, ".basalt", "workspace.redb");
  await driver.waitFor(
    "workspace snapshot persisted",
    async () => {
      let buffer: string;
      try {
        buffer = readFileSync(redbPath).toString("utf8");
      } catch {
        return false;
      }
      return EXPECTED_PERSISTED.every((fragment) => buffer.includes(fragment));
    },
    7_000,
    100,
  );
}
