import { runCheck, type CheckResult } from "./checks.js";
import { MockProvider, type MockOptions } from "./providers/mock.js";
import { OpenAICompatibleProvider } from "./providers/openai.js";
import type { Provider } from "./providers/types.js";
import { render } from "./suite/template.js";
import type { Message, Suite } from "./suite/types.js";

export interface CaseResult {
  suite: string;
  case: string;
  output: string;
  passed: boolean;
  checks: CheckResult[];
}

function providerFor(suite: Suite): Provider {
  if (suite.provider.id === "mock") return new MockProvider(suite.provider.options as MockOptions);
  if (suite.provider.id === "openai") return new OpenAICompatibleProvider(suite.provider.options);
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
    const checks = c.assert.map((a) => runCheck(a, res.text));
    results.push({
      suite: suite.name,
      case: c.name,
      output: res.text,
      passed: checks.every((x) => x.pass),
      checks,
    });
  }
  return results;
}
