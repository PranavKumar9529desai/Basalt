import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  BOUNDED_COMMAND,
  DEFAULT_BOUNDED_TIMEOUT_MS,
  DEFAULT_FULL_TIMEOUT_MS,
  DIAGNOSTICS,
  FULL_OPT_IN,
  PROJECT_SELECTORS,
  INTEGRATION_REF,
  TIMEOUT_MS_PER_SELECTED_SUITE,
  resolveAffectedSelection,
  resolveTimeoutMs,
  rustBackend,
  rustInvocationArgs,
  selectImpactedSuites,
  type ImpactInputs,
} from "../../test-command";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CLI = join(ROOT, "test-command.ts");
const dirs: string[] = [];

const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "test-command-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

interface RunnerOptions {
  readonly hang?: boolean;
  readonly malformedReport?: boolean;
  readonly results?: readonly {
    readonly name: string;
    readonly startTime: number;
    readonly endTime: number;
    readonly assertionResults?: readonly unknown[];
  }[];
}

/** A stand-in for vitest: records the paths it was given and writes a report. */
function writeRunner(
  dir: string,
  options: RunnerOptions = {},
): { runner: string; argsFile: string } {
  const runner = join(dir, "runner.sh");
  const argsFile = join(dir, "args.txt");
  const body = options.hang
    ? "#!/bin/sh\nwhile :; do :; done\n"
    : options.malformedReport
      ? `#!/bin/sh\nprintf '%s\\n' "$@" > '${argsFile}'\nprintf 'not json' > "$BASALT_TEST_JSON_OUT"\nexit 0\n`
      : `#!/bin/sh
printf '%s\\n' "$@" > '${argsFile}'
cat > "$BASALT_TEST_JSON_OUT" <<'JSON'
${JSON.stringify({ testResults: options.results ?? [] })}
JSON
exit 0
`;
  writeFileSync(runner, body);
  chmodSync(runner, 0o755);
  return { runner, argsFile };
}

function runCli(
  args: readonly string[],
  options: { env?: NodeJS.ProcessEnv; input?: string; exe?: string } = {},
) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    "CI",
    "BASALT_FULL_SUITE_OPT_IN",
    "BASALT_TEST_LOG_DIR",
    "BASALT_TEST_RUNNER",
    "BASALT_TEST_TIMEOUT_MS",
    "BASALT_DEFER_RUST",
    "BASALT_CARGO",
  ]) {
    delete env[key];
  }
  Object.assign(env, options.env);
  return spawnSync("bun", [options.exe ?? CLI, ...args], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    timeout: 15_000,
    input: options.input ?? "",
  });
}

const cliArgs = (dir: string): string[] => ["--log-dir", dir];

interface SummaryShape {
  readonly schema: number;
  readonly form: string;
  readonly projects: readonly {
    readonly name: string;
    readonly durationMs: number;
    readonly tests: number;
  }[];
  readonly selection?: {
    readonly changedPathCount: number;
    readonly selectedSuiteCounts: {
      readonly typescript: number;
      readonly rust: number;
    };
    readonly diagnostics: readonly string[];
    readonly nonFatalSourceFiles?: readonly string[];
    readonly deferredRustCrates?: readonly string[];
    readonly deferredRustCommand?: string;
  };
}

const readSummary = (dir: string): SummaryShape =>
  JSON.parse(readFileSync(join(dir, "durations.json"), "utf8")) as SummaryShape;

describe("bounded test command", () => {
  it("runs exactly the explicit test paths it is given", () => {
    const dir = freshDir();
    const { runner, argsFile } = writeRunner(dir);

    const result = runCli([
      "bounded",
      "packages/editor/tests/a.test.ts",
      "packages/utils/src/b.spec.ts",
      "--runner",
      runner,
      ...cliArgs(dir),
    ]);

    expect(result.status).toBe(0);
    expect(readFileSync(argsFile, "utf8").trim().split("\n")).toEqual([
      "packages/editor/tests/a.test.ts",
      "packages/utils/src/b.spec.ts",
    ]);
  });

  it("selects only changed test files from the pushed range", () => {
    const files = [
      "src/a.ts",
      "docs/readme.md",
      "src/b.spec.tsx",
      "src/a.test.ts",
    ].join("\n");

    const selected = resolveAffectedSelection(
      "refs/heads/main deadbeef refs/remotes/origin/main cafebabe\n",
      () => files,
    ).selected;

    expect(selected).toEqual(["src/a.test.ts", "src/b.spec.tsx"]);
  });

  it("selects merge-base-diff impacted suites only for a new branch", () => {
    const calls: string[][] = [];
    const git = (args: string[]): string => {
      calls.push([...args]);
      if (args[0] === "merge-base") return "base001\n";
      if (args[0] === "diff") return "M\tsrc/foo.ts\n";
      throw new Error(`unexpected git query: ${args.join(" ")}`);
    };
    const selection = resolveAffectedSelection(
      `refs/heads/topic deadbeef refs/heads/topic ${"0".repeat(40)}\n`,
      git,
      {
        testFiles: ["src/foo.test.ts", "src/unrelated.test.ts"],
        importsOf: { "src/foo.test.ts": ["src/foo.ts"] },
      },
    );

    expect(calls).toEqual([
      ["merge-base", INTEGRATION_REF, "deadbeef"],
      ["diff", "--name-status", "-M", "--diff-filter=ACMRD", "base001", "deadbeef"],
    ]);
    expect(selection.changedFiles).toEqual(["src/foo.ts"]);
    expect(selection.selected).toEqual(["src/foo.test.ts"]);
  });

  it("runs one named project selector", () => {
    const dir = freshDir();
    const { runner, argsFile } = writeRunner(dir);
    const project = PROJECT_SELECTORS.find((entry) => entry.key === "editor")
      ?.project;

    const result = runCli([
      "project",
      "editor",
      "--runner",
      runner,
      ...cliArgs(dir),
    ]);

    expect(result.status).toBe(0);
    expect(readFileSync(argsFile, "utf8").trim()).toBe(`--project=${project}`);
  });
});

describe("full-suite guard", () => {
  it("refuses immediately outside CI and names the bounded form", () => {
    const dir = freshDir();

    const result = runCli(["full", "--log-dir", dir]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(DIAGNOSTICS.FULL_SUITE_REFUSED);
    expect(result.stderr).toContain(BOUNDED_COMMAND);
    expect(existsSync(join(dir, "durations.json"))).toBe(false);
  });

  it("admits the full form with the CI signal", () => {
    const dir = freshDir();
    const { runner, argsFile } = writeRunner(dir);

    const result = runCli(
      ["full", "--runner", runner, ...cliArgs(dir)],
      { env: { CI: "true" } },
    );

    expect(result.status).toBe(0);
    expect(readFileSync(argsFile, "utf8").trim()).toBe("");
  });

  it("admits the full form with the named serial opt-in", () => {
    const dir = freshDir();
    const { runner } = writeRunner(dir);

    const result = runCli([
      "full",
      FULL_OPT_IN,
      "--runner",
      runner,
      ...cliArgs(dir),
    ]);

    expect(result.status).toBe(0);
    expect(existsSync(join(dir, "durations.json"))).toBe(true);
  });
});

describe("run reporting", () => {
  it("fails fast on a hanging fixture and leaves output at the stable log path", () => {
    const dir = freshDir();
    const { runner } = writeRunner(dir, { hang: true });

    const result = runCli([
      "bounded",
      "packages/editor/tests/a.test.ts",
      "--runner",
      runner,
      "--timeout-ms",
      "25",
      ...cliArgs(dir),
    ]);

    expect(result.status).toBe(1);
    expect(readFileSync(join(dir, "latest.log"), "utf8")).toContain(
      DIAGNOSTICS.RUN_TIMED_OUT,
    );
  });

  it("emits a shape-stable per-project duration summary", () => {
    const dir = freshDir();
    const { runner } = writeRunner(dir, {
      results: [
        {
          name: "packages/editor/tests/a.test.ts",
          startTime: 10,
          endTime: 30,
          assertionResults: [{}, {}],
        },
        {
          name: join(ROOT, "packages/utils/src/b.test.ts"),
          startTime: 5,
          endTime: 15,
          assertionResults: [{}],
        },
      ],
    });

    const result = runCli([
      "bounded",
      "packages/editor/tests/a.test.ts",
      "packages/utils/src/b.test.ts",
      "--runner",
      runner,
      ...cliArgs(dir),
    ]);

    expect(result.status).toBe(0);
    const summary = JSON.parse(
      readFileSync(join(dir, "durations.json"), "utf8"),
    ) as {
      schema: number;
      form: string;
      projects: { name: string; durationMs: number; tests: number }[];
    };
    expect(summary.schema).toBe(1);
    expect(summary.form).toBe("bounded");
    expect(summary.projects.map((entry) => entry.name)).toEqual([
      "@workspace/editor",
      "@workspace/utils",
    ]);
    for (const entry of summary.projects) {
      expect(typeof entry.durationMs).toBe("number");
      expect(typeof entry.tests).toBe("number");
    }
  });
});

describe("Rust backend selection", () => {
  it("defaults to stock cargo when BASALT_CARGO is unset, empty or blank", () => {
    expect(rustBackend({})).toBe("cargo");
    expect(rustBackend({ BASALT_CARGO: "" })).toBe("cargo");
    expect(rustBackend({ BASALT_CARGO: "  " })).toBe("cargo");
  });

  it("honors BASALT_CARGO when it names another executable", () => {
    expect(rustBackend({ BASALT_CARGO: "forge" })).toBe("forge");
  });

  it("builds the scoped Rust argv behind with-limits for both backends", () => {
    const limits = join(ROOT, "scripts", "with-limits.sh");
    expect(rustInvocationArgs(["basalt-types"], {})).toEqual([
      limits,
      "light",
      "cargo",
      "test",
      "-p",
      "basalt-types",
    ]);
    expect(
      rustInvocationArgs(["basalt-types"], { BASALT_CARGO: "forge" }),
    ).toEqual([limits, "light", "forge", "test", "-p", "basalt-types"]);
  });
});

describe("timeout budget scaling", () => {
  it("keeps today's default budget for a small selection", () => {
    expect(resolveTimeoutMs({ form: "bounded", selectedCount: 2 })).toBe(
      DEFAULT_BOUNDED_TIMEOUT_MS,
    );
    expect(resolveTimeoutMs({ form: "bounded" })).toBe(
      DEFAULT_BOUNDED_TIMEOUT_MS,
    );
    expect(resolveTimeoutMs({ form: "project", selectedCount: 0 })).toBe(
      DEFAULT_BOUNDED_TIMEOUT_MS,
    );
    expect(resolveTimeoutMs({ form: "full" })).toBe(DEFAULT_FULL_TIMEOUT_MS);
  });

  it("scales the budget with a large selection", () => {
    // The 121-suite affected range that previously needed a manual override.
    const scaled = resolveTimeoutMs({ form: "affected", selectedCount: 121 });
    expect(scaled).toBe(121 * TIMEOUT_MS_PER_SELECTED_SUITE);
    expect(scaled).toBeGreaterThan(DEFAULT_BOUNDED_TIMEOUT_MS);
    expect(
      resolveTimeoutMs({ form: "bounded", selectedCount: 41 }),
    ).toBe(41 * TIMEOUT_MS_PER_SELECTED_SUITE);
  });

  it("lets BASALT_TEST_TIMEOUT_MS win over the scaled budget", () => {
    expect(
      resolveTimeoutMs({
        form: "bounded",
        selectedCount: 121,
        envTimeoutMs: 25,
      }),
    ).toBe(25);
    expect(
      resolveTimeoutMs({
        form: "bounded",
        selectedCount: 121,
        envTimeoutMs: 999_000,
      }),
    ).toBe(999_000);
  });

  it("lets the --timeout-ms flag win over env and scaled budget", () => {
    expect(
      resolveTimeoutMs({
        form: "bounded",
        selectedCount: 121,
        envTimeoutMs: 999_000,
        flagTimeoutMs: 25,
      }),
    ).toBe(25);
  });

  it("bounds a hanging large bounded run by the env override, not the scaled budget", () => {
    const dir = freshDir();
    const { runner } = writeRunner(dir, { hang: true });
    const files = Array.from(
      { length: 121 },
      (_entry, index) => `packages/editor/tests/suite-${index}.test.ts`,
    );

    const result = runCli(
      ["bounded", ...files, "--runner", runner, ...cliArgs(dir)],
      { env: { BASALT_TEST_TIMEOUT_MS: "25" } },
    );

    expect(result.status).toBe(1);
    expect(readFileSync(join(dir, "latest.log"), "utf8")).toContain(
      DIAGNOSTICS.RUN_TIMED_OUT,
    );
  });
});

const IMPACT_TEST_FILES = [
  "src/bar.test.ts",
  "src/foo.test.ts",
  "src/qux.test.ts",
  "src/unrelated.test.ts",
];
const IMPACT_IMPORTS: Record<string, readonly string[]> = {
  "src/bar.test.ts": ["src/foo.ts"],
  "src/foo.test.ts": ["src/unrelated.ts"],
  "src/helper.ts": ["src/shared.ts"],
  "src/qux.test.ts": ["src/helper.ts"],
  "src/unrelated.test.ts": ["src/other.ts"],
};
const impactInputs = (): ImpactInputs => ({
  testFiles: IMPACT_TEST_FILES,
  importsOf: IMPACT_IMPORTS,
});
const RUST_CRATES = [
  { name: "basalt-types", dir: "crates/basalt-types" },
  {
    name: "basalt-parser",
    dir: "crates/basalt-parser",
    dependencies: ["basalt-types"],
  },
  {
    name: "basalt-search",
    dir: "crates/basalt-search",
    dependencies: ["basalt-types", "basalt-parser"],
  },
  {
    name: "basalt-media",
    dir: "crates/basalt-media",
    dependencies: ["basalt-types"],
  },
  {
    name: "basalt-napi",
    dir: "crates/basalt-napi",
    dependencies: ["basalt-search"],
  },
] as const;

/** Drive the real affected form with injected git and import-graph fixtures. */
function runAffectedFixture(
  dir: string,
  changed: readonly string[],
  inputs: ImpactInputs,
  options: {
    readonly append?: boolean;
    readonly ecosystemResults?: boolean;
    readonly hang?: boolean;
    readonly malformedReport?: boolean;
    readonly mergeBase?: string;
    readonly results?: RunnerOptions["results"];
    readonly timeoutMs?: number;
    readonly pushInput?: string;
    readonly args?: readonly string[];
    readonly env?: NodeJS.ProcessEnv;
  } = {},
) {
  const { runner, argsFile } = options.ecosystemResults
    ? ((): { runner: string; argsFile: string } => {
        const ecoRunner = join(dir, "runner.sh");
        const ecoArgs = join(dir, "args.txt");
        writeFileSync(
          ecoRunner,
          `#!/bin/sh\nprintf -- '---\\n' >> '${ecoArgs}'\nprintf '%s\\n' "$@" >> '${ecoArgs}'\nif [ "$1" = "test" ]; then\necho rust-fixture-output\ncat > "$BASALT_TEST_JSON_OUT" <<'JSON'\n{"testResults":[{"name":"crates/basalt-types/src/lib.rs","startTime":0,"endTime":7,"assertionResults":[{}]}]}\nJSON\nelse\necho ts-fixture-output\ncat > "$BASALT_TEST_JSON_OUT" <<'JSON'\n{"testResults":[{"name":"packages/editor/tests/a.test.ts","startTime":0,"endTime":20,"assertionResults":[{},{}]}]}\nJSON\nfi\nexit 0\n`,
        );
        chmodSync(ecoRunner, 0o755);
        return { runner: ecoRunner, argsFile: ecoArgs };
      })()
    : options.append
    ? ((): { runner: string; argsFile: string } => {
        const appendRunner = join(dir, "runner.sh");
        const appendArgs = join(dir, "args.txt");
        writeFileSync(
          appendRunner,
          `#!/bin/sh\nprintf -- '---\\n' >> '${appendArgs}'\nprintf '%s\\n' "$@" >> '${appendArgs}'\ncat > "$BASALT_TEST_JSON_OUT" <<'JSON'\n{"testResults":[]}\nJSON\nexit 0\n`,
        );
        chmodSync(appendRunner, 0o755);
        return { runner: appendRunner, argsFile: appendArgs };
      })()
    : writeRunner(dir, {
        hang: options.hang,
        malformedReport: options.malformedReport,
        results: options.results,
      });
  const wrapper = join(dir, "affected-fixture.ts");
  writeFileSync(
    wrapper,
    [
      "import { main } from " + JSON.stringify(CLI) + ";",
      "const changed = " + JSON.stringify(changed) + ";",
      "const inputs = " + JSON.stringify(inputs) + ";",
      "process.exit(main(process.argv.slice(2), process.env, {",
      "  git: (args: string[]) => args[0] === \"merge-base\" ? " +
        JSON.stringify(options.mergeBase ?? "base001") +
        " : changed.join(\"\\n\"),",
      "  impactInputs: inputs,",
      "}));",
      "",
    ].join("\n"),
  );
  const result = runCli(
    [
      "affected",
      "--runner",
      runner,
      "--log-dir",
      dir,
      ...(options.timeoutMs
        ? ["--timeout-ms", String(options.timeoutMs)]
        : []),
      ...(options.args ?? []),
    ],
    {
      env: options.env,
      exe: wrapper,
      input:
        options.pushInput ??
        "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
    },
  );
  const runnerArgs = existsSync(argsFile)
    ? readFileSync(argsFile, "utf8").trim().split("\n").filter(Boolean)
    : [];
  return { result, runnerArgs };
}

describe("affected impact selection", () => {
  it("uses main as the integration ref", () => {
    expect(INTEGRATION_REF).toBe("main");
  });

  it("fails with a clear diagnostic when affected receives empty stdin", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/foo.ts"],
      impactInputs(),
      { pushInput: "" },
    );

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(DIAGNOSTICS.EMPTY_STDIN);
    expect(runnerArgs).toEqual([]);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 0,
      selectedSuiteCounts: { typescript: 0, rust: 0 },
      diagnostics: [DIAGNOSTICS.EMPTY_STDIN],
    });
  });

  it("selects colocated and import-related suites for a source-only change", () => {
    const selection = selectImpactedSuites(["src/foo.ts"], impactInputs());

    expect(selection.selected).toEqual(["src/bar.test.ts", "src/foo.test.ts"]);
    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.impacts).toEqual([
      {
        changedFile: "src/foo.ts",
        suites: ["src/bar.test.ts", "src/foo.test.ts"],
      },
    ]);
  });

  it("expands a shared-helper change transitively to its importing suites", () => {
    expect(
      selectImpactedSuites(["src/shared.ts"], impactInputs()).selected,
    ).toEqual(["src/qux.test.ts"]);
    expect(
      selectImpactedSuites(["src/helper.ts"], impactInputs()).selected,
    ).toEqual(["src/qux.test.ts"]);
  });

  it("selects a changed suite itself", () => {
    const selection = selectImpactedSuites(
      ["src/unrelated.test.ts"],
      impactInputs(),
    );

    expect(selection.selected).toEqual(["src/unrelated.test.ts"]);
    expect(selection.unmappedSourceFiles).toEqual([]);
  });

  it("sorts and deduplicates suites across overlapping changed paths", () => {
    const selected = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      () => ["src/shared.ts", "src/foo.ts", "src/foo.ts"].join("\n"),
      impactInputs(),
    ).selected;

    expect(selected).toEqual([
      "src/bar.test.ts",
      "src/foo.test.ts",
      "src/qux.test.ts",
    ]);
  });

  it("runs the impacted suites through the affected form for a source-only push", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/foo.ts"],
      impactInputs(),
    );

    expect(result.status).toBe(0);
    expect(runnerArgs).toEqual(["src/bar.test.ts", "src/foo.test.ts"]);
    expect(result.stdout).toContain("src/foo.ts");
    expect(result.stdout).toContain("src/foo.test.ts");
  });

  it("exits success with a distinct diagnostic for a docs/config-only change", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["docs/guide.md", "package.json"],
      impactInputs(),
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(DIAGNOSTICS.NO_IMPACTED_SUITES);
    expect(runnerArgs).toEqual([]);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 2,
      selectedSuiteCounts: { typescript: 0, rust: 0 },
      diagnostics: [DIAGNOSTICS.NO_IMPACTED_SUITES],
    });
    expect(readSummary(dir).projects).toEqual([]);
  });

  it("selects the owning crate for a Rust source change", () => {
    const inputs: ImpactInputs = { crates: RUST_CRATES };
    const selection = selectImpactedSuites(
      ["crates/basalt-search/src/lib.rs"],
      inputs,
    );

    expect(selection.rustCrates).toEqual(["basalt-napi", "basalt-search"]);
    expect(selection.selected).toEqual([]);
    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.rustImpacts).toEqual([
      {
        changedFile: "crates/basalt-search/src/lib.rs",
        crates: ["basalt-napi", "basalt-search"],
      },
    ]);
  });

  it("expands a shared-crate change to direct dependents only", () => {
    const inputs: ImpactInputs = { crates: RUST_CRATES };

    expect(
      selectImpactedSuites(["crates/basalt-types/src/lib.rs"], inputs)
        .rustCrates,
    ).toEqual(["basalt-media", "basalt-parser", "basalt-search", "basalt-types"]);
    expect(
      selectImpactedSuites(["crates/basalt-parser/src/lib.rs"], inputs)
        .rustCrates,
    ).toEqual(["basalt-parser", "basalt-search"]);
  });

  it("runs the owning crate scoped through the affected form for a Rust-only push", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["crates/basalt-search/src/lib.rs"],
      { crates: RUST_CRATES },
    );

    expect(result.status).toBe(0);
    expect(runnerArgs).toEqual(["test", "-p", "basalt-napi", "-p", "basalt-search"]);
    expect(result.stdout).toContain("crates/basalt-search/src/lib.rs");
    expect(result.stdout).toContain("basalt-search");
    expect(result.stdout).not.toContain(DIAGNOSTICS.NO_IMPACTED_SUITES);
  });

  it("runs TS and Rust suites together for a mixed push", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/foo.ts", "crates/basalt-types/src/lib.rs"],
      { ...impactInputs(), crates: RUST_CRATES },
      { append: true },
    );

    expect(result.status).toBe(0);
    expect(runnerArgs).toEqual([
      "---",
      "src/bar.test.ts",
      "src/foo.test.ts",
      "---",
      "test",
      "-p",
      "basalt-media",
      "-p",
      "basalt-parser",
      "-p",
      "basalt-search",
      "-p",
      "basalt-types",
    ]);
  });

  it("keeps docs-only behaviour when a crate graph is present but no Rust path changed", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["docs/guide.md"],
      { crates: RUST_CRATES },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(DIAGNOSTICS.NO_IMPACTED_SUITES);
    expect(runnerArgs).toEqual([]);
  });

  it("fails naming the path when a Rust change maps to no crate", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["crates/basalt-unknown/src/lib.rs"],
      { crates: RUST_CRATES },
    );

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(DIAGNOSTICS.UNMAPPED_SOURCE_FILE);
    expect(result.stderr).toContain("crates/basalt-unknown/src/lib.rs");
    expect(runnerArgs).toEqual([]);
  });

  it("bounds a hanging Rust run under the same timeout policy", () => {
    const dir = freshDir();
    const { result } = runAffectedFixture(
      dir,
      ["crates/basalt-search/src/lib.rs"],
      { crates: RUST_CRATES },
      { hang: true, timeoutMs: 25 },
    );

    expect(result.status).toBe(1);
    expect(readFileSync(join(dir, "latest.log"), "utf8")).toContain(
      DIAGNOSTICS.RUN_TIMED_OUT,
    );
  });

  it("fails naming the path when a source change maps to no suite", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/orphan.ts"],
      impactInputs(),
    );

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(DIAGNOSTICS.UNMAPPED_SOURCE_FILE);
    expect(result.stderr).toContain("src/orphan.ts");
    expect(runnerArgs).toEqual([]);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 1,
      selectedSuiteCounts: { typescript: 0, rust: 0 },
      diagnostics: [DIAGNOSTICS.UNMAPPED_SOURCE_FILE],
    });
  });

  it("treats declarations, generated files and entrypoints as non-fatal when no suite reaches them", () => {
    const changed = [
      "src/vite-env.d.ts",
      "src/routeTree.gen.ts",
      "packages/platform/src/generated/types/Card.ts",
      "packages/commands/src/command-ids.generated.ts",
      "apps/desktop/src/renderer/main.tsx",
      "apps/desktop/src/main/index.ts",
    ];
    const selection = selectImpactedSuites(changed, impactInputs());

    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual([...changed].sort());
    expect(selection.selected).toEqual([]);
  });

  it("treats worker entries as non-fatal entrypoints", () => {
    const changed = ["src/graphWorker.ts", "src/stats.worker.ts"];
    const selection = selectImpactedSuites(changed, impactInputs());

    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual([...changed].sort());
    expect(selection.selected).toEqual([]);
  });

  it("treats files in a zero-candidate project as non-fatal", () => {
    const changed = [
      "apps/docs-web/src/pages/index.tsx",
      "apps/plugins/examples/pomodoro/ui/src/App.tsx",
      "apps/plugins/examples/pomodoro/src/lib.rs",
      "packages/theme/gates.ts",
    ];
    const selection = selectImpactedSuites(changed, impactInputs());

    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual([...changed].sort());
    expect(selection.selected).toEqual([]);
  });

  it("treats modules reached only through an entrypoint graph as non-fatal", () => {
    const selection = selectImpactedSuites(
      [
        "apps/desktop/src/main/deep.ts",
        "apps/desktop/src/main/window.ts",
        "src/orphan-child.ts",
      ],
      {
        testFiles: IMPACT_TEST_FILES,
        importsOf: {
          ...IMPACT_IMPORTS,
          "apps/desktop/src/main/index.ts": [
            "apps/desktop/src/main/window.ts",
          ],
          "apps/desktop/src/main/window.ts": [
            "apps/desktop/src/main/deep.ts",
          ],
          "src/orphan.ts": ["src/orphan-child.ts"],
        },
      },
    );

    expect(selection.unmappedSourceFiles).toEqual(["src/orphan-child.ts"]);
    expect(selection.nonFatalSourceFiles).toEqual([
      "apps/desktop/src/main/deep.ts",
      "apps/desktop/src/main/window.ts",
    ]);
    expect(selection.selected).toEqual([]);
  });

  it("treats benchmark surfaces as path-invoked entries", () => {
    const changed = [
      "apps/desktop/src/renderer/shared/benchmarks/previewBench.ts",
      "apps/desktop/src/renderer/shared/benchmarks/previewFixtures.ts",
    ];
    const selection = selectImpactedSuites(changed, impactInputs());

    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual([...changed].sort());
  });

  it("treats scenario scripts as path-invoked entries", () => {
    const selection = selectImpactedSuites(
      ["scripts/agent/scenarios/smoke.ts", "scripts/agent/session.ts"],
      {
        testFiles: IMPACT_TEST_FILES,
        importsOf: {
          "scripts/agent/scenarios/smoke.ts": ["scripts/agent/session.ts"],
        },
      },
    );

    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual([
      "scripts/agent/scenarios/smoke.ts",
      "scripts/agent/session.ts",
    ]);
  });

  it("treats modules reached through a declared entry file as non-fatal", () => {
    const selection = selectImpactedSuites(["scripts/run-helper.ts"], {
      testFiles: IMPACT_TEST_FILES,
      entryFiles: ["scripts/run.ts"],
      importsOf: { "scripts/run.ts": ["scripts/run-helper.ts"] },
    });

    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual(["scripts/run-helper.ts"]);
  });

  it("resolves package subpaths through the real import graph", () => {
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      (args) =>
        args[0] === "diff"
          ? "M\tpackages/editor/src/perf/watchdog.ts\n"
          : "",
    );

    expect(selection.selected).toContain(
      "packages/editor/tests/api/public-api.test.ts",
    );
    expect(selection.unmappedSourceFiles).toEqual([]);
  });

  it("still selects suites when a generated file is reached by a suite", () => {
    const selection = selectImpactedSuites(["src/foo.gen.ts"], {
      testFiles: ["src/foo.test.ts"],
      importsOf: { "src/foo.test.ts": ["src/foo.gen.ts"] },
    });

    expect(selection.selected).toEqual(["src/foo.test.ts"]);
    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.nonFatalSourceFiles).toEqual([]);
  });

  it("selects the project suites for a test setup file change", () => {
    const selection = selectImpactedSuites(
      ["apps/desktop/src/renderer/test/setup.ts"],
      {
        testFiles: [
          "apps/desktop/src/renderer/a.test.ts",
          "apps/desktop/src/renderer/b.test.tsx",
          "packages/ui/src/c.test.ts",
        ],
        importsOf: {},
      },
    );

    expect(selection.selected).toEqual([
      "apps/desktop/src/renderer/a.test.ts",
      "apps/desktop/src/renderer/b.test.tsx",
    ]);
    expect(selection.unmappedSourceFiles).toEqual([]);
  });

  it("selects suites referencing a changed fixture path or fixture directory", () => {
    const inputs: ImpactInputs = {
      ...impactInputs(),
      referencesOf: {
        "src/foo.test.ts": ["tests/fixtures/cases", "tests/fixtures/cases/one.md"],
        "src/bar.test.ts": ["tests/fixtures/other.md"],
      },
    };

    expect(
      selectImpactedSuites(["tests/fixtures/cases/one.md"], inputs).selected,
    ).toEqual(["src/foo.test.ts"]);
    expect(
      selectImpactedSuites(["tests/fixtures/cases/two.md"], inputs).selected,
    ).toEqual(["src/foo.test.ts"]);
    expect(
      selectImpactedSuites(["tests/fixtures/other.md"], inputs).selected,
    ).toEqual(["src/bar.test.ts"]);
    expect(
      selectImpactedSuites(["tests/fixtures/unreferenced.md"], inputs)
        .unmappedSourceFiles,
    ).toEqual([]);
  });

  it("selects the owning crate for a Rust fixture change under its tests directory", () => {
    const selection = selectImpactedSuites(
      ["crates/basalt-search/tests/fixtures/case.md"],
      { crates: RUST_CRATES },
    );

    expect(selection.rustCrates).toEqual(["basalt-napi", "basalt-search"]);
    expect(selection.unmappedSourceFiles).toEqual([]);
  });

  it("records non-fatal sources in the selection summary instead of failing", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/vite-env.d.ts"],
      impactInputs(),
    );

    expect(result.status).toBe(0);
    expect(runnerArgs).toEqual([]);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 1,
      selectedSuiteCounts: { typescript: 0, rust: 0 },
      diagnostics: [DIAGNOSTICS.NO_IMPACTED_SUITES],
      nonFatalSourceFiles: ["src/vite-env.d.ts"],
    });
  });

  it("defers scoped Rust under --defer-rust and records the exact cargo command", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["crates/basalt-search/src/lib.rs"],
      { crates: RUST_CRATES },
      { args: ["--defer-rust"] },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(DIAGNOSTICS.RUST_DEFERRED);
    expect(result.stdout).toContain("cargo test -p basalt-napi -p basalt-search");
    expect(runnerArgs).toEqual([]);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 1,
      selectedSuiteCounts: { typescript: 0, rust: 2 },
      diagnostics: [DIAGNOSTICS.RUST_DEFERRED],
      deferredRustCrates: ["basalt-napi", "basalt-search"],
      deferredRustCommand: "cargo test -p basalt-napi -p basalt-search",
    });
  });

  it("defers scoped Rust under BASALT_DEFER_RUST=1 for the hook", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/foo.ts", "crates/basalt-search/src/lib.rs"],
      { ...impactInputs(), crates: RUST_CRATES },
      { env: { BASALT_DEFER_RUST: "1" } },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(DIAGNOSTICS.RUST_DEFERRED);
    expect(runnerArgs).toEqual(["src/bar.test.ts", "src/foo.test.ts"]);
    expect(readSummary(dir).selection?.deferredRustCrates).toEqual([
      "basalt-napi",
      "basalt-search",
    ]);
  });

  it("keeps existing-range behaviour after an update push", () => {
    const calls: string[][] = [];
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      (args) => {
        calls.push([...args]);
        return "M\tsrc/foo.ts\n";
      },
      impactInputs(),
    );

    expect(calls).toEqual([
      ["diff", "--name-status", "-M", "--diff-filter=ACMRD", "cafebabe", "deadbeef"],
    ]);
    expect(selection.selected).toEqual(["src/bar.test.ts", "src/foo.test.ts"]);
    expect(selection.deletedFiles).toEqual([]);
  });

  it("skips a remote-branch deletion line (all-zero local sha)", () => {
    const selection = resolveAffectedSelection(
      `refs/heads/topic ${"0".repeat(40)} refs/remotes/origin/topic cafebabe\n`,
      () => {
        throw new Error("git must not be called for a deleted remote branch");
      },
      impactInputs(),
    );

    expect(selection.changedFiles).toEqual([]);
    expect(selection.selected).toEqual([]);
    expect(selection.unmappedSourceFiles).toEqual([]);
  });

  it("falls back to origin/main when the integration ref is missing", () => {
    const calls: string[][] = [];
    const selection = resolveAffectedSelection(
      `refs/heads/topic deadbeef refs/heads/topic ${"0".repeat(40)}\n`,
      (args) => {
        calls.push([...args]);
        if (args[0] === "merge-base") {
          if (args[1] === INTEGRATION_REF || args[1] === "origin/HEAD") {
            throw new Error(`unknown ref ${args[1] ?? ""}`);
          }
          return "base001\n";
        }
        if (args[0] === "diff") return "M\tsrc/foo.ts\n";
        throw new Error(`unexpected git query: ${args.join(" ")}`);
      },
      impactInputs(),
    );

    expect(calls).toEqual([
      ["merge-base", INTEGRATION_REF, "deadbeef"],
      ["merge-base", "origin/HEAD", "deadbeef"],
      ["merge-base", "origin/main", "deadbeef"],
      ["diff", "--name-status", "-M", "--diff-filter=ACMRD", "base001", "deadbeef"],
    ]);
    expect(selection.selected).toEqual(["src/bar.test.ts", "src/foo.test.ts"]);
  });

  it("runs merge-base-diff impacted suites through the affected form for a new branch", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["M\tsrc/foo.ts"],
      impactInputs(),
      {
        pushInput: `refs/heads/topic deadbeef refs/heads/topic ${"0".repeat(40)}\n`,
      },
    );

    expect(result.status).toBe(0);
    expect(runnerArgs).toEqual(["src/bar.test.ts", "src/foo.test.ts"]);
    expect(result.stdout).toContain("src/foo.ts");
  });

  it("selects impacted suites at the new location for a renamed source", () => {
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      () => "R100\tsrc/foo.ts\tsrc/renamed.ts\n",
      {
        testFiles: ["src/foo.test.ts", "src/renamed.test.ts", "src/bar.test.ts"],
        importsOf: {
          "src/bar.test.ts": ["src/renamed.ts"],
          "src/foo.test.ts": ["src/other.ts"],
          "src/renamed.test.ts": ["src/renamed.ts"],
        },
      },
    );

    expect(selection.changedFiles).toEqual(["src/renamed.ts"]);
    expect(selection.deletedFiles).toEqual([]);
    expect(selection.selected).toEqual(["src/bar.test.ts", "src/renamed.test.ts"]);
  });

  it("selects the new location for a renamed suite", () => {
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      () => "R100\tsrc/foo.test.ts\tsrc/renamed.test.ts\n",
      {
        testFiles: ["src/foo.test.ts", "src/renamed.test.ts"],
        importsOf: { "src/renamed.test.ts": ["src/renamed.ts"] },
      },
    );

    expect(selection.changedFiles).toEqual(["src/renamed.test.ts"]);
    expect(selection.selected).toEqual(["src/renamed.test.ts"]);
  });

  it("never selects a deleted suite", () => {
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      () => "D\tsrc/foo.test.ts\n",
      impactInputs(),
    );

    expect(selection.selected).toEqual([]);
    expect(selection.deletedFiles).toEqual(["src/foo.test.ts"]);
    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(
      selectImpactedSuites(["src/foo.test.ts"], {
        ...impactInputs(),
        deletedFiles: ["src/foo.test.ts"],
      }).selected,
    ).toEqual([]);
  });

  it("still selects surviving impacted suites for a deleted source", () => {
    // Real graph constraint: the existsSync-based resolver emits no edge to
    // a deleted file, so bar.test.ts (which imported src/foo.ts before the
    // deletion) does not reach it; only the surviving colocated suite does.
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      () => "D\tsrc/foo.ts\n",
      {
        ...impactInputs(),
        importsOf: { ...IMPACT_IMPORTS, "src/bar.test.ts": ["src/other.ts"] },
      },
    );

    expect(selection.deletedFiles).toEqual(["src/foo.ts"]);
    expect(selection.selected).toEqual(["src/foo.test.ts"]);
    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.impacts).toEqual([
      { changedFile: "src/foo.ts", suites: ["src/foo.test.ts"] },
    ]);
  });

  it("does not fail when a deleted source and its colocated suite are both gone", () => {
    const selection = resolveAffectedSelection(
      "refs/heads/topic deadbeef refs/remotes/origin/topic cafebabe\n",
      () => "D\tsrc/foo.ts\nD\tsrc/foo.test.ts\n",
      {
        ...impactInputs(),
        importsOf: { ...IMPACT_IMPORTS, "src/bar.test.ts": ["src/other.ts"] },
      },
    );

    expect(selection.selected).toEqual([]);
    expect(selection.unmappedSourceFiles).toEqual([]);
    expect(selection.deletedFiles).toEqual(["src/foo.test.ts", "src/foo.ts"]);
  });

  it("does not report a deleted source with no surviving suite as unmapped", () => {
    const selection = selectImpactedSuites(["src/orphan.ts"], {
      ...impactInputs(),
      deletedFiles: ["src/orphan.ts"],
    });

    expect(selection.selected).toEqual([]);
    expect(selection.unmappedSourceFiles).toEqual([]);
  });
});

describe("affected run summary", () => {
  it("records selection counts alongside the unchanged durations section", () => {
    const dir = freshDir();
    const { result } = runAffectedFixture(dir, ["src/foo.ts"], impactInputs(), {
      results: [
        {
          name: "packages/editor/tests/a.test.ts",
          startTime: 10,
          endTime: 30,
          assertionResults: [{}, {}],
        },
      ],
    });

    expect(result.status).toBe(0);
    const summary = readSummary(dir);
    expect(summary.schema).toBe(1);
    expect(summary.form).toBe("bounded");
    expect(summary.projects).toEqual([
      { name: "@workspace/editor", durationMs: 20, tests: 2 },
    ]);
    expect(summary.selection).toEqual({
      changedPathCount: 1,
      selectedSuiteCounts: { typescript: 2, rust: 0 },
      diagnostics: [],
    });
  });

  it("records per-ecosystem selected counts for a mixed TS and Rust push", () => {
    const dir = freshDir();
    const { result } = runAffectedFixture(
      dir,
      ["src/foo.ts", "crates/basalt-types/src/lib.rs"],
      { ...impactInputs(), crates: RUST_CRATES },
      { append: true },
    );

    expect(result.status).toBe(0);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 2,
      selectedSuiteCounts: { typescript: 2, rust: 4 },
      diagnostics: [],
    });
  });

  it("retains both ecosystems' results in a mixed TS and Rust run", () => {
    const dir = freshDir();
    const { result } = runAffectedFixture(
      dir,
      ["src/foo.ts", "crates/basalt-types/src/lib.rs"],
      { ...impactInputs(), crates: RUST_CRATES },
      { ecosystemResults: true },
    );

    expect(result.status).toBe(0);
    const summary = readSummary(dir);
    expect(summary.projects).toEqual([
      { name: "@workspace/editor", durationMs: 20, tests: 2 },
      { name: "@workspace/root", durationMs: 7, tests: 1 },
    ]);
    expect(summary.selection).toEqual({
      changedPathCount: 2,
      selectedSuiteCounts: { typescript: 2, rust: 4 },
      diagnostics: [],
    });
    const log = readFileSync(join(dir, "latest.log"), "utf8");
    expect(log).toContain("ts-fixture-output");
    expect(log).toContain("rust-fixture-output");
  });

  it("emits a summary with a selection-failed diagnostic when selection input is malformed", () => {
    const dir = freshDir();
    const { result, runnerArgs } = runAffectedFixture(
      dir,
      ["src/foo.ts"],
      impactInputs(),
      {
        mergeBase: "",
        pushInput: `refs/heads/topic deadbeef refs/heads/topic ${"0".repeat(40)}\n`,
      },
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(DIAGNOSTICS.SELECTION_FAILED);
    expect(runnerArgs).toEqual([]);
    expect(readSummary(dir).selection).toEqual({
      changedPathCount: 0,
      selectedSuiteCounts: { typescript: 0, rust: 0 },
      diagnostics: [DIAGNOSTICS.SELECTION_FAILED],
    });
    expect(readSummary(dir).projects).toEqual([]);
  });

  it("still emits the selection summary when the runner report is malformed", () => {
    const dir = freshDir();
    const { result } = runAffectedFixture(dir, ["src/foo.ts"], impactInputs(), {
      malformedReport: true,
    });

    expect(result.status).toBe(0);
    const summary = readSummary(dir);
    expect(summary.projects).toEqual([]);
    expect(summary.selection).toEqual({
      changedPathCount: 1,
      selectedSuiteCounts: { typescript: 2, rust: 0 },
      diagnostics: [],
    });
  });
});
