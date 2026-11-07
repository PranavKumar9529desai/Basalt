# Method

How a comparison document is produced, and the rules that keep it from becoming
the manual loop it replaces.

## 1. Evidence classes

Borrowed from the RE corpus so both sides speak the same language.

| Class | Meaning                                                                                    |
| ----- | ------------------------------------------------------------------------------------------ |
| `[S]` | static observation on an unmodified asset — a line in `app-1.14.4.css` or in a Basalt file |
| `[R]` | recovered-code inference — deobfuscated bundle, identifiers may be rewritten               |
| `[I]` | inference combining anchored facts; must name the facts it combines                        |
| `[U]` | unknown — no evidence; say so instead of guessing                                          |

A claim without an anchor is `[U]`. There is no fifth class for "it felt wrong
on screen".

## 2. Two sides, two kinds of truth

|        | Obsidian                         | Basalt                       |
| ------ | -------------------------------- | ---------------------------- |
| Source | recovered bundle (Wakaru output) | canonical source             |
| Trust  | behavioral reference             | authoritative for our code   |
| Use    | read to derive a **spec**        | read and, in Phase C, edited |

Obsidian is proprietary. We derive rules from it; we never paste its code or
CSS into `crates/`, `packages/`, or `apps/`. A document may quote a short CSS
declaration for evidence (that is fair use of a fact), never a block.

## 3. Anti-cargo-cult rule

Obsidian carries ten years of debt it cannot remove: vendored CodeMirror 5
shims, a frozen plugin API, an old Electron, a flat 1000-token namespace. Some
of what it does is legacy, not wisdom.

Every finding must therefore end in one of three verdicts:

- **Port** — the reason is a user-visible invariant (spacing rhythm, table
  sizing, hit targets). Implement natively in Basalt.
- **Adapt** — the intent is right, our architecture expresses it differently
  (e.g. Basalt's 3-layer token model instead of Obsidian's flat namespace).
- **Reject** — record why, so the same question is not reopened next month.

A document with no `Reject` entries has not been written honestly.

## 4. Phase discipline

Phases A and B are **read-only** for product code. No agent in this phase edits
`crates/`, `packages/`, or `apps/` — the earlier failures all came from an agent
fixating on one bug instead of surveying the domain. Phase C is where edits
happen, batched by shared root cause.

## 5. Mechanical first, judgement second

Before a document is written, the domain's question should already be
answerable by a script:

| Domain question                               | Mechanical artifact                                          |
| --------------------------------------------- | ------------------------------------------------------------ |
| Which tokens exist on each side?              | `scripts/compare/tokens.mjs` → `data/*.json`                 |
| Which selectors target the editor?            | planned: selector inventory                                  |
| Which UI strings/commands/settings exist?     | planned: string + schema extraction                          |
| What does a rendered note actually look like? | CDP: `--remote-debugging-port` on Obsidian, `9222` on Basalt |

Generated tables live between `<!-- generated:begin -->` / `<!-- generated:end -->`
markers and are replaced by the script. Prose lives outside them. Running the
script twice must not change the file (`--check` enforces it).

## 6. Runtime evidence is the ceiling

Token/selector parity is not visual parity. Any claim about _rendered_ size,
spacing, or colour is `[I]` at best until measured. The instrument is CDP
against a real Obsidian window with the same note open in both apps; the Basalt
side already has harness support (`dev:watchdog`, `dev:editor-benchmark`).

Without that measurement, a document says: "Obsidian's rule is X `[S]`;
Basalt's rule is Y `[S]`; the rendered difference is `[U]`."

## 7. Producing a document

1. Pick a row from `00-INDEX.md`. Read its listed artifacts, not the whole bundle.
2. Run the relevant `scripts/compare/*` pass; extend it if the domain needs data
   that is not yet mechanical.
3. Write per finding: **What Obsidian does** `[class]` · **What Basalt does**
   `[class]` · **User-visible delta** · **Verdict** (Port/Adapt/Reject) ·
   **Blast radius** (layer + files) · **Priority**.
4. Close with `Unknowns` — what this document could not establish.
5. Update the register in `00-INDEX.md`.

## 8. Non-goals

- Rewriting Basalt to mirror Obsidian's structure.
- Porting Obsidian plugin-API surface area.
- Benchmarking thresholds: those stay with `basalt-benchmark-workflow`, at 25k
  notes, per `AGENTS.md`.
