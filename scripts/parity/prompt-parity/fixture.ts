/**
 * Deterministic fixture vault for the prompt-parity visual gate.
 *
 * Two vaults are registered: the primary carries notes, templates, a canvas
 * and assets; the secondary gives the palette's vault step a second row and a
 * long display name to exercise truncation. Every byte is fixed, so two
 * captures against a fresh fixture compare with SSIM 1 and zero changed pixels.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

export interface FixtureFile {
  path: string;
  bytes: Buffer;
}

export interface FixtureVault {
  primaryPath: string;
  secondaryPath: string;
  files: FixtureFile[];
  secondaryFiles: FixtureFile[];
  fileCount: number;
  sha256: string;
}

export const PRIMARY_VAULT_NAME = "Prompt Parity Vault";
export const SECONDARY_VAULT_NAME =
  "Prompt Parity Secondary Vault With A Deliberately Long Display Name";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

const FIXTURE_WORD =
  "anchor basalt context durable editor evidence fixture graph index keystroke layout manifest note preview range rebuild seed stable vault";

function noteBody(title: string, extra: string[] = []): string {
  return [
    "---",
    "fixture: prompt-parity",
    "---",
    "",
    `# ${title}`,
    "",
    `Deterministic prompt parity note. ${FIXTURE_WORD}.`,
    "",
    ...extra,
    "",
  ].join("\n");
}

function pad(index: number): string {
  return String(index).padStart(2, "0");
}

function primaryTextFiles(): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const add = (relative: string, content: string | Buffer) => {
    out.set(relative, typeof content === "string" ? Buffer.from(content, "utf8") : content);
  };

  add(
    "Projects/Project Atlas.md",
    noteBody("Project Atlas", [
      "The atlas anchors the prompt parity workspace.",
      "Second paragraph with **bold text** and a [[Projects/Alpha Plan]] link.",
    ]),
  );
  add(
    "Projects/Alpha Plan.md",
    noteBody("Alpha Plan", [
      "Alpha plan tracking for anchor rollout notes.",
      "Related: [[Projects/Beta Roadmap]].",
    ]),
  );
  add(
    "Projects/Beta Roadmap.md",
    noteBody("Beta Roadmap", [
      "Roadmap context for anchor and preview work.",
      "Related: [[Notes/Meeting Notes]].",
    ]),
  );
  add(
    "Projects/Meeting Notes.md",
    noteBody("Meeting Notes", [
      "Project meeting notes anchor decisions for the roadmap.",
      "Duplicate basename lives here to exercise folder disambiguation.",
    ]),
  );
  add(
    "Projects/Archive/Old Kickoff Notes.md",
    noteBody("Old Kickoff Notes", [
      "Archived kickoff anchor decisions from the previous cycle.",
    ]),
  );
  add(
    "Projects/Archive/2024 Retrospective.md",
    noteBody("2024 Retrospective", [
      "Retrospective anchor notes for the archive folder.",
    ]),
  );
  add(
    "Notes/Meeting Notes.md",
    noteBody("Meeting Notes", [
      "Note meeting notes anchor the weekly review.",
      "Duplicate basename lives here to exercise folder disambiguation.",
    ]),
  );
  add(
    "Notes/Reading Queue.md",
    noteBody("Reading Queue", [
      "Reading queue anchor list for the week.",
      "One item, two items, three items.",
    ]),
  );
  add(
    "Notes/Scratchpad.md",
    noteBody("Scratchpad", [
      "Scratchpad anchor thoughts and temporary context.",
    ]),
  );
  add(
    "Notes/Daily/2026-12-19.md",
    noteBody("2026-12-19", [
      "Daily anchor note for the deterministic fixture date.",
    ]),
  );
  add(
    "Notes/Long Filename With Many Words For Prompt Row Wrapping Verification And Clipping.md",
    noteBody("Long Filename With Many Words", [
      "Long filename anchor note used for prompt row wrapping parity.",
    ]),
  );
  add(
    "Notes/Quick switcher long filename wrapping verification with spaces and superlongunbrokentokenwithoutspaces_1234567890_abcdefghijklmnopqrstuvwxyz_end.md",
    noteBody("Quick switcher long filename", [
      "Long unbroken token anchor note used for prompt wrapping parity.",
    ]),
  );

  for (let i = 1; i <= 30; i += 1) {
    const name = `Reference Note ${pad(i)}`;
    add(
      `Library/${name}.md`,
      noteBody(name, [
        `Reference anchor material number ${pad(i)} for filename search.`,
        `Additional context line ${pad(i)} for content search matching.`,
      ]),
    );
  }

  add(
    "Templates/Daily Note.md",
    ["## Daily", "", "Date: {{date}}", "", "- [ ] Morning review", ""].join("\n"),
  );
  add(
    "Templates/Meeting.md",
    ["## Meeting", "", "Attendees:", "", "- [ ] Action item", ""].join("\n"),
  );
  add(
    "Templates/Project Plan.md",
    ["## Project Plan", "", "Goal:", "", "- [ ] Milestone", ""].join("\n"),
  );
  add(
    "Templates/Recipe.md",
    ["## Recipe", "", "Ingredients:", "", "- Ingredient one", ""].join("\n"),
  );
  add(
    "Templates/Weekly Review.md",
    ["## Weekly Review", "", "Highlights:", "", "- [ ] Highlight one", ""].join("\n"),
  );

  add(
    "Boards/Prompt Board.canvas",
    `${JSON.stringify(
      {
        nodes: [
          {
            id: "card-1",
            type: "text",
            x: 0,
            y: 0,
            width: 260,
            height: 120,
            text: "Prompt parity canvas",
          },
          {
            id: "card-2",
            type: "text",
            x: 320,
            y: 0,
            width: 260,
            height: 120,
            text: "Second deterministic card",
          },
          {
            id: "file-1",
            type: "file",
            x: 0,
            y: 180,
            width: 260,
            height: 160,
            file: "Projects/Project Atlas.md",
          },
        ],
        edges: [],
      },
      null,
      2,
    )}\n`,
  );

  add("Assets/diagram.png", PNG_1X1);
  add("Assets/screenshot.jpg", Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex"));
  add("Assets/cover.webp", Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8L\x0d\x00\x00\x00\x00\x00\x00\x00\x00\x00", "binary"));
  add("Assets/meeting-audio.mp3", Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "binary"));
  add("Assets/demo-video.mp4", Buffer.from("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom", "binary"));
  add("Assets/notes.txt", Buffer.from("plain text asset\n", "utf8"));

  return out;
}

function secondaryTextFiles(): Map<string, Buffer> {
  return new Map([
    ["Secondary Note.md", Buffer.from(noteBody("Secondary Note"), "utf8")],
  ]);
}

function hashFixtureFiles(files: readonly FixtureFile[]): string {
  const digest = createHash("sha256");
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of sorted) {
    digest.update(file.path);
    digest.update("\0");
    digest.update(String(file.bytes.byteLength));
    digest.update("\0");
    digest.update(file.bytes);
    digest.update("\n");
  }
  return digest.digest("hex");
}

function writeFiles(root: string, files: readonly FixtureFile[]): void {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  for (const file of files) {
    const full = path.join(root, ...file.path.split("/"));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, file.bytes);
  }
}

/** Remove and rewrite both vaults from the deterministic byte set. */
export function writeFixtureVaults(
  primaryPath: string,
  secondaryPath: string,
): FixtureVault {
  const primaryMap = primaryTextFiles();
  const secondaryMap = secondaryTextFiles();
  const files: FixtureFile[] = [...primaryMap.entries()].map(([rel, bytes]) => ({
    path: rel,
    bytes,
  }));
  const secondaryFiles: FixtureFile[] = [...secondaryMap.entries()].map(
    ([rel, bytes]) => ({ path: rel, bytes }),
  );
  writeFiles(primaryPath, files);
  writeFiles(secondaryPath, secondaryFiles);
  return {
    primaryPath,
    secondaryPath,
    files,
    secondaryFiles,
    fileCount: files.length,
    sha256: hashFixtureFiles(files),
  };
}

/** Hash the pristine fixture vault; used to verify two captures share inputs. */
export function fingerprintVault(root: string): { fileCount: number; sha256: string } {
  const files: FixtureFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        walk(full);
      } else if (stat.isFile()) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        if (!rel.startsWith(".basalt/")) {
          files.push({ path: rel, bytes: readFileSync(full) });
        }
      }
    }
  };
  walk(root);
  return { fileCount: files.length, sha256: hashFixtureFiles(files) };
}

/** Read a fixture file back (probe/test helper). */
export function readFixtureFile(fixture: FixtureVault, relative: string): Buffer | null {
  const file = fixture.files.find((entry) => entry.path === relative);
  if (file) return file.bytes;
  if (!existsSync(path.join(fixture.primaryPath, ...relative.split("/")))) return null;
  return readFileSync(path.join(fixture.primaryPath, ...relative.split("/")));
}
