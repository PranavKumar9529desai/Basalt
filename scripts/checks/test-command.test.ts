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
  DIAGNOSTICS,
  FULL_OPT_IN,
  PROJECT_SELECTORS,
  selectAffectedTestFiles,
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
  options: { env?: NodeJS.ProcessEnv; input?: string } = {},
) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    "CI",
    "BASALT_FULL_SUITE_OPT_IN",
    "BASALT_TEST_LOG_DIR",
    "BASALT_TEST_RUNNER",
    "BASALT_TEST_TIMEOUT_MS",
  ]) {
    delete env[key];
  }
  Object.assign(env, options.env);
  return spawnSync("bun", [CLI, ...args], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    timeout: 15_000,
    input: options.input ?? "",
  });
}

const cliArgs = (dir: string): string[] => ["--log-dir", dir];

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

    const selected = selectAffectedTestFiles(
      "refs/heads/main deadbeef refs/remotes/origin/main cafebabe\n",
      () => files,
    );

    expect(selected).toEqual(["src/a.test.ts", "src/b.spec.tsx"]);
  });

  it("selects the whole tree for a new branch, as the pre-push hook does", () => {
    const selected = selectAffectedTestFiles(
      `refs/heads/main deadbeef refs/remotes/origin/main ${"0".repeat(40)}\n`,
      (args) =>
        args[0] === "ls-tree" ? "only.test.ts\nskip.md\n" : "wrong.test.ts\n",
    );

    expect(selected).toEqual(["only.test.ts"]);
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
