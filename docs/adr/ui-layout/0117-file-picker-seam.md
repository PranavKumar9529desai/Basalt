# One file picker seam

> **Amended by [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md) and [ADR-0151](0151-vanilla-ui-signals-basalt-view.md):**
> pickers are host-owned presentation controllers mounted through `OverlayHost`;
> the `ViewServices`/`PickerServices` service-bag pattern is removed. One
> picker seam and caller-owned confirmation stand.

All file pickers — the quick switcher, the canvas note picker and the canvas asset picker — share one file picker module and selection controller: chrome, keyboard, focus and accessibility live in one place, while each caller defines its candidates and what confirming one means. Candidate sources are installed by the shell through the same service-bag pattern as view services (ADR-0011), so features never import one another and the shell wires the canonical sources once. A picker is not a view and is not registered in the view registry.

**Considered Options**

- A single globally mounted picker with named bindings was rejected: a canvas confirmation is per scene and per pane, so the shell would need active-leaf resolution, and modal isolation still requires one instance per calling surface.
- A picker registry was rejected: there is one canonical source for notes and one for assets, so a registry would add global mutable state without a second caller to justify it.
