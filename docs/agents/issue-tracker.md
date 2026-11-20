# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues in
`PranavKumar9529desai/Basalt`. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with the appropriate `--label` / `--state` filters.
- **Sub-issues**: `gh issue create --parent <parent> ...` or `gh issue edit <parent> --add-sub-issue <child>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`. Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`), not the `#number`. Where dependencies aren't available, fall back to a `Blocked by: #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (0 means startable).
- **Comment / label / close**: `gh issue comment <n> --body "..."`, `gh issue edit <n> --add-label "..."` / `--remove-label "..."`, then `gh issue close <n>`.

`gh` infers the repo from the remote. Before the first `gh issue create` of a session, confirm the target with `gh repo view --json nameWithOwner`; never file into `mattpocock/skills`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(`/triage` reads this flag; set to `yes` to route external PRs through the same labels and states.)_

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one issue labelled `wayfinder:map`; its tickets are child issues.

- **Map**: `gh issue create --label wayfinder:map`, holding Notes / Decisions-so-far / Fog.
- **Child ticket**: a sub-issue of the map, labelled `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`); assigned when claimed.
- **Blocking / frontier**: native dependencies; the frontier is open children with no open blocker and no assignee.
- **Claim**: `gh issue edit <n> --add-assignee @me` — the session's first write.
- **Resolve**: comment the answer, close the issue, then append a gist + link to the map's Decisions-so-far.
