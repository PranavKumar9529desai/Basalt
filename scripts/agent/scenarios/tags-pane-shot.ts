/**
 * Open the Tags dock view, assert the pane's interaction surface, then prove a
 * group row browses its subtree (`get_tag_notes` with `includeDescendants`).
 *
 *   bun run agent:run scripts/agent/scenarios/tags-pane-shot.ts [--out /tmp/tags-pane.png]
 *
 * Writes the pane shot to `--out` and the scope shot beside it
 * (`tags-pane-scope.png`).
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();
const out = arg("out") || resolveArtifactPath("tags-pane.png");
const scopeOut = out.replace(/\.png$/, "-scope.png");

const sleep = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

/** Poll `read` until `ok` holds or the budget expires. */
async function until<T>(
  read: () => Promise<T>,
  ok: (value: T) => boolean,
  attempts = 20,
): Promise<T> {
  let value = await read();
  for (let i = 0; i < attempts && !ok(value); i += 1) {
    await sleep(100);
    value = await read();
  }
  return value;
}

await api.call("frame_probe", { surface: "app", action: "press:dock:open-tags", ms: 700 });
await sleep(350);

// A previous run may have left the pane inside a tag scope; the tree is the
// surface this probe starts from.
const inScope = await api.cdp.evaluate<boolean>(
  `Boolean(document.querySelector('button[aria-label="Back to tags"]'))`,
);
if (inScope) {
  await api.cdp.evaluate(
    `document.querySelector('button[aria-label="Back to tags"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`,
  );
}

const rows = await until(
  () =>
    api.cdp.evaluate<number>(
      `document.querySelectorAll('[role="treeitem"][data-tag-key]').length`,
    ),
  (count) => count > 0,
);
check("tag rows rendered", rows > 0, `${rows} rows`);

const surfaces = await api.cdp
  .evaluate<string>(
    `JSON.stringify({
      filter: Boolean(document.querySelector('input[aria-label="Filter tags"]')),
      footer: document.body.innerText.includes("Untagged"),
    })`,
  )
  .then((json) => JSON.parse(json) as { filter: boolean; footer: boolean });
check("filter field always visible", surfaces.filter);
check("footer scope chips rendered", surfaces.footer);

const shot = await captureElement(api.cdp, "body", out, { margin: 0, scale: 1 });
check("window captured", shot.bytes > 10_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B, ${rows} tag rows)`);

// The rule this pane was rebuilt around: clicking a group row folds it.
// Browsing its subtree is a separate, explicit action.
await until(
  () =>
    api.cdp.evaluate<number>(
      `document.querySelectorAll('[role="treeitem"][aria-expanded="true"][data-tag-key]').length`,
    ),
  (count) => count > 0,
);
const group = await api.cdp.evaluate<string | null>(
  `document.querySelector('[role="treeitem"][aria-expanded="true"][data-tag-key]')
    ?.getAttribute("data-tag-key") ?? null`,
);
check("group row found", group !== null, String(group));

const rowSelector = `[role="treeitem"][data-tag-key="${String(group)}"]`;
const groupExpanded = () =>
  api.cdp.evaluate<boolean>(
    `document.querySelector(${JSON.stringify(rowSelector)})?.getAttribute("aria-expanded") === "true"`,
  );
const clickGroupRow = () =>
  api.cdp.evaluate(
    `document.querySelector(${JSON.stringify(rowSelector)})?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`,
  );

await clickGroupRow();
const folded = await until(groupExpanded, (value) => value === false);
check("group row folds on click", folded === false, String(group));
await clickGroupRow();
await until(groupExpanded, (value) => value === true);

await api.cdp.evaluate(
  `document.querySelector(${JSON.stringify(
    `${rowSelector} button[aria-label^="Browse notes tagged"]`,
  )})?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`,
);

const scope = await until(
  () =>
    api.cdp.evaluate<string>(
      `JSON.stringify({
        path: document.querySelector('nav[aria-label="Tag path"]')?.innerText ?? null,
        notes: document.querySelectorAll('[role="treeitem"]').length,
      })`,
    ).then((json) => JSON.parse(json) as { path: string | null; notes: number }),
  (value) => value.path !== null && value.notes > 0,
);
check(
  "group scope lists subtree notes",
  scope.path !== null && scope.notes > 0,
  `${String(group)} → ${String(scope.path)} · ${scope.notes} notes`,
);

const scopeShot = await captureElement(api.cdp, "body", scopeOut, { margin: 0, scale: 1 });
check("scope captured", scopeShot.bytes > 10_000, JSON.stringify(scopeShot.clip));
console.log(`wrote ${scopeShot.path} (${scopeShot.bytes} B, ${scope.notes} scope notes)`);

// A scope row opens the note through the workbench's view services, not a
// pane-local dispatch: the provider has to reach dock views too. Pick a row that
// is not already active, so a no-op click cannot pass.
const current = await api.call<{ activeNote: { path: string } | null }>(
  "app_state",
  {},
);
const noteTarget = await api.cdp.evaluate<string | null>(
  `(() => {
    const active = ${JSON.stringify(current.activeNote?.path ?? null)};
    const row = Array.from(document.querySelectorAll('[role="treeitem"]')).find(
      (el) => {
        const path = el.getAttribute("title");
        return path !== active && path?.endsWith(".md");
      },
    );
    const path = row?.getAttribute("title") ?? null;
    row?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return path;
  })()`,
);
const active = await until(
  () =>
    api
      .call<{ activeNote: { path: string } | null }>("app_state", {})
      .then((state) => state.activeNote?.path ?? null),
  (path) => path === noteTarget,
);
check(
  "scope row opens the note",
  noteTarget !== null && active === noteTarget,
  `${String(noteTarget)} → ${String(active)}`,
);

// Leave the pane on the tree so a repeat run starts from the same surface.
await api.cdp.evaluate(
  `document.querySelector('button[aria-label="Back to tags"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`,
);

// The dock has no close command, so the view stays open; it is a user-visible
// surface, and hiding it through a private DOM affordance would make the probe
// test the affordance instead of the pane.
process.exitCode = report("tags-pane.shot", Date.now() - started);
