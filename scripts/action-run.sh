#!/usr/bin/env bash
# Body of the "Run suites" step in action.yml. Lives here so it can be run
# (and broken) outside of Actions. Inputs arrive as PR_* env vars, never
# interpolated into the script itself.
set -uo pipefail

out="${RUNNER_TEMP:-/tmp}/prompt-regression"
mkdir -p "$out"

args=(run --out "$out/results.json" --html "$out/report.html")
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then args+=(--markdown "$GITHUB_STEP_SUMMARY"); fi
if [ -n "${PR_CONFIG:-}" ]; then args+=(--config "$PR_CONFIG"); fi
if [ -n "${PR_BASELINE:-}" ]; then args+=(--baseline "$PR_BASELINE"); fi
if [ -n "${PR_PROVIDER:-}" ]; then args+=(--provider "$PR_PROVIDER"); fi
if [ -n "${PR_FAIL_ON:-}" ]; then args+=(--fail-on "$PR_FAIL_ON"); fi
# space separated lists, split on purpose
read -r -a extra <<< "${PR_ARGS:-}"
read -r -a suites <<< "${PR_SUITES:-}"
args+=("${extra[@]}" "${suites[@]}")

node "${GITHUB_ACTION_PATH:-.}/dist/cli.js" "${args[@]}"
code=$?

{
  echo "exit-code=$code"
  echo "results=$out/results.json"
  echo "report=$out/report.html"
} >> "${GITHUB_OUTPUT:-/dev/null}"
# the action fails in its own step, after the report is uploaded
exit 0
