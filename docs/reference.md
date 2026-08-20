# Reference

Everything the YAML and JSON files accept. The README has the tour; this is
the list.

## Suite file

| key            | type                         | default            | notes                                                 |
| -------------- | ---------------------------- | ------------------ | ----------------------------------------------------- |
| `name`         | string                       | file name          | part of every result key, must be unique within a run |
| `description`  | string                       |                    |                                                       |
| `provider`     | name or `{ id, ...options }` | `mock`             | built-in type or a name from the config               |
| `model`        | string                       | `echo`             | shorthand for a one-element `models`                  |
| `models`       | string[]                     | `[echo]`           | matrix axis                                           |
| `temperatures` | number[] (0–2)               | `[0]`              | matrix axis                                           |
| `system`       | template                     |                    | becomes the system message                            |
| `prompt`       | template                     | required           | becomes the user message                              |
| `vars`         | mapping                      | `{}`               | values may be `{ file: path }`                        |
| `fixtures`     | `{ name: path }`             | `{}`               | available as `{{fixtures.name}}`                      |
| `judge`        | `{ model, provider }`        |                    | defaults for `judge` assertions                       |
| `assert`       | assertion[]                  | `[]`               | runs for every case, before the case's own            |
| `cases`        | case[]                       | required, nonempty |                                                       |

Unknown keys are an error, at every level: a typo like `asert:` would
otherwise test nothing and pass.

### Case

| key      | type                 | notes                                                       |
| -------- | -------------------- | ----------------------------------------------------------- |
| `name`   | string               | default `case N`; unique within the suite                   |
| `vars`   | mapping              | merged over the suite's `vars`                              |
| `assert` | assertion[]          |                                                             |
| `each`   | path or list of rows | one case per row, named `<name>: <row.name or row.id or N>` |
| `skip`   | `true` or a reason   |                                                             |
| `only`   | `true`               | run only marked cases, across all suites                    |

### Templates

`{{name}}`, `{{a.b}}`, `{{list.0}}`. Strings go in as-is, numbers and
booleans as text, anything else as pretty JSON. A missing variable is an
error. `\{{` is a literal `{{`. String values of assertions are templates
too, so `contains: "{{expected}}"` works with `each:` rows.

Files (`fixtures`, `{ file: }`, `each`, schema paths) are resolved relative
to the suite file. `.json`, `.yaml` and `.yml` are parsed; anything else is
text with the trailing newline removed.

## Assertions

Short form `- <type>: <value>` with options next to it, or long form
`- { type: <type>, value: <value>, ...options }`. Prefix the type with `not-`
(or set `not: true`) to negate.

| type           | value                    | options                              |
| -------------- | ------------------------ | ------------------------------------ |
| `equals`       | string                   | `ignoreCase`; both sides trimmed     |
| `contains`     | string or list (all)     | `ignoreCase`                         |
| `contains-any` | list                     | `ignoreCase`                         |
| `regex`        | `/pattern/flags` or bare | `g`/`y` flags are ignored            |
| `max-length`   | number                   | characters of the trimmed output     |
| `is-json`      | anything                 | code fences are stripped first       |
| `json-schema`  | schema or path           | `format` is not validated            |
| `judge`        | rubric                   | `rubric`, `threshold` (0.7), `model` |

### Judge

The judge model gets the rubric, the last user message and the output, and
has to answer with `{"score": 0..1, "reason": "..."}`. Fences and chatter
around the JSON are tolerated, a 0–10 score is scaled down, `{"pass": true}`
counts as 1. A reply without a usable score fails the assertion with the
reason in the message.

Which model: the assertion's `model`, then the suite's `judge.model`, then
the config's `judge.model`, then `--judge-model`. Which provider: the suite's
`judge.provider`, then the config's, then the suite's own provider. Judge
calls are cached like any other request, always at temperature 0.

## Mock provider

```yaml
provider:
  id: mock
  responses:
    - match: refund # substring, case-insensitive
      reply: ...
    - match: /where.*order/i # or a regex
      model: mock-large # only for this model
      replies: [first, second] # fake sampling, see below
  fallback: echo # or a fixed string
  latencyMs: 0 # artificial delay per request
```

Rules are tried in order against the last user message. `replies` picks the
first one at temperature 0 and a hash-chosen one above that, so a matrix over
temperatures shows variation but every run is identical. Models with `judge`
in the name grade judge prompts by keyword coverage of each rubric bullet,
and ignore rules that don't name them in `model`.

## Config file

`prompt-regression.yaml` in the working directory, or `--config`. Paths are
relative to the file.

```yaml
suites: [prompts] # default for run/validate
cacheDir: .prompt-regression/cache
concurrency: 4
providers:
  local:
    type: openai # or mock
    baseUrl: http://localhost:8080/v1
    apiKeyEnv: LOCAL_LLM_KEY # never apiKey; refused on purpose
    headers: { x-team: prompts }
    timeoutMs: 60000
    maxRetries: 2
    retryBaseMs: 500
judge:
  provider: local
  model: some-model
```

The `openai` type without a config entry reads `OPENAI_BASE_URL` and
`OPENAI_API_KEY`. Retries cover 408/409/429/5xx and network errors, with
exponential backoff and `Retry-After` (capped at 60s).

## Results file

`--out` writes, `--baseline` and `report` read:

```json
{
  "schemaVersion": 1,
  "tool": "prompt-regression@0.2.0",
  "startedAt": "...",
  "durationMs": 1234,
  "summary": {
    "total": 14,
    "passed": 12,
    "failed": 2,
    "errors": 0,
    "tokens": { "prompt": 0, "completion": 0 }
  },
  "results": [
    {
      "id": "suite › case [model t=0]",
      "key": "suite::case::model::0",
      "suite": "...",
      "file": "...",
      "case": "...",
      "model": "...",
      "temperature": 0,
      "messages": [{ "role": "user", "content": "..." }],
      "output": "...",
      "passed": true,
      "assertions": [{ "type": "contains", "pass": true, "message": "..." }],
      "latencyMs": 12,
      "cached": false,
      "usage": { "promptTokens": 10, "completionTokens": 5 }
    }
  ]
}
```

Results are matched to the baseline by `key`. Only `key`, `passed` and
`output` are required when reading, so older files still compare.

## Exit codes

| code | meaning                                                                             |
| ---- | ----------------------------------------------------------------------------------- |
| 0    | all passed; with a baseline: no regressions; with `-u` or `--fail-on never`: always |
| 1    | something failed; with a baseline: something regressed                              |
| 2    | broken suite, config, flag or file                                                  |
