# Delegated Implementer Finish Contract

> Lazy doc reached from [`AGENTS.md`](../../AGENTS.md) when delegating an
> implementation ticket. Ticket-specific facts (owned paths, integration base,
> existing owner/seam from [`ARCHITECTURE.md`](../../ARCHITECTURE.md)) belong in
> the delegated prompt, not here.

<!-- finish-contract:start -->
Commit only the paths you own. Merge the integration tip. Run the bounded
verification set for the paths you own; CI and the orchestrator own the one full
suite (see [verification branches](../conventions/testing.md#140-verification-branches)).
End the turn with exactly the four report fields below.

Report fields: SHA, Base, Checks, Obstruction.

SHA: <full commit sha>
Base: <integration tip merged>
Checks: lint=pass|fail, typecheck=pass|fail, tests=<explicit files>
Obstruction: none | <one line>

No live command: 🚫 never end a turn while a command is still running — wait for
it, or stop it and report what is already known. Never defer the report to a turn
that may never come.
<!-- finish-contract:end -->
