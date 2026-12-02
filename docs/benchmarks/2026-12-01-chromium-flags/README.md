# Chromium startup switches — footprint experiment (2026-12-01)

Spec: [Basalt#264](https://github.com/PranavKumar9529desai/Basalt/issues/264).
One-week bounded experiment on the packaged bench binary, three arms, two runs
per arm. Every number below comes from the harness's own `result.md`; the
verbatim reports and app logs are in the per-run folders, with SHA-256 hashes
recorded below.

The repository's `bench:scorecard` tool is specific to the `editor-isolation`
surface and cannot score a memory-attribution run, so this is a paired table
built from the harness output rather than that tool's `scorecard.json`.

## Arms

| arm | switches | gate |
| --- | --- | --- |
| baseline | none (control) | `BASALT_CHROMIUM_FLAGS=off` |
| default | Translate/TranslateUI/MediaRouter disabled, sync/default-apps/breakpad/crash-reporter disabled | none |
| gpu | default + `in-process-gpu` | `BASALT_EXPERIMENTAL_CHROMIUM_FLAGS=in-process-gpu` |

## Paired result — idle, small vault, packaged bench binary

| arm | run | processes | PSS | RSS | USS |
| --- | --- | ---: | ---: | ---: | ---: |
| baseline | r1 | 7 | 473.5 MB | 945.4 MB | 319.3 MB |
| baseline | r2 | 7 | 478.4 MB | 955.5 MB | 323.7 MB |
| default | r2 | 7 | 482.3 MB | 959.6 MB | 327.7 MB |
| default | r3 | 7 | 493.1 MB | 957.7 MB | 338.7 MB |
| gpu | r2 | 6 | 2,032.8 MB | 2,467.0 MB | 1,894.9 MB |
| gpu | r3 | 6 | 4,425.4 MB | 4,803.3 MB | 4,306.4 MB |

Ranges (min–max over the two valid runs per arm):

| arm | PSS | USS | processes |
| --- | ---: | ---: | ---: |
| baseline | 473.5–478.4 MB | 319.3–323.7 MB | 7 |
| default | 482.3–493.1 MB | 327.7–338.7 MB | 7 |
| gpu | 2,032.8–4,425.4 MB | 1,894.9–4,306.4 MB | 6 |

## Verdict

**Both arms are rejected. No switch change ships.**

- **default** shows a consistent small *increase*: PSS +8.8 to +14.7 MB and
  USS +8.4 to +15.0 MB against the control, with no overlap between ranges.
  Whatever the cause (measurement drift or a real cost from disabling those
  services), it is not the reduction the experiment was looking for.
- **gpu** removes one child process as predicted, but at a catastrophic cost:
  PSS grows 4–9×. The `app.log` for both valid runs shows repeated
  `SharedImageManager::ProduceSkia` failures and `Context lost during
  MakeCurrent` loops; the merged GPU work lands in the browser process, which
  alone reaches 1,802.0 MB PSS in r2. This host is Wayland + NVIDIA, the same
  platform where the GPU preference work already found that forcing GPU state
  breaks presentation. A second run made it worse, so this is not a transient.
- `default-r1` and `gpu-r1` produced no report: GPU process launch failed with
  `error_code=1002`, followed by `GPU process isn't usable. Goodbye.` (see the
  archived `app.log`). Those runs are recorded as failures, not discarded.

## What this establishes

The cheap runtime-flag lever is exhausted. The remaining footprint is the
Electron process model plus renderer content and the vault index, none of which
a startup switch changes. The published 7→5 process / 131→80 MiB results from
other projects came from a plain WebView2 `about:blank` workload and do not
transfer to a loaded Basalt renderer. Any further reduction has to come from
renderer process count or index residency, which are separate investigations.

## Report hashes

| report | SHA-256 of `result.md` |
| --- | --- |
| `flags-off-r1` | `9b558e7542d5d8392b08f6e891d010d92f43f1868ef53cbd9c143ab48b9e2833` |
| `flags-off-r2` | `e0df80606dc47345023de11456290f97ea68422157cd0dbb279c73cff7d75bb9` |
| `flags-default-r2` | `5f541086c6ab139280135dda49f867f284c2364350148db39f0a625f8d4ffd88` |
| `flags-default-r3` | `fbdf621fc906c899c7a2f95bc577e685c3e1065f5b09d1ca0a4a6ce6f54d48b8` |
| `flags-gpu-r2` | `248c48b52f9739b4c9ffea5e05794a1880f7619ea871c12a5557ad844054d554` |
| `flags-gpu-r3` | `5bc4779e4067c1d88c6634a103e27449591660d7764bc4b53b8c2f914b7471e9` |
