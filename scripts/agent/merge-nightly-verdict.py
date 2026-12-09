# Merge nightly smoke scenario fragments into the single verdict artifact.
# Usage: python3 scripts/agent/merge-nightly-verdict.py <verdict-dir>
# A missing fragment, a missing note, or a negative control that
# unexpectedly passes all merge to a failing verdict (exit 1).
import json, os, sys
from pathlib import Path

base = Path(sys.argv[1])
base.mkdir(parents=True, exist_ok=True)

def fragment(name):
    path = base / name
    try:
        return json.loads(path.read_text())
    except Exception:
        return None

def exit_code(name):
    path = base / name
    try:
        return int(path.read_text().strip())
    except Exception:
        return None

boot = fragment("boot.json")
lifecycle = fragment("lifecycle.json")
negative = fragment("negative.json")
boot_exit = exit_code("boot.exit")
lifecycle_exit = exit_code("lifecycle.exit")
negative_exit = exit_code("negative.exit")

boot_reach = (boot or {}).get("reach") or {}
life_reach = (lifecycle or {}).get("reach") or {}
neg_reach = (negative or {}).get("reach") or {}
negative_ok = (
    negative_exit not in (None, 0)
    and negative is not None
    and negative.get("pass") is False
    and neg_reach.get("openedNote") is False
)
passed = (
    boot_exit == 0
    and boot is not None
    and boot.get("pass") is True
    and boot_reach.get("booted") is True
    and boot_reach.get("vaultOpen") is True
    and lifecycle_exit == 0
    and lifecycle is not None
    and lifecycle.get("pass") is True
    and life_reach.get("openedNote") is True
    and life_reach.get("typed") is True
    and life_reach.get("saved") is True
    and life_reach.get("savedToDisk") is True
    and negative_ok
)
verdict = {
    "verdict": "pass" if passed else "fail",
    "event": os.environ.get("GITHUB_EVENT_NAME", ""),
    "sha": os.environ.get("GITHUB_SHA", ""),
    "ref": os.environ.get("GITHUB_REF", ""),
    "runId": os.environ.get("GITHUB_RUN_ID", ""),
    "scenarios": {
        "smoke.boot": {"exit": boot_exit, "fragment": boot},
        "smoke.note-lifecycle": {"exit": lifecycle_exit, "fragment": lifecycle},
        "negative-control": {
            "expected": "fail (missing note, no reach)",
            "exit": negative_exit,
            "ok": negative_ok,
            "fragment": negative,
        },
    },
}
(base / "verdict.json").write_text(json.dumps(verdict, indent=2) + "\n")
lines = [
    "# Nightly smoke verdict: " + verdict["verdict"],
    "",
    "- smoke.boot exit: " + str(boot_exit),
    "- smoke.note-lifecycle exit: " + str(lifecycle_exit),
    "- negative control ok: " + str(negative_ok),
]
summary = os.environ.get("GITHUB_STEP_SUMMARY")
if summary:
    Path(summary).write_text("\n".join(lines) + "\n")
print(json.dumps(verdict, indent=2))
sys.exit(0 if passed else 1)
