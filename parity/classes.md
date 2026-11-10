# Class-name gap

408 class names appear in the reference bundle; 191 appear in our sources; **11 are shared**.

The 397 names only the reference emits are the reason its stylesheet cannot apply to us: those rules target selectors that never exist in our DOM.

## Shared (our CSS can rely on these)

`callout-fold` · `callout-icon` · `callout-title` · `callout-title-inner` · `cm-contentContainer` · `cm-fold-indicator` · `cm-sizer` · `is-collapsed` · `is-resizing` · `task-list-item` · `task-list-item-checkbox`

## Reference-only (aliasing candidates)

| Class                    | Uses in bundle |
| ------------------------ | -------------: |
| `is-active`              |             69 |
| `mod-error`              |             42 |
| `mod-cta`                |             38 |
| `is-loading`             |             30 |
| `mod-loading`            |             26 |
| `is-grabbing`            |             25 |
| `is-selected`            |             25 |
| `mod-warning`            |             24 |
| `mod-lg`                 |             20 |
| `list-item-part`         |             18 |
| `mod-toggle`             |             18 |
| `mod-active`             |             15 |
| `is-focused`             |             14 |
| `mod-complex`            |             14 |
| `is-dragging`            |             12 |
| `is-disabled`            |              9 |
| `cm-line`                |              8 |
| `is-being-dragged`       |              8 |
| `is-being-dragged-over`  |              8 |
| `list-item`              |              8 |
| `mod-destructive`        |              8 |
| `mod-scrollable-content` |              8 |
| `mod-slider`             |              8 |
| `callout-content`        |              7 |
| `is-being-renamed`       |              7 |
| `is-flashing`            |              7 |
| `is-highlighted`         |              7 |
| `is-invalid`             |              7 |
| `mod-empty`              |              7 |
| `mod-raised`             |              7 |
| `mod-success`            |              7 |
| `cm-blink`               |              6 |
| `cm-iso`                 |              6 |
| `is-match`               |              6 |
| `is-screenshotting`      |              6 |
| `is-swiping`             |              6 |
| `markdown-rendered`      |              6 |
| `formatting-link-end`    |              5 |
| `hmd-internal-link`      |              5 |
| `is-close`               |              5 |
| `is-dismissing`          |              5 |
| `is-editing`             |              5 |
| `is-enabled`             |              5 |
| `is-readable-line-width` |              5 |
| `is-text-garbled`        |              5 |
| `is-themed`              |              5 |
| `is-unresolved`          |              5 |
| `list-bullet`            |              5 |
| `markdown-embed`         |              5 |
| `mod-disabled`           |              5 |
| `mod-no-match`           |              5 |
| `mod-secondary`          |              5 |
| `mod-top`                |              5 |
| `is-connecting`          |              4 |
| `is-cut`                 |              4 |
| `is-hidden`              |              4 |
| `is-left-column-open`    |              4 |
| `is-loaded`              |              4 |
| `markdown-embed-content` |              4 |
| `mod-hidden`             |              4 |
| … 337 more               |                |

## Ours-only (no reference equivalent)

`cm-live-hide` · `cm-task-checkbox` · `cm-math-error` · `cm-dql-content` · `cm-dql-empty` · `cm-dql-footer` · `cm-live-frontmatter` · `cm-live-frontmatter-fence` · `cm-live-heading-7` · `cm-task-checkbox--pending` · `cm-task-content` · `cm-task-table-muted` · `cm-dql-error` · `cm-embed-drawing-loading` · `cm-embed-drawing-svg` · `cm-fm-key` · `cm-fm-value` · `cm-live-frontmatter-key` · `cm-live-heading-1` · `cm-live-heading-2` · `cm-live-table` · `cm-math-loading` · `cm-mermaid-svg` · `cm-task-checkbox-input` · `cm-task-error` · `cm-task-list` · `cm-task-table` · `cm-task-tag` · `cm-task-toolbar-item--reverse` · `cm-task-toolbar-sep` · `is-copied` · `is-failed` · `cm-block-id` · `cm-callout-fold` · `cm-callout-header` · `cm-code-flair` · `cm-code-flair-icon` · `cm-code-flair-lang` · `cm-dql-date` · `cm-dql-list`
