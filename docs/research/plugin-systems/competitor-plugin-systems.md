# Competitor Plugin & Extension Systems

> Research conducted 2026-09-16. Sources: official docs, GitHub repos, npm packages.

---

## 1. Logseq

| Aspect                  | Details                                              |
| ----------------------- | ---------------------------------------------------- |
| **Has Plugin System?**  | ✅ Yes — full, well-documented plugin API            |
| **Technology**          | JavaScript / TypeScript (npm package `@logseq/libs`) |
| **Platform**            | Electron (ClojureScript backend); also web app       |
| **Plugin Distribution** | Built-in marketplace; manual "Load unpacked" for dev |
| **Docs**                | https://plugins-doc.logseq.com/                      |
| **Samples**             | https://github.com/logseq/logseq-plugin-samples      |
| **License**             | AGPL-3.0                                             |

### API Surface

Logseq plugins run in **sandboxed webviews** (iframes) and communicate with the host via a message-passing bridge. The SDK exposes namespaced APIs:

| Namespace            | Purpose                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| `logseq.Editor`      | CRUD blocks, navigate pages, register slash commands, intercept editor events |
| `logseq.App`         | App-level events, show notifications, prompt user input                       |
| `logseq.DB`          | Query the graph database (read-only access to notes, pages, blocks)           |
| `logseq.UI`          | Show side panels, modal dialogs, custom panels in the sidebar                 |
| `logseq.Assets`      | Read/write files in the graph's assets folder                                 |
| `logseq.FileStorage` | Persistent file storage for plugin data                                       |
| `logseq.Git`         | Git operations on the graph (for versioning integrations)                     |

### Capabilities

- Register **slash commands**, **menu items**, **shortcut keys**
- React to editor lifecycle events (block changed, page opened, etc.)
- Insert content into blocks, manipulate the outliner tree
- Display custom UI in **side panels** (right sidebar slots)
- Register custom **block buttons** and **status bar** items
- Access the **DB query** system (read blocks/pages/tags)
- Read/write files and assets

### Limitations

- Plugins are **webview-isolated** — no direct DOM access to the main editor
- Cannot modify the editor's core rendering or parsing pipeline
- No access to the Electron main process (no native OS APIs)
- Performance of message-passing bridge can lag on very large graphs
- Plugin ecosystem is active but quality varies (no automated review)

---

## 2. Notion

| Aspect                 | Details                                                        |
| ---------------------- | -------------------------------------------------------------- |
| **Has Plugin System?** | ❌ No in-app plugin system; REST API for external integrations |
| **Technology**         | REST API (any language); OAuth 2.0 / personal access tokens    |
| **Platform**           | SaaS web app; native mobile                                    |
| **Docs**               | https://developers.notion.com/                                 |
| **License**            | Proprietary                                                    |

### Integration Model

Notion does not have in-editor plugins. Instead, it provides:

1. **REST API** — full CRUD on pages, databases, users, comments, file uploads
2. **Webhooks** — subscribe to page updates, property changes, new comments
3. **Internal Connections** — static API tokens scoped to one workspace
4. **Public Connections** — OAuth 2.0 apps for marketplace distribution
5. **Personal Access Tokens (PATs)** — user-scoped tokens for scripts/CLIs

### API Surface

- Pages, Databases, Views, Data Sources, File uploads, Comments, Users
- Search endpoints, content queries
- Real-time events via webhooks
- SDKs: official JavaScript SDK (`@notionhq/client`)

### Limitations

- **No in-editor extensibility** — you can't add commands, UI elements, or change behavior within Notion
- All integrations are external: they read/write via API, never modify the Notion UI itself
- Marketplace apps are external services, not embedded plugins
- API rate limits apply; no real-time streaming API for bulk operations
- No way to embed custom UI blocks inside Notion documents (only embeds from supported services)

---

## 3. Joplin

| Aspect                  | Details                                                        |
| ----------------------- | -------------------------------------------------------------- |
| **Has Plugin System?**  | ✅ Yes — TypeScript plugin system                              |
| **Technology**          | TypeScript; plugins run in sandboxed webviews                  |
| **Platform**            | Electron (desktop); React Native (mobile); Joplin Server (web) |
| **Plugin Distribution** | Built-in plugin repository; manual install from `.jpl` files   |
| **Docs**                | https://joplinapp.org/help/api/overview                        |
| **Generator**           | `generator-joplin` (Yeoman-based scaffolding)                  |
| **License**             | AGPL-3.0                                                       |

### API Surface

Joplin plugins are npm packages that get compiled to a single `.jpl` file. The API (`joplin.plugins`) provides:

| Namespace               | Purpose                                                               |
| ----------------------- | --------------------------------------------------------------------- |
| `joplin.data`           | CRUD on notes, folders, tags, resources, and other data items         |
| `joplin.commands`       | Register and execute editor commands                                  |
| `joplin.settings`       | Register plugin settings (with UI in preferences)                     |
| `joplin.dialogs`        | Create custom dialogs (HTML-based)                                    |
| `joplin.views`          | Register sidebar panels, editor panels (content rendered in webviews) |
| `joplin.contentScripts` | Inject content scripts into the markdown editor                       |
| `joplin.fs`             | Read/write files in the plugin's data directory                       |
| `joplin.workspace`      | Monitor active editor, selection changes                              |
| `joplin.search`         | Full-text search across notes                                         |

### Capabilities

- Register **toolbar buttons**, **menu items**, **shortcut keys**
- Create **sidebar panels** with custom HTML/JS
- Create **editor panels** (similar to VS Code panels)
- Define **settings** with rich input types
- Manipulate notes, folders, tags via the data API
- Inject **content scripts** into the markdown editor
- Use **markdown-it** for custom Markdown rendering

### Limitations

- Plugins only load on **desktop** (Electron). Mobile (React Native) does not support plugins (as of 2024)
- Web app (Joplin Cloud) does not support plugins
- Plugin performance depends on webview startup cost
- The API is asynchronous and event-driven — some operations have latency
- Plugin ecosystem is smaller than Obsidian/Logseq (~1000 plugins)

---

## 4. Typora

| Aspect                 | Details                                                                     |
| ---------------------- | --------------------------------------------------------------------------- |
| **Has Plugin System?** | ❌ No plugin system                                                         |
| **Technology**         | N/A                                                                         |
| **Platform**           | Native (Electron-based internally, but distributed as closed-source binary) |
| **Docs**               | https://support.typora.io/                                                  |
| **License**            | Proprietary (paid, $14.99 one-time)                                         |

### Extension Model

Typora offers **zero extensibility** by design:

- **CSS Themes** — users can customize appearance via custom CSS files
- **HTML injection** — there's an undocumented `user_styles` approach but it's unsupported and fragile
- **No plugin API** — no way to add commands, register shortcuts, extend the editor, or interact with the rendering pipeline
- **No scripting** — no JavaScript, Python, or any scripting interface

### Limitations

- The product philosophy is minimalism: the editor does what it does, nothing more
- Customization is limited to themes and a few preferences
- No way to add export formats, integrations, or workflow automations
- No community marketplace or third-party ecosystem

---

## 5. Mark Text

| Aspect                 | Details               |
| ---------------------- | --------------------- |
| **Has Plugin System?** | ❌ No plugin system   |
| **Technology**         | N/A                   |
| **Platform**           | Electron (TypeScript) |
| **Docs**               | https://marktext.me/  |
| **License**            | MIT                   |

### Extension Model

Mark Text is a WYSIWYG markdown editor with:

- **CSS Themes** — customizable themes (Material Dark, Cadmium Light, etc.)
- **No plugin API** — no mechanism to extend the editor beyond theming
- **No scripting interface** — no JavaScript injection, no command registration
- **Built-in editor features** only (math, diagrams, etc. are hardcoded)

### Limitations

- Project has been slow to release (last major release was v0.17 in 2023, now on beta)
- No community extension ecosystem
- Cannot add integrations, custom commands, or UI modifications

---

## 6. Bear

| Aspect                 | Details                                     |
| ---------------------- | ------------------------------------------- |
| **Has Plugin System?** | ❌ No plugin system                         |
| **Technology**         | N/A                                         |
| **Platform**           | Native (Swift/SwiftUI) — macOS and iOS only |
| **License**            | Proprietary (freemium)                      |

### Extension Model

Bear provides:

- **x-callback-url scheme** — allows external apps to trigger actions (create notes, search, open notes)
- **Shortcuts integration** — Apple Shortcuts support for automation
- **Markdown import/export** — standard file interop
- **No plugin API, no extension system, no developer SDK**
- Closed source

### Limitations

- Completely closed ecosystem
- Apple-only (no Windows, Linux, web)
- No way to add commands, extend the editor, or create custom integrations beyond x-callback-url
- No community developer ecosystem

---

## 7. Craft

| Aspect                 | Details                                        |
| ---------------------- | ---------------------------------------------- |
| **Has Plugin System?** | ❌ No plugin system                            |
| **Technology**         | N/A                                            |
| **Platform**           | Native (Swift/UIKit) — macOS, iOS, iPadOS, web |
| **License**            | Proprietary (freemium)                         |

### Extension Model

Craft offers:

- **AppleScript** — basic automation via macOS scripting (read/write documents)
- **Shortcuts integration** — Apple Shortcuts for workflow automation
- **Craft Blocks SDK** — limited custom block types via Craft's native API (not public-facing)
- **No public plugin/extension API**
- **No community marketplace**
- Closed source

### Limitations

- Primarily Apple ecosystem; web version exists but is limited
- No third-party extensibility for non-Apple users
- Customization limited to templates and themes
- No developer-facing API

---

## 8. AnyType

| Aspect                 | Details                                              |
| ---------------------- | ---------------------------------------------------- |
| **Has Plugin System?** | ⚠️ Extensible via gRPC API (not traditional plugins) |
| **Technology**         | gRPC (protobuf); TypeScript client                   |
| **Platform**           | Electron (TypeScript); local-first, P2P              |
| **License**            | Any Source Available License 1.0 (open code)         |
| **Repo**               | https://github.com/anyproto/anytype-ts               |

### Extension Model

AnyType exposes a **gRPC middleware API** that allows programmatic interaction:

- **gRPC interface** — the core engine (written in Go, `anytype-heart`) exposes all operations via protobuf definitions
- **TypeScript client** — the desktop app communicates with the Go middleware via gRPC
- **AI "Agents"** — AnyType has an AGENTS.md system for defining AI-powered integrations
- **Web Clipper extension** — separate browser extension that integrates with AnyType

### API Surface

- CRUD on objects, types, relations, collections
- Full graph operations (links, backlinks, navigation)
- Search and filtering
- Peer-to-peer sync configuration
- Encryption and identity management

### Limitations

- The gRPC API is **internal** (for the client to talk to the Go engine) — there's no published SDK for third-party plugin development
- No in-editor extensibility (can't add commands, UI elements, or change editor behavior)
- The web clipper is a separate product, not a plugin system
- "AI Agents" are framework-level integrations, not user-installable plugins
- No community plugin marketplace

---

## 9. Heptabase

| Aspect                 | Details                             |
| ---------------------- | ----------------------------------- |
| **Has Plugin System?** | ❌ No plugin system                 |
| **Technology**         | N/A                                 |
| **Platform**           | Web (Electron wrapper); proprietary |
| **License**            | Proprietary (paid subscription)     |

### Extension Model

Heptabase has **no extension mechanism**:

- No plugin API, no developer SDK
- Whiteboard-centric design — custom block types are built into the product
- No way to extend the editor, add commands, or integrate external tools
- No community extension ecosystem
- Closed source, no API

### Limitations

- Completely closed product
- No extensibility for developers
- All features are built by the Heptabase team
- No integrations beyond basic import/export

---

## 10. Zettlr

| Aspect                 | Details                                                   |
| ---------------------- | --------------------------------------------------------- |
| **Has Plugin System?** | ⚠️ Limited extensibility via snippets and custom commands |
| **Technology**         | TypeScript (Electron); snippet-based extensibility        |
| **Platform**           | Electron                                                  |
| **License**            | GPL-3.0                                                   |
| **Repo**               | https://github.com/Zettlr/Zettlr                          |
| **Stars**              | 13,500+                                                   |

### Extension Model

Zettlr's extensibility is modest but academic-focused:

- **Snippets** — users can create Markdown snippets with placeholders for recurring boilerplate
- **Pandoc filters** — Zettlr integrates with Pandoc for custom export pipelines; users can add Pandoc filters for academic workflows
- **Custom CSS** — theme customization via CSS
- **Custom shortcuts** — reassignable keyboard shortcuts
- **No formal plugin system** — no API for third-party extensions, no plugin loading mechanism

### Limitations

- Academic publication focus (LaTeX, Zotero, Pandoc) rather than general extensibility
- Snippets are the primary automation mechanism — limited to text insertion
- No UI extension points (no sidebar, no status bar, no custom commands)
- Architecture is somewhat extensible (TypeScript + Electron) but no plugin runtime exists

---

## 11. Trilium Notes

| Aspect                 | Details                                                         |
| ---------------------- | --------------------------------------------------------------- |
| **Has Plugin System?** | ⚠️ Scripting-based extensibility (not traditional plugins)      |
| **Technology**         | JavaScript (backend); CKEditor5 (editor)                        |
| **Platform**           | Self-hosted (Node.js server + Electron/Java desktop); web-based |
| **License**            | AGPL-3.0                                                        |
| **Repo**               | https://github.com/TriliumNext/Trilium                          |
| **Stars**              | 37,800+                                                         |

### Extension Model

Trilium provides powerful extensibility via **scripts embedded in notes**:

- **Backend scripting** — write JavaScript code in special "script" notes; these run on the server with full access to the note database
- **Frontend widgets** — create custom UI widgets via script notes that inject HTML/JS into the sidebar
- **Custom widgets** — user-defined dashboard panels, search UIs, etc.
- **REST API (ETAPI)** — external automation via a REST API (auth via tokens)
- **CKEditor5 plugins** — the editor uses CKEditor5 with custom plugins (canvas, mind maps, spreadsheets)
- **Attribute-based system** — notes can have attributes that trigger special behaviors

### Capabilities

- Execute arbitrary JavaScript on the backend (full server access)
- Create custom frontend widgets and UI
- Register keyboard shortcuts via scripts
- Integrate with external services via HTTP calls in scripts
- Custom note types (canvas, geomap, spreadsheet, mindmap)

### Limitations

- Scripts are embedded in notes, not packaged as distributable plugins
- No plugin marketplace or formal distribution mechanism
- Scripts run with full server privileges — security risk in shared environments
- The scripting model is very powerful but not designed for third-party distribution
- Desktop clients (Electron, Java) don't support all scripting features

---

## 12. Dendron

| Aspect                 | Details                                                      |
| ---------------------- | ------------------------------------------------------------ |
| **Has Plugin System?** | ✅ VS Code extension + "Pods" extensibility                  |
| **Technology**         | TypeScript (VS Code extension)                               |
| **Platform**           | VS Code / VSCodium extension                                 |
| **License**            | Apache-2.0                                                   |
| **Repo**               | https://github.com/dendronhq/dendron                         |
| **Status**             | ⚠️ **Maintenance mode only** — active development has ceased |

### Extension Model

Dendron inherits VS Code's extension model and adds its own:

1. **VS Code Extension** — Dendron is itself a VS Code extension, leveraging VS Code's command palette, tree views, webview panels, and extension API
2. **Pods** — Dendron's proprietary data import/export mechanism
   - Pod config lives in `dendron.yml`
   - Can be extended to support new data sources
   - Built-in pods: Markdown, CSV, JSON, GitHub, Notion, Google Docs, etc.
3. **Hooks** — Dendron supports pre/post hooks on note operations
4. **Schemas** — define validation rules for note hierarchies (YAML schemas)
5. **Markdown extensions** — custom syntax like note references, hierarchical linking

### Limitations

- **Project is in maintenance mode** — no new features
- Tightly coupled to VS Code — no standalone app
- Pod extensibility requires understanding of Dendron's internal architecture
- No community plugin marketplace (relies on VS Code's marketplace for the core extension)

---

## 13. Key Patterns Across Competitors

### Summary Table

| App           | Plugin System?   | Language      | Distribution        | In-Editor Extensibility       |
| ------------- | ---------------- | ------------- | ------------------- | ----------------------------- |
| **Logseq**    | ✅ Full          | JavaScript/TS | Marketplace         | ✅ Commands, UI, data         |
| **Joplin**    | ✅ Full          | TypeScript    | Repository          | ✅ Commands, UI, data         |
| **Dendron**   | ✅ VS Code-based | TypeScript    | VS Code Marketplace | ✅ Via VS Code API + Pods     |
| **Trilium**   | ⚠️ Scripting     | JavaScript    | In-note scripts     | ⚠️ Custom widgets, backend JS |
| **AnyType**   | ⚠️ gRPC          | Protobuf/TS   | Internal API only   | ❌ No in-editor UI            |
| **Zettlr**    | ⚠️ Snippets      | TypeScript    | N/A                 | ⚠️ Text snippets only         |
| **Notion**    | ❌ API-only      | REST (any)    | External services   | ❌ No in-editor extensibility |
| **Typora**    | ❌ None          | N/A           | N/A                 | ❌ CSS themes only            |
| **Mark Text** | ❌ None          | N/A           | N/A                 | ❌ CSS themes only            |
| **Bear**      | ❌ None          | N/A           | N/A                 | ❌ x-callback-url only        |
| **Craft**     | ❌ None          | N/A           | N/A                 | ❌ AppleScript only           |
| **Heptabase** | ❌ None          | N/A           | N/A                 | ❌ Nothing                    |

### Technology Trends

1. **JavaScript/TypeScript dominates** — Logseq, Joplin, Dendron, and AnyType all use JS/TS for extensibility. This is the clear winner for Markdown editors (Electron/web-based apps).

2. **Electron apps have the strongest plugin stories** — Logseq, Joplin, and Zettlr are all Electron-based. Electron's webview architecture makes it natural to run plugin code in sandboxed iframes.

3. **Most editors have NO plugin system** — Typora, Mark Text, Bear, Craft, Heptabase, and Notion all offer zero in-editor extensibility. This is a **major gap** in the market.

4. **VS Code inheritance** — Dendron proves that building on VS Code's extension model works for PKM tools. VS Code's extension API is battle-tested and widely understood by developers.

5. **API-only ≠ plugin system** — Notion's REST API is powerful but doesn't extend the editor itself. An API is a different product than a plugin system.

6. **Scripting ≠ plugin system** — Trilium's backend JS is powerful but not distributable. A proper plugin system needs: packaging, sandboxing, discovery, and a stable API contract.

7. **Web-first is the future** — Logseq is moving to a web-first model (with local-first sync). AnyType is web-first. Heptabase is web-only. Plugin systems need to work in the browser.

### What Makes a Good Plugin System?

Based on the successful examples (Logseq, Joplin, Obsidian):

1. **Sandboxed execution** — plugins should not be able to crash the host or access arbitrary resources
2. **Stable, versioned API** — plugins should survive host updates without breaking
3. **Discovery & distribution** — a marketplace or repository for users to find plugins
4. **Developer experience** — TypeScript SDK, clear docs, sample plugins, CLI scaffolding
5. **UI extension points** — sidebar panels, toolbar buttons, menu items, custom views
6. **Data access** — read/write access to notes, metadata, and the graph
7. **Event system** — react to editor lifecycle events (block changed, page opened, etc.)

### The Gap for Basalt

Most Markdown editors either:

- Have **no plugin system at all** (majority)
- Have a **JS/TS plugin system** (Logseq, Joplin) that's sandboxed in webviews
- Leverage **VS Code's extension API** (Dendron)

If Basalt is Electron-based (or web-based), a **TypeScript plugin system with a stable, versioned API** is the clear choice. The key differentiator could be:

- A plugin system that works on **desktop AND web**
- **Real-time collaboration** awareness in the plugin API
- **First-class AI/LLM integration** points for plugins
- **Better developer experience** than Logseq/Joplin (typed APIs, dev tools, testing frameworks)
