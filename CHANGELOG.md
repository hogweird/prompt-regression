# Changelog

## 0.1.0 — 2026-06-26

First version worth tagging.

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
