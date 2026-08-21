# Changelog

## Unreleased

- `validate` reports unknown provider names (built-in or from the config) instead of
  leaving that to `run`.

## 0.2.0 — 2026-08-20

- `--update-baseline` / `-u` to accept a run as the new baseline (creates it on first use).
- `--fail-on failures|regressions|never`, also as an action input.
- `skip` (with an optional reason) and `only` on cases.
- `contains-any` and `max-length` assertions.
- `\{{` for a literal `{{` in templates.
- `--dotenv <file>` to load endpoint settings and keys from a dotenv file.
  (Not `--env-file`: node intercepts that flag even after the script name.)
- Token usage in results, the console summary and the report.
- Report: the rendered prompt per result, a pass-rate row per model × temperature,
  failure reasons on hover in the grid.
- Progress counter on stderr when it's a terminal; mock `latencyMs`.
- Friendlier errors for missing or malformed baseline files.
- Fixed: regexes with the `g` flag alternated between pass and fail across results.
- Fixed: two cases (or `each` rows, or suites) with the same name shared a baseline key.
- docs/reference.md with every key and option.

## 0.1.0 — 2026-06-26

First version that does the whole loop: suites, matrix, baseline, report, action.

- YAML suites: `system`/`prompt` templates with `{{vars}}`, fixtures, `{ file: }`
  vars, table-driven cases via `each:`, suite-level `assert`.
- Assertions: `equals`, `contains`, `regex`, `is-json`, `json-schema` (ajv),
  `judge` (LLM-as-judge through the provider interface), all negatable with `not-`.
- Matrix runs over models × temperatures, concurrency limit, `--filter`.
- Providers: OpenAI-compatible HTTP (env or named in `prompt-regression.yaml`,
  retries with backoff) and a deterministic `mock` with canned replies, fake
  sampling and a keyword-counting judge.
- On-disk response cache keyed by request + provider config; `cache stats|clear`.
- Results JSON, baseline comparison (regressions fail, old failures don't),
  HTML report with a matrix grid and word diffs, markdown summary.
- `validate`, `init`, `report` commands.
- Composite GitHub Action and an example workflow.
