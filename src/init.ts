import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const CONFIG = `# prompt-regression project config
suites:
  - prompts

# Real endpoints go here; the starter suite uses the built-in mock provider.
# providers:
#   local:
#     type: openai
#     baseUrl: http://localhost:8080/v1
#     apiKeyEnv: LOCAL_LLM_KEY
`;

const SUITE = `name: example
description: Starter suite. Runs offline against the mock provider.

provider:
  id: mock
  responses:
    - match: capital of france
      reply: The capital of France is Paris.

models: [mock-model]

system: Answer in one short sentence.
prompt: "{{question}}"

cases:
  - name: capital
    vars:
      question: What is the capital of France?
    assert:
      - contains: Paris
      - not-contains: as an AI

  - name: echo fallback
    vars:
      question: Say hello
    assert:
      # the mock echoes unmatched prompts
      - equals: Say hello
`;

const FILES: [string, string][] = [
  ["prompt-regression.yaml", CONFIG],
  [path.join("prompts", "example.yaml"), SUITE],
];

/** Writes the starter files, never overwriting anything. Returns what it did per file. */
export async function init(dir: string): Promise<{ file: string; created: boolean }[]> {
  const out = [];
  for (const [rel, text] of FILES) {
    const file = path.join(dir, rel);
    await mkdir(path.dirname(file), { recursive: true });
    try {
      await writeFile(file, text, { flag: "wx" });
      out.push({ file: rel, created: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      out.push({ file: rel, created: false });
    }
  }
  return out;
}
