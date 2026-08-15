import type { AssertionResult } from "./assertions/index.js";
import type { Usage } from "./providers/types.js";
import type { Message } from "./suite/types.js";

/** One case × model × temperature after it ran. This is what results files contain. */
export interface TestResult {
  id: string;
  key: string;
  suite: string;
  file: string;
  case: string;
  model: string;
  temperature: number;
  /** the rendered conversation; missing in results files from before 0.1 */
  messages?: Message[];
  output: string;
  passed: boolean;
  assertions: AssertionResult[];
  error?: string;
  latencyMs: number;
  cached: boolean;
  /** as reported by the provider, for the test's own request (judge calls not included) */
  usage?: Usage;
}
