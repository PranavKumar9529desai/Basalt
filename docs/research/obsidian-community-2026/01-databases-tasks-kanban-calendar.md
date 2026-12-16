# 01 — Databases, Tasks, Kanban & Calendar (The Power-Vault Engine)

> **Strategic Theme:** Obsidian's 2025–2026 core releases (*Bases* v1.9–v1.15, *Bases Kanban* v1.14) solved basic YAML table/board views but exposed a deep structural split between file-level metadata and sub-file work—right as the top community plugins (**Dataview #3**, **Calendar #7**, **Kanban #9**, **Projects**, **Full Calendar**, **Metadata Menu**) stalled or entered archival.
>
> **Basalt's Existing Foundation:** Native Rust DQL & `.base` views, native Tasks, native `.kanban.md` Kanban, and native Calendar + Daily Notes (`.ics` import).

---

## 1. Sub-File & Inline Data in Bases/DQL (Ranked #1 Overall Gap)

### What Users Are Experiencing in Obsidian
- **The File-Only Wall:** Obsidian's native *Bases* only queries files and YAML frontmatter. It cannot query or display inline Markdown checkboxes (`- [ ]`), bullet list items, inline `key:: value` fields, or note body prose.
- **Why Obsidian Won't Fix It Soon:** Co-founder Licat stated that Obsidian's `MetadataCache` records only task locations (not task text) and scanning file bodies in JS would degrade Bases' performance.
- **Community Fallout:** Users are forced into an artificial binary choice:
  - Stay on **Dataview** (maintenance mode, 642 open issues, read-only tables, DOM flicker on refresh `#2347`, synchronous render stalls `#1226`, 100–200% CPU spikes on ~9k-note vaults `#1280`, redundant startup disk reads `#2681`).
  - Or migrate every single errand into a separate `.md` file (fueling **TaskNotes** to 1.66M downloads in 2026, while meeting-note/journal users reject one-note-per-task bloat and build fragile bridges like **Tasklines** and **Operon**).
- **Evidence:** `forum.obsidian.md/t/bases-support-for-tasks/103074`, `dataview-vs-bases/113073`, `dynamic-views-will-inline-fields-be-included/92313`, `tasklines-your-inline-checkbox-tasks-in-bases/122178`.

### Concrete Feature Directions for Basalt
1. **Unified Sub-File Index in Rust:** Index inline `- [ ]` tasks (text, status, dates, priority, recurrence, parent heading/section) and inline `key:: value` fields alongside YAML frontmatter in Rust so `.base` views and DQL queries treat **inline tasks and file-level task notes identically** with sub-5ms query latency.
2. **Inline Editing in Query & Base Tables:** Editing a cell (status, due date, priority, property) in a DQL/Base table writes back cleanly to either the YAML frontmatter or the inline task line without DOM flicker or scroll jumping.
3. **Custom Non-Alphabetical Grouping & Conditional Formatting:** Let users define explicit sort/group order (e.g., `Urgent → High → Medium → Low` or `Backlog → In Progress → Done`) and conditional cell/row colors without emoji or invisible-HTML hacks.
4. **Bases Table Ergonomics (Fixing Obsidian's #1 UI Complaints):**
   - Opt-in **auto-wrapping row/card heights** so long titles and multi-line text aren't truncated.
   - **Frozen first column** on wide horizontal tables.
   - **Number formatting** (currency, percentages, decimals) and **reusable global formulas**.
   - **Static Markdown / Export serialization** so Base/DQL views render cleanly in PDF/HTML exports.

---

## 2. True Relational Databases, Rollups & Single-File Tables (Ranked #10 Gap)

### What Users Are Experiencing in Obsidian
- **Notion Migration Blocker:** *"Notion's relations and rollups is the only thing I find lacking about Bases and the only reason I still have Notion."* While Bases supports `asFile()` lookups in formulas, users find the formula box cramped and non-visual, with no point-and-click **two-way Relation** or **Rollup** columns and no way to bind a dropdown dynamically to records in another Base.
- **File Proliferation for Structured Datasets:** One-file-per-row breaks down for 1,000+ row logs (expenses, CRM contacts, vocab decks, inventory)—changing a schema touches thousands of files.
- **Evidence:** `forum.obsidian.md/t/bases-relations-between-notes-from-other-bases/102421`, `r/ObsidianMD` ("Can Bases actually replace Notion?", "I built a Notion-like database plugin", "Databases where ALL the data is in one file"), `r/Anytype` churn threads.

### Concrete Feature Directions for Basalt
1. **Visual Relation & Rollup Builder:** Let users define a Relation property bound to another Base/folder/tag (auto-populating the picker dropdown) and point-and-click Rollups (count, sum, avg, unique, latest) that serialize cleanly to `.base` YAML formulas under the hood.
2. **Optional Single-File Table / CSV Data Sources:** Allow a `.base` view to target a Markdown table, CSV file, or YAML array inside a single file—preventing file proliferation for lightweight tabular datasets while staying 100% plain-text and local-first.

---

## 3. Two-Dimensional Kanban & Unified Task Execution (Ranked #4 Gap; #1 Split-Stack Churn Driver)

### What Users Are Experiencing in Obsidian
- **Abandonment Crisis:** `obsidian-kanban` (#9 lifetime, ~3.3k stars) was archived with **551 open issues**; `obsidian-projects` was archived July 2025.
- **Obsidian's v1.14 Bases Kanban Fell Short:** Immediately after launch (Oct 2026), users flagged four missing essentials:
  1. **No horizontal swimlanes** (second grouping axis: priority, assignee, epic, project).
  2. **Vanishing empty columns** (removing the last card deletes the column; the "Hide empty columns" toggle was removed in v1.14.3 as broken).
  3. **No inline card editing** (must open the note to toggle checkboxes or change dates/status) and read-only cards when grouped by formulas.
  4. **No WIP limits, column colors, card archiving, subtask progress bars, or drag-and-drop Undo/Redo** (`obsidian-kanban#1176`).
- **Task Split-Stack Churn:** High-engagement `r/ObsidianMD` threads (*"I finally gave up on tasks in Obsidian, what are you using?"*, 235 upvotes / 281 comments) show users fleeing to Todoist, TickTick, Linear, and Things 3 because:
  - Inline emoji syntax (`📅 🔁 ⏫`) clutters prose and drops items from queries (breaking trust).
  - ~3,000+ inline tasks cause CPU stuttering.
  - No native desktop reminders/notifications, no bulk date shifting, and no clickable task-dependency navigation (`obsidian-tasks#3212`, `#4092`, `#4151`).
  - Zero interoperability between inline tasks, Kanban boards, and Calendar views.

### Concrete Feature Directions for Basalt
1. **Upgrade Native Kanban to 2D Project Boards:**
   - **Configurable Swimlanes** (collapsible horizontal rows; 2D drag-and-drop updates both column and row properties atomically).
   - **Persistent Empty Columns** defined by explicit schema/enum values, with **WIP limits** (visual warning on overflow), **column colors**, and **persistent manual intra-column card ordering**.
   - **Inline Card Actions:** Toggle subtasks, edit due dates/priority/tags directly on cards, show **subtask progress bars**, and support **cross-board card moves** + full **Undo/Redo**.
   - **Dual Backing Modes:** Support *both* single-file `.kanban.md` boards (lightweight checklist cards, zero file bloat) *and* query/Base-backed boards (project notes + inline tasks).
2. **Close the 30-Second Task Friction Loop:**
   - **Bulk Task Operations:** Multi-select tasks to reschedule/push back due dates, change priority, or batch-complete.
   - **Clickable Task Dependencies & Subtask Rollups:** Click a dependency icon to jump to the blocking task; cascade parent/subtask progress.
   - **Native Desktop Notifications / Reminders:** Optional OS-level due-time alerts for scheduled tasks (local, zero cloud).

---

## 4. Native Calendar, Full Periodic Notes & Timeline Views (Ranked #6 Gap)

### What Users Are Experiencing in Obsidian
- **Abandoned Core Dependency:** Liam Cain's **Calendar (#7 lifetime)** and **Periodic Notes** plugins have been unmaintained for **>4 years** (171 open issues), and **Full Calendar** is archived—yet over a million users rely on them (`r/ObsidianMD` 236-upvote thread calling for them to become core).
- **Missing Time Views:** Obsidian's Calendar view for Bases is still "Planned" (Dec 2026). Users specifically ask for:
  - **Multi-day date ranges** (`start_date` → `end_date`) rather than single-day pins.
  - **Rolling "around today" calendar views** (continuous weeks centered on today, avoiding awkward month-end walls).
  - **Drag-and-drop time-blocking** (dragging tasks onto time slots).
  - **Weekly, Monthly, Quarterly, and Yearly Periodic Notes** as first-class peers to Daily Notes.
  - **Timeline / Gantt view** for project dependencies (`forum.obsidian.md/t/bases-view-todos-as-gantt/108297`, 471-upvote Reddit showcase).

### Concrete Feature Directions for Basalt
1. **Expand Daily Notes → Full Periodic Notes:** Native Weekly, Monthly, Quarterly, and Yearly notes with configurable templates, folders, and click-to-open navigation from the Calendar sidebar.
2. **Upgrade Native Calendar Leaf:**
   - Support **multi-day date ranges** (`start`–`end`) from YAML frontmatter and task metadata.
   - Add a **Rolling Window mode** (e.g., 2–4 continuous weeks centered on today).
   - Enable **drag-and-drop task time-blocking** from the Tasks pane/query onto Calendar day/week slots (writing back the scheduled date/time cleanly).
3. **Timeline / Gantt View (Phase 2):** Add a lightweight Timeline/Gantt view over `.base` / DQL results using `start_date`, `end_date`, and dependency links.
