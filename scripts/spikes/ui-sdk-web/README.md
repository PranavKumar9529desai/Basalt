# `@ui-sdk/web` spike (T03 / #602)

Throwaway, isolated probe for the official `@ui-sdk/web` adapter against the
pinned `@ui-sdk/core` renderer seam. This directory is not a workspace package
and is not imported by production code or manifests.

Pinned versions (`0.1.0-beta.24`, matching production `@ui-sdk/core`):

```bash
cd scripts/spikes/ui-sdk-web
npm install --no-package-lock
npm run probe
```

`node_modules/` and the local lockfile are ignored and not committed. The probe
exercises one shell toggle (`Pin sidebar`) for agent snapshot/query/action
parity, dynamic state updates, keyboard/accessibility semantics, cleanup and
reparent/disconnect behavior, bundled size against the core renderer seam, and
records jsdom environment gaps. Decision and evidence:
[`docs/improvements/final-workspace-architecture/decisions/ui-sdk-web-spike.md`](../../../docs/improvements/final-workspace-architecture/decisions/ui-sdk-web-spike.md).
