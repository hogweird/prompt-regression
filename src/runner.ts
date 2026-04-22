import { MockProvider, type MockOptions } from "./providers/mock.js";
import type { Provider } from "./providers/types.js";
import { render } from "./suite/template.js";
import type { Message, Suite } from "./suite/types.js";

export interface CaseResult {
  suite: string;
  case: string;
  output: string;
  passed: boolean;
  failures: string[];
}

function providerFor(suite: Suite): Provider {
  if (suite.provider.id === "mock") return new MockProvider(suite.provider.options as MockOptions);
  throw new Error(`unknown provider: ${suite.provider.id}`);
}

export async function runSuite(suite: Suite): Promise<CaseResult[]> {
  const provider = providerFor(suite);
  const results: CaseResult[] = [];
  for (const c of suite.cases) {
    const vars = { ...suite.vars, ...c.vars };
    const messages: Message[] = [];
    if (suite.system) messages.push({ role: "system", content: render(suite.system, vars) });
    messages.push({ role: "user", content: render(suite.prompt, vars) });

    const res = await provider.complete({ model: suite.model, messages, temperature: 0 });
    const failures: string[] = [];
    for (const a of c.assert) {
      const spec = a as Record<string, unknown>;
      if ("equals" in spec && res.text.trim() !== String(spec.equals).trim()) {
        failures.push(`expected ${JSON.stringify(spec.equals)}`);
      }
      if ("contains" in spec && !res.text.includes(String(spec.contains))) {
        failures.push(`missing ${JSON.stringify(spec.contains)}`);
      }
    }
    results.push({ suite: suite.name, case: c.name, output: res.text, passed: failures.length === 0, failures });
  }
  return results;
}
