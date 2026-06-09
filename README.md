# prompt-regression

Unit tests for prompts. Cases live in YAML, run against one or more models,
get checked by assertions, and the run fails when something that used to pass
stops passing.

```sh
npm install
npm run build
node dist/cli.js run examples/support/support.yaml
```

The examples use the built-in `mock` provider, so they run offline and give
the same answers every time.

## A suite

```yaml
name: support-replies
provider: mock          # or openai, see below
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
- `fixtures: { name: path }` loads files relative to the suite (`.json`/`.yaml`
  parsed, anything else as text) and exposes them as `{{fixtures.name}}`.
- A var can also be `{ file: path }`.
- `each: rows.yaml` on a case expands it into one case per row; the row's
  fields become vars.
- `assert` at the top level runs for every case (before the case's own).

## Assertions

| type          | example                                   |
| ------------- | ----------------------------------------- |
| `equals`      | `- equals: "yes"` (trimmed)               |
| `contains`    | `- contains: refund` or a list (all)      |
| `regex`       | `- regex: /LH-\d+/i`                      |
| `is-json`     | `- is-json: true`                         |
| `json-schema` | `- json-schema: schemas/invoice.json`     |
| `judge`       | `- judge: "mentions the refund"`          |

Any of them can be negated with a `not-` prefix (`not-contains`, `not-regex`)
or `not: true` in the long form (`- type: contains, value: x, not: true`).
`ignoreCase: true` works for equals/contains.

`json-schema` takes an inline schema or a path relative to the suite. Output
wrapped in a ```` ```json ```` fence is unwrapped first. `format` keywords are
ignored.

`judge` sends the rubric, the input and the output to a judge model and
expects `{"score": 0..1, "reason": "..."}` back. Passes at `threshold`
(default 0.7). The judge model comes from the assertion (`model:`), then the
suite's `judge: { model, provider }`, then `--judge-model`.

## Providers

- `mock`: deterministic. `responses` is a list of `{ match, reply, model? }`
  rules matched against the last user message (substring, or `/regex/`);
  otherwise it echoes the input. Models with `judge` in the name answer judge
  prompts by counting rubric keywords in the output — a toy, but deterministic.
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
    apiKeyEnv: LOCAL_LLM_KEY   # keys only ever come from the environment
judge:
  provider: local
  model: some-bigger-model
```

## Running

```
prompt-regression run [options] <suite.yaml...>
  --provider <id>            use this provider for every suite
  -m, --models <a,b>         override the suite's models
  -t, --temperatures <0,0.7> override the suite's temperatures
  --judge-model <name>
  --no-cache / --cache-dir <dir>
  -j, --concurrency <n>
  -o, --out <file.json>      results as JSON
  -b, --baseline <file.json> compare with an earlier --out
  --html <file.html>         HTML report

prompt-regression report <results.json> [--baseline <file.json>] --html <file.html>
```

Responses are cached in `.prompt-regression/cache`, keyed by a hash of the
full request. Delete the directory to start over.

Exit code is 1 when anything fails, or — with `--baseline` — only when
something regressed: a case that passed in the baseline and fails now, or a
new case that fails. 2 means the suite or the command line is broken.
