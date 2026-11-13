# ADR-003: State-Driven Navigation Within the Workspace

**Decision (TL;DR):** Navigation is state-driven; one route `/`, tabs/panels never get URLs

**Status:** Accepted  
**Date:** 2026-04-04

## Context

Basalt is a desktop workspace app, not a web page. Early versions used URL routes for things like the graph view and settings panel, which caused back/forward navigation issues, broke tab restoration on restart, and made the URL bar meaningless in an Electron window.

## Decision

Routes are used **only** for fundamentally different application modes.

Currently the app has a single live route; inside the workspace everything is
state-driven:

- `/` → Main workspace (sidebar + tabs + editor)

First-run / vault-picker experiences are workspace state (overlays, panels),
not routes. If a genuinely distinct top-level mode ever needs a definitional
boundary, it may earn a route — but nothing in the current app does.

- Opening a file → opens a tab in the current pane
- Graph view, settings, backlinks → tabs or sidebar panels, not routes
- Split panes, active pane, panel collapse → workspace state in Zustand

Never create a route for something that should be a tab or panel.

## Consequences

- Workspace layout and navigation are fully serializable — restart restores exact state
- No URL bar nonsense in a native window
- Tab groups and split panes work naturally as state trees

* New contributors from web backgrounds instinctively reach for routes; AGENTS.md must reinforce this
* Deep-linking to specific notes must go through workspace state APIs, not URLs
