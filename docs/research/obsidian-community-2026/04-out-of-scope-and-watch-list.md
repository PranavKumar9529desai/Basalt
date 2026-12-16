# 04 — Out-of-Scope Cloud/Team Domains & Pragmatic Local-First Watch List

> **Purpose:** The two December 2026 research reports identify three major cloud/collaboration churn drivers in Obsidian (**Multiplayer/Web**, **Publishing/Sharing**, and **Sync**) alongside mobile apps. Per Basalt's local-first desktop positioning ([README.md](../../../README.md)), these are **explicitly deferred** so they don't dilute desktop core execution.
>
> This document records *what* the community is asking for in those domains, *why* they're deferred, and the **low-cost local-first compromises** Basalt *can* offer without running cloud servers.

---

## 1. Real-Time Multiplayer Collaboration & Web Client (Ranked #8 Gap)

### What Users Are Experiencing in Obsidian
- **High Churn for Teams/Clients:** *"As it is now, Obsidian is for PKM for one person. And it could be SO SO much more."*
- **Obsidian for Web** is one of the highest-traffic requests on the entire forum (**248 replies, 268,018 views**, active Oct 2026), driven by users on locked-down corporate laptops and collaborators who don't install desktop apps.
- **Multiplayer Stalled:** Moved from "Active" back to "Planned" on Obsidian's roadmap. Third-party CRDT plugins (**Relay.md** ~68k downloads / 10k+ registered users; **Peerdraft** ~12.4k) prove real demand for selective-folder Yjs co-editing, though self-hosting is enterprise-gated and Excalidraw multiplayer is still absent.
- **Review Comments:** Users also request inline margin comments / CriticMarkup (`forum.obsidian.md/t/support-critic-markup/18485`) and private comments on shared notes (`private-comments-on-note/51874`).

### Basalt Posture
- **Defer:** Real-time CRDT multiplayer and a hosted web client require cloud relay infrastructure, conflict-resolution UX, and account systems outside Basalt's local-first desktop mission.
- **Local-First Compromise Worth Considering Later:** Support **CriticMarkup / local margin review comments** in the editor (pure Markdown/sidecar, useful even for solo editing and Git-based team reviews).

---

## 2. Granular Sharing & Publishing (Ranked #14 Gap)

### What Users Are Experiencing in Obsidian
- **The "Share One Note With a Normal Person" Wall:** Obsidian has no native way to share a single note (with embedded images, callouts, Mermaid, and Bases) to a non-Obsidian reader without buying full Obsidian Publish ($8–$10/mo). The **Share Note** plugin thread logged **171 replies and 24,726 views**.
- **Obsidian Publish Limitations:** Only supports a single site-wide password—no per-folder passwords (`70 replies, 7,249 views`), no public landing page with gated inner sections, no per-user auth/SSO/subscriber paywalls, and no native Bases/Canvas rendering yet.

### Basalt Posture
- **Defer:** Hosted publishing platforms, authentication, and subscriber paywalls.
- **Local-First Compromise (High Value, Zero Cloud):**
  - **One-Click Self-Contained HTML Snapshot Export:** Export a single note (or folder) as a standalone, theme-styled `.html` file with embedded images, Mermaid diagrams, Callouts, and rendered DQL/Base tables—easy to email, drop in Slack, or host on GitHub Pages/Netlify with zero backend.
  - **Publication-Grade PDF & `.docx` Export:** Directly solves the "send a clean doc to my boss/client/professor" workflow.

---

## 3. Sync Reliability, Limits & Pricing Friction (Ranked #15 Gap)

### What Users Are Experiencing in Obsidian
- **Spurious Single-Device Conflicts:** Even after v1.9.10 added conflict-file mode and v1.12 added Headless Sync, users hit spurious conflict files on single-device edits during network blips (`forum.obsidian.md/t/obsidian-sync-conflict-file-generated/108029`, tagged `repro`, `important`).
- **Silent Size-Limit Skips:** Files over 5 MB (Standard) or 200 MB (Plus) fail silently while the UI reports "Fully Synced" (`log-when-files-wont-sync-due-to-size-limits/62442`).
- **No Visual Side-by-Side Merge UI** and no on-demand attachment placeholders.
- **Workarounds:** Massive adoption of **Obsidian Git (3.18M downloads, #6 lifetime)** and **Self-hosted LiveSync (949k downloads)**.

### Basalt Posture
- **Defer:** Running a hosted sync service.
- **Local-First Compromise (High Value for Git / Syncthing / iCloud Users):**
  - Ensure Basalt's external file-change conflict banner (`ConflictBanner`) offers a **clean visual side-by-side diff & merge UI** when external sync tools (Git, Syncthing, Dropbox, OneDrive) modify an open note.
  - Keep `.basalt/` internal state cleanly separated from vault content so external sync tools never choke on cache/index churn.

---

## 4. Local Vault Encryption at Rest (Niche Privacy Churn Driver)

### What Users Are Experiencing in Obsidian
- Privacy-sensitive users on `r/Anytype` and HN occasionally skip Obsidian because `.md` files sit unencrypted on disk.
- **Architectural Tension:** Encrypting `.md` files breaks external editors, Git diffs, ripgrep, and CLI/AI agents.

### Basalt Posture
- **Defer:** Full-vault encryption conflicts with plain-Markdown interoperability. If ever revisited, scope it strictly to **opt-in encrypted notes/folders** (or OS-level disk encryption guidance) rather than mandatory vault encryption.

---

## Source Snapshot Reference

The synthesis across this directory (`README.md` and `01`–`04`) is derived from two December 2026 deep-research runs covering:
- **Official Obsidian:** Changelogs through Desktop v1.16.0 Catalyst (Dec 2, 2026), Official Roadmap, and `forum.obsidian.md` Feature Requests / Bug Reports.
- **Plugin Registry & GitHub Trackers:** Sept 2026 registry install audits (7,893 plugins / ~150M installs) and GitHub issue trackers for *Excalidraw*, *Templater*, *Dataview/Datacore*, *Tasks*, *TaskNotes*, *Kanban*, *Projects*, *QuickAdd*, *Omnisearch/Text Extractor*, *Calendar/Periodic Notes*, *Full Calendar*, *Outliner*, and *Zoom*.
- **External Communities:** `r/ObsidianMD`, `r/PKMS`, `r/productivity`, `r/bearapp`, `r/capacitiesapp`, `r/Anytype`, `r/logseq`, `r/TanaInc`, `r/emacs`, `r/linux`, `r/macapps`, Hacker News, YouTube departure post-mortems, and independent Substack/Medium essays.
