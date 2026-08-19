# prompt-regression

Unit tests for prompts. Cases live in YAML, run against one or more models,
get checked by assertions, and the run fails when something that used to pass
stops passing.

- YAML suites with variables, fixtures and table-driven cases
- assertions: equals, contains, regex, JSON / JSON Schema, LLM-as-judge with a rubric
- matrix runs over models × temperatures, with an on-disk response cache
- any OpenAI-compatible endpoint, plus a deterministic mock for tests and CI
- baseline comparison: only regressions fail the build
- HTML report with a pass/fail grid and word diffs against the baseline
- a GitHub Action for PR checks

## Quick start

Needs Node 22+ (developed on 24).

```sh
npm ci
npm run build
node dist/cli.js run examples/support
```

```
1 skipped

support-replies examples/support/support.yaml
  ✓ refund request [echo t=0]
  ✓ where is my order [echo t=0]
  ✓ password reset [echo t=0]
  ✓ shipping question: english [echo t=0]
  ✓ shipping question: german [echo t=0]
  ✓ shipping question: shouting [echo t=0]

6 passed (6 total, 0.0s, 196 tokens)
```

In a project of your own, `prompt-regression init` writes a config and a
starter suite. All examples use the built-in `mock` provider, so they run
offline and give the same answers every time; `npm run examples` runs all of
them against [examples/baseline.json](examples/baseline.json) (two cases fail
on purpose and stay failing, which is fine with a baseline).

## A suite

```yaml
name: support-replies
provider: mock # or openai, see below
models: [small-model, big-model]
temperatures: [0, 0.7]

system: |
  You are a support agent for {{company}}. Be brief and polite.
prompt: |
  Customer: {{message}}

vars:
  company: Lumen Hardware

cases:
  - name: refund request
    vars:
      message: I want a refund for order 1182.
    assert:
      - contains: refund
      - regex: /order\s+#?1182/i
      - not-contains: "as an AI"
```

Every case runs once per model × temperature.

- `vars` are available in `system`, `prompt` and in string assertion values as
  `{{name}}` or `{{a.b.c}}`. A missing variable is an error, not an empty string.
  Write `\{{` for a literal `{{`.
- `fixtures: { name: path }` loads files relative to the suite (`.json`/`.yaml`
  parsed, anything else as text) and exposes them as `{{fixtures.name}}`.
- A var can also be `{ file: path }`.
- `each: rows.yaml` on a case expands it into one case per row; the row's
  fields become vars.
- `assert` at the top level runs for every case (before the case's own).
- `skip: true` (or `skip: <reason>`) leaves a case out; `only: true` runs just
  the marked cases, which is handy locally and a warning in CI.

## Assertions

(All the options are in [docs/reference.md](docs/reference.md).)

| type           | example                                   |
| -------------- | ----------------------------------------- |
| `equals`       | `- equals: "yes"` (trimmed)               |
| `contains`     | `- contains: refund` or a list (all)      |
| `contains-any` | `- contains-any: [sorry, apologies]`      |
| `regex`        | `- regex: /LH-\d+/i`                      |
| `max-length`   | `- max-length: 200` (characters, trimmed) |
| `is-json`      | `- is-json: true`                         |
| `json-schema`  | `- json-schema: schemas/invoice.json`     |
| `judge`        | `- judge: "mentions the refund"`          |

Any of them can be negated with a `not-` prefix (`not-contains`, `not-regex`)
or `not: true` in the long form (`- type: contains, value: x, not: true`).
`ignoreCase: true` works for equals/contains/contains-any.

`json-schema` takes an inline schema or a path relative to the suite. Output
wrapped in a ` ```json ` fence is unwrapped first. `format` keywords are
ignored.

`judge` sends the rubric, the input and the output to a judge model and
expects `{"score": 0..1, "reason": "..."}` back. Passes at `threshold`
(default 0.7). The judge model comes from the assertion (`model:`), then the
suite's `judge: { model, provider }`, then `--judge-model`.

## Providers

- `mock`: deterministic. `responses` is a list of `{ match, reply, model? }`
  rules matched against the last user message (substring, or `/regex/`);
  otherwise it echoes the input. `replies: [...]` instead of `reply` fakes
  sampling: temperature 0 gets the first one, higher temperatures pick one by
  hashing the request (stable across runs). Models with `judge` in the name
  answer judge prompts by counting rubric keywords in the output — a toy, but
  deterministic. Ordinary rules don't answer judge prompts; a rule with
  `model: <the judge model>` does.
- `openai`: any OpenAI-compatible `/chat/completions` endpoint. Configured by
  `OPENAI_BASE_URL` and `OPENAI_API_KEY` (see `.env.example`).

More than one endpoint? Name them in `prompt-regression.yaml` and use the
name as `provider:` in suites (or `--provider`):

```yaml
suites: [prompts]
providers:
  local:
    type: openai
    baseUrl: http://localhost:8080/v1
    apiKeyEnv: LOCAL_LLM_KEY # keys only ever come from the environment
judge:
  provider: local
  model: some-bigger-model
```

## Running

```
prompt-regression run [options] [suite.yaml|dir...]
  -c, --config <file>        default: ./prompt-regression.yaml if it exists
  --provider <id>            use this provider for every suite
  -m, --models <a,b>         override the suite's models
  -t, --temperatures <0,0.7> override the suite's temperatures
  --judge-model <name>
  -f, --filter <text|/re/>   only tests whose id matches
  --no-cache / --cache-dir <dir>
  -j, --concurrency <n>
  -o, --out <file.json>      results as JSON
  -b, --baseline <file.json> compare with an earlier --out
  -u, --update-baseline      then overwrite the baseline with this run
  --fail-on <what>           failures | regressions | never
  --html <file.html>         HTML report
  --markdown <file.md>       short summary, appended (for $GITHUB_STEP_SUMMARY)

prompt-regression report <results.json> [--baseline <file.json>] [--html <file>] [--markdown <file>]
prompt-regression validate [suite.yaml|dir...]
```

Directories are searched for `*.yaml` files that have a `cases` key, so
fixture and schema files next to the suites are left alone.

Responses are cached in `.prompt-regression/cache`, keyed by a hash of the
full request plus the provider's endpoint/config. Delete the directory to
start over.

Exit code is 1 when anything fails, or — with `--baseline` — only when
something regressed: a case that passed in the baseline and fails now, or a
new case that fails. 2 means the suite, the config or the command line is
broken.

## Baselines

The intended loop:

1. Run once and commit the results: `prompt-regression run --out prompts/baseline.json`.
2. On every change, run with `--baseline prompts/baseline.json`. Cases that
   were already failing stay failing without breaking the build; cases that
   flip from pass to fail do break it. The report shows a word diff of every
   output that moved.
3. When a change is intended, accept it with `--update-baseline` (`-u`) and
   commit the baseline together with the prompt change, so the diff shows up
   in review.

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: hogweird/prompt-regression@main
  with:
    config: prompt-regression.yaml
    baseline: prompts/baseline.json
    provider: mock # drop this to use the providers from the config
```

It builds the CLI, runs the suites, writes a summary to the job page,
uploads `results.json` + `report.html` as an artifact and fails the step on
regressions. Inputs: `suites`, `config`, `baseline`, `provider`, `fail-on`, `args`,
`report-name`, `node-version`. Outputs: `exit-code`, `results`, `report`.

See [examples/workflows/prompt-regression.yml](examples/workflows/prompt-regression.yml).
For a real endpoint pass `OPENAI_BASE_URL` / `OPENAI_API_KEY` (or whatever
`apiKeyEnv` names) through `env:` from repository variables and secrets.

## What it doesn't do

- Text in, text out. No streaming, tool calls or images yet.
- One completion per test. There is no "sample n times and require a pass
  rate" mode; the mock's `replies` only fakes the variation.
- The judge is only as good as the judge model. The mock judge counts
  keywords and exists to test the plumbing, not to grade anything.
- `json-schema` ignores `format` (ajv-formats is not a dependency).
- Only OpenAI-compatible endpoints. Anything else needs a proxy that speaks
  `/chat/completions`.
- Token counts are whatever the provider reports; the mock counts words.

## Development

```sh
npm ci
npm test            # vitest, no network
npm run lint && npm run typecheck && npm run format:check
npm run build && npm run examples
```

MIT licensed. See [CHANGELOG.md](CHANGELOG.md).
