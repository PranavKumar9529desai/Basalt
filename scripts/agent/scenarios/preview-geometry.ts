/**
 * Seed adversarial preview fixtures (wide markdown, canvas edge loops, wide
 * table, unbroken URL), open the fixtures folder base, run `preview_audit`,
 * and clean up.
 *
 *   bun run agent:run scripts/agent/scenarios/preview-geometry.ts
 */
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface PreviewAuditPayload {
  scope: string;
  ok: boolean;
  inspected: number;
  counts: {
    "svg-collapsed": number;
    "svg-viewbox-clip": number;
    "horizontal-overflow": number;
    "off-center": number;
    "broken-media": number;
    "unexpected-empty": number;
  };
  issues: Array<{ kind: string; path: string; detail: string }>;
}

const started = Date.now();
const api = await session();

try {
  await api.call("vault_fixture", {
    action: "seed",
    name: "preview-wide-table.md",
    content: [
      "# Wide Table",
      "",
      "| C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
      "| alpha | beta | gamma | delta | epsilon | zeta | eta | theta | iota | kappa |",
      "",
      "https://example.com/" + "very-long-segment-".repeat(12),
    ].join("\n"),
    open: false,
  });

  await api.call("vault_fixture", {
    action: "seed",
    name: "preview-edge-loop.canvas",
    content: JSON.stringify({
      nodes: [
        { id: "n1", type: "text", x: 0, y: 0, width: 180, height: 80, text: "Top" },
        { id: "n2", type: "text", x: 0, y: 180, width: 180, height: 80, text: "Bottom" },
      ],
      edges: [
        { id: "e1", fromNode: "n1", toNode: "n2", fromSide: "left", toSide: "left" },
        { id: "e2", fromNode: "n1", toNode: "n2", fromSide: "right", toSide: "right" },
      ],
    }),
    open: false,
  });

  await api.call("note_open", { path: "_agent_fixtures" });

  const audit = await waitFor(
    "fixture cards mounted",
    () =>
      api.call<PreviewAuditPayload>("preview_audit", {
        scope: "cards",
        path: "_agent_fixtures/",
        allowEmpty: false,
      }),
    (res) => res.inspected >= 2,
    { timeoutMs: 8_000 },
  );

  check("fixtures inspected", audit.inspected >= 2, `inspected=${audit.inspected}`);
  check(
    "zero svg-collapsed",
    audit.counts["svg-collapsed"] === 0,
    JSON.stringify(audit.issues),
  );
  check(
    "zero svg-viewbox-clip",
    audit.counts["svg-viewbox-clip"] === 0,
    JSON.stringify(audit.issues),
  );
  check(
    "zero horizontal-overflow",
    audit.counts["horizontal-overflow"] === 0,
    JSON.stringify(audit.issues),
  );
  check(
    "zero off-center",
    audit.counts["off-center"] === 0,
    JSON.stringify(audit.issues),
  );
  check(
    "zero broken-media",
    audit.counts["broken-media"] === 0,
    JSON.stringify(audit.issues),
  );
} finally {
  await api.call("vault_fixture", { action: "cleanup" });
}

process.exitCode = report("preview.geometry", Date.now() - started);
