# DataView conformance corpus

Machine-readable subset of upstream DataView's own test inputs, used by
[`../dataview_conformance.rs`](../dataview_conformance.rs) to measure how much
of DataView's DQL surface Basalt actually implements.

## Provenance

| | |
|---|---|
| Upstream | [`blacksmithgu/obsidian-dataview`](https://github.com/blacksmithgu/obsidian-dataview) |
| Commit | `5ad0994ff384cbb797de382e7edff2388141b73a` (2025-04-08) |
| License | MIT — © 2021 Michael Brenan |
| Harvest | One-off harvest from the pinned checkout (harvester since removed) |

MIT permits redistribution of the extracted inputs provided the copyright and
permission notice are retained; the upstream license text is reproduced at the
end of this file.

## Files

| File | Rows | Contents |
|---|---|---|
| `queries.jsonl` | 104 | Every valid DQL query found in upstream `parse.query.test.ts`, `docs/`, and `test-vault/` (non-DQL `dataview` fences such as dataviewjs and syntax templates are filtered out). |
| `expressions.jsonl` | 148 | Every expression from upstream's eval tests (`function/*.test.ts`) that `parseEval` accepts, with the value DataView computes for it. |
| `baseline.json` | 252 | Ratchet: the observed pass/fail status of every case at the last bless. |

### `queries.jsonl`

```json
{"id":"q002","source":"upstream:parse.query","areas":["query:LIST","cmd:FROM"],"dql":"LIST file.name FROM #games"}
```

Expected outcome: the query parses **and** executes against a one-note vault
(no result-shape assertion — upstream ships no query-result fixtures).

### `expressions.jsonl`

```json
{"id":"e001","source":"upstream:functions","areas":["fn:contains","fn:list"],"expr":"contains(list(\"hello\"), \"he\")","expected":{"t":"boolean","v":true}}
```

Expected outcome: `TABLE (<expr>)` evaluates to `expected`. Both sides encode
values into the same tagged JSON (`null`, `boolean`, `number`, `text`, `date`
collapsed to `YYYY-MM-DD`, `link`, `list`, `duration`, `object`); numbers
compare with a 1e-9 tolerance.

`areas` are the feature tags used to build the gap matrix (`fn:<name>`,
`expr:arithmetic`, `cmd:WHERE`, …).

## Deliberate exclusions

- **End-to-end query results** — upstream has no test that executes a query
  over `test-vault/` (verified: no test references `LocalApi`, `FullIndex`, or
  `test-vault`). Their vault and docs examples are harvested only as *inputs*.
- **Inline-field and indexer parsing** (`parse.inline.test.ts`,
  `parse.file.test.ts`) — page-indexing behavior, not query language; covered
  by Basalt's own parser tests.
- **DataArray API** (`api/data-array.test.ts`) — upstream's JS API, not DQL.
- **Wall-clock expressions** — `today`/`now` are skipped so the corpus is
  deterministic.

## Re-bless

The corpus is a frozen snapshot; it is not regenerated. When Basalt's DQL
coverage changes, update the ratchet:

```sh
BASALT_CONFORMANCE_BLESS=1 cargo test -p basalt-tables --test dataview_conformance
```

## Upstream license

```
MIT License

Copyright (c) 2021 Michael Brenan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
