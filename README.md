# prompt-regression

Unit tests for prompts. Write cases in YAML, run them against a model, fail
when the answers drift.

Very early. Only a mock provider for now.

```sh
npm install
npm run build
node dist/cli.js run examples/support/support.yaml
```
