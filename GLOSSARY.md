# Basalt Glossary

Basalt is an Obsidian-class desktop Markdown workspace. This glossary is the
canonical vocabulary for its domain — the concepts humans and agents use to
describe vaults, notes, workspaces, plugins and the dev instruments agents use
to verify them. One concept, one word: the terms
below are reserved, and new synonyms are not introduced.

Definitions here describe concepts, not code. Reserved-vocabulary rules live in
[`CONVENTIONS.md`](./CONVENTIONS.md) §1, implementation detail in
[`docs/conventions/`](./docs/conventions/), and architectural decisions in
[`docs/adr/`](./docs/adr/).

## Workspace model

**workspace**:
The top-level desktop container governing the outer grid: ribbon, side docks, split tree and status bar.

**split**:
A container dividing screen space along a horizontal or vertical axis with a sash.

**pane**:
A tab container in the split-layout tree — the geometry node that holds a set of tabs.
_Avoid_: group, panel

**tabs**:
The container within a pane that holds an ordered list of tab items and the active-tab pointer.

**tab**:
An open item in a tab strip.

**leaf**:
An individual view host within a pane, rendering the active view component — Markdown, Canvas, Graph or Kanban.
_Avoid_: editor type, content kind

**view**:
A side-dock panel, in the VS Code sense, distinct from a leaf.
_Avoid_: panel, sidebar tab

**base file**:
A vault file holding named database views and their configuration. It is a vault asset, not a note or a dock view.

**base view**:
One named configuration inside a base file. A base file may hold several; the first is the default. A base view chooses a presentation such as table, cards, list, or kanban.

**base leaf**:
The leaf that renders a base file. A base leaf shows one base view at a time.

**base property**:
A column candidate available to a base view, drawn from the file surface or from properties present in the vault.

**base result**:
The rows, columns, groups, summaries, and honest counts produced for one base view.

**config patch**:
A typed, explicit description of a change to one base view. An omitted field leaves the setting unchanged; an explicit null clears it.

**partition tree**:
The normalized relational representation of splits and panes that describes layout geometry with constant-time lookups.

**self-healing normalizer**:
The invariant process that prunes dead branches, unwraps single-child splits and keeps partition fractions summing to one.

**drag shield**:
The transparent full-viewport veil used during tab drags to stop sandboxed iframes and editors stealing pointer capture.

**canonical document authority**:
The principle that dirty state, title and disk synchronization are keyed by canonical path, keeping cloned tabs consistent.

**bench pane**:
The dedicated pane where benchmark runs mount their fixture leaves, isolated from the user's panes.

**ribbon**:
The far-left quick-access bar.

**dock**:
A collapsible side-panel host. Its content surface is the only concept permitted to carry the "panel" suffix.
_Avoid_: sidebar, side panel

**dock group**:
A named cluster of views hosted by a dock.

**header band**:
The top row of the workspace grid.

**active note**:
The note open in the focused tab.

## Command model

**command**:
A registered action with an id, a title and an execute function.

**keybinding**:
A hotkey bound to a command, resolved under when-clauses.

## Note model

**note**:
A Markdown file in the vault, distinct from a canvas, drawing or board.
_Avoid_: doc, file

**vault**:
The root folder of notes.

**frontmatter**:
The YAML block at the top of a note.

**wikilink**:
An inline `[[note]]` link; the source of graph edges and backlinks.

**embed**:
A `![[...]]` live rendering of media or another note.
_Avoid_: attachment

**backlink**:
An inbound wikilink to a note.

**inline title**:
The note title derived from its first heading; the rename surface.

## Tag model

**tag**:
A `#tag` token in a note.

**tag key**:
A tag's canonical identity — normalized, lowercase and slash-separated. The spelling in a note is display data.
_Avoid_: normalized tag, canonical tag

**tag segment**:
One slash-delimited component of a tag key.

**child tag**:
A tag key that extends another.
_Avoid_: subtag, nested tag

**tag pattern**:
A parsed tag search operand: subtree, descendants or leaf.

**tag query**:
A parsed search expression made up of tag patterns.

**tag index**:
The derived in-memory tree of tags, their counts and their reverse mapping to notes.
_Avoid_: tag cache, tag registry

**tag record**:
User-owned data for a tag — display casing, colour, description and pinned state.
_Avoid_: tag metadata, tag settings

**tag view**:
The dock view that lists tags.

**tag browser**:
A tag view scoped to notes rather than tags.

## Task model

**task**:
A checkbox line carrying signifiers.

**signifier**:
An emoji marker on a task line — priority, date, recurrence, id or dependency. Emoji is the data format, not the rendered glyph.

**kanban board**:
A note whose frontmatter declares it a board.

**daily note**:
A dated note opened from the calendar or by command.

## Query model

**DQL query**:
A fenced dataview block that runs a query against the vault.
_Avoid_: SQL

**query value**:
A typed column value, including lists and three-valued logic.

## Knowledge model

**graph**:
The network of links between notes.

**graph node type**:
The fill role a graph node draws — note, tag, attachment, unresolved or focused.
_Avoid_: glyph, silhouette

**graph series**:
The derived categorical hues used by the tag, folder and cluster colour modes.
_Avoid_: palette, colors

**canvas**:
A spatial note in the JSON Canvas format.
_Avoid_: viewport

**node**:
A persisted canvas entity — text, file, link or group. Distinct from a card.

**card**:
The rendered panel for a canvas node.

**ghost**:
The uncommitted preview shown during a canvas connect or widget drag.

**scene**:
The full canvas runtime surface: its state, save funnel and verbs.

**guideline**:
The alignment line shown while dragging a card near other cards.

**snap**:
The settled position adjustment and guideline trigger during a canvas drag.

**drawing**:
A note in the Excalidraw format.

**index**:
The full-text and fuzzy search index over the vault.

**warm boot**:
The cache-backed startup path, as opposed to a cold scan of the vault.

## Plugin model

**plugin**:
A sandboxed component that contributes to the same registries as first-party features.
_Avoid_: extension, addon, add-on

**plugin host**:
The runtime that discovers, loads and unloads plugins.
_Avoid_: plugin engine, plugin manager

**WIT world**:
The versioned typed contract defining what a plugin may import and export.
_Avoid_: contract, interface, SDK, plugin API

**capability**:
A named permission granted to a plugin and enforced by the host.
_Avoid_: permission, scope, entitlement

**guest SDK**:
The author-facing bindings and helpers used to build plugins.
_Avoid_: plugin SDK, plugin API

**plugin port**:
A host-side interface that decouples the plugin host from the app environment.
_Avoid_: host interface, backend seam

**plugin adapter**:
The app-side implementation of a plugin port.
_Avoid_: port impl, plugin bridge

**CM6 extension bridge**:
The path from a plugin's declarative editor extension spec to a real editor extension.

**leaf UI bundle**:
A plugin's self-contained web renderer, mounted in a sandboxed iframe. It is the only way a third party ships leaf pixels.
_Avoid_: plugin frontend, leaf app

**plugin iframe host**:
The generic container that mounts a leaf UI bundle in isolation and bridges messages to and from the app.
_Avoid_: webview container, plugin frame

## Paste model

**paste mode**:
The rich-paste flavor chosen for a paste — smart, keep-formatting or plain-text.

**paste cleaning**:
Always-on removal of terminal and UI artifacts from pasted text, without rewriting content.

**format paste**:
The command that reconstructs Markdown structure from terminal-flattened text on top of safe cleaning.

**widget carving**:
Splitting a paste that would become one HTML widget into Markdown residue and smaller widget islands.
_Avoid_: HTML splitting, fragment extraction, widget chopping

**widget island**:
One carved, self-contained document embedded in the note. Distinct from a widget asset, the whole-paste fallback.

## Icon model

**glyph**:
An in-repo SVG drawing with no library dependency.

**glyph registry**:
The single table of glyph geometry and semantic names.

**icon**:
A semantic name in the glyph registry.
_Avoid_: third-party icon component, icon library

## Agent tooling

Named dev instruments are proper nouns, not domain terms: `Lens` (editor
recorder), `Watchdog` (performance guard) and `Witness` (video recorder) are
documented in `scripts/agent/README.md`.

**agent tool**:
A named, schema-described capability the running app exposes to a coding agent; it reads or drives the app's own stores, commands and IPC endpoints, never the DOM.
_Avoid_: debug hook, dev command, CDP script

**tool registry**:
The dev-only handle that installs the agent tool catalog and dispatches tool calls from inside the app.
_Avoid_: agent runtime, dev bridge

**agent tool catalog**:
The single descriptor table — name, description, schema, annotations, runtime tag and mutating flag — that the registry, CLI and docs check all read.
_Avoid_: tool list, tool manifest

**runtime tag**:
Where an agent tool executes: in the renderer, or in the CLI over CDP.
_Avoid_: execution mode, tool kind

**scenario**:
A scripted sequence of agent-tool calls that ends in one verdict.
_Avoid_: test, suite, flow

**probe**:
An agent tool that measures the cost or timing of one action — frame gaps, paint, commits, widget lifecycle — rather than reading state.
_Avoid_: benchmark, profiler, metric

**verdict**:
The pass/fail summary a scenario reports after its checks.
_Avoid_: report, result, output

**screenshot**:
A still image an agent captures from the running app's viewport or one element, used for visual sign-off.
_Avoid_: shot, snap, capture (as a noun)

**video**:
A motion artifact an agent records from the running app for human review; it shows what happened but never establishes a claim.
_Avoid_: clip, recording (as the artifact), film, screencast
