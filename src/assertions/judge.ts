import { stripFences } from "./json.js";
import type { AssertionContext, AssertionResult, AssertionSpec } from "./types.js";

export interface Verdict {
  score: number;
  reason: string;
}

export function judgePrompt(rubric: string, input: string, output: string): string {
  return `You are grading the output of another model against a rubric.

<rubric>
${rubric.trim()}
</rubric>

<input>
${input.trim()}
</input>

<output>
${output.trim()}
</output>

Score how well the output satisfies the rubric, from 0 (not at all) to 1 (fully).
Reply with a single JSON object and nothing else:
{"score": <number between 0 and 1>, "reason": "<one short sentence>"}`;
}

/** Tolerates fences and chatter around the JSON; judges are models too. */
export function parseVerdict(text: string): Verdict {
  const body = stripFences(text);
  const m = /\{[\s\S]*\}/.exec(body);
  if (!m) throw new Error(`judge reply has no JSON object: ${JSON.stringify(text.slice(0, 120))}`);
  const data = JSON.parse(m[0]) as { score?: unknown; pass?: unknown; reason?: unknown };
  let score =
    typeof data.score === "number" ? data.score : typeof data.pass === "boolean" ? Number(data.pass) : NaN;
  if (Number.isNaN(score)) throw new Error("judge reply has no numeric score");
  // some models answer on a 0-10 scale no matter what you ask
  if (score > 1 && score <= 10) score /= 10;
  score = Math.min(1, Math.max(0, score));
  return { score, reason: typeof data.reason === "string" ? data.reason : "" };
}

export async function judge(
  spec: AssertionSpec,
  output: string,
  ctx: AssertionContext,
): Promise<AssertionResult> {
  const rubric = typeof spec.options.rubric === "string" ? spec.options.rubric : String(spec.value ?? "");
  if (!rubric.trim()) throw new Error("judge assertion needs a rubric");
  if (!ctx.judge) throw new Error("no judge configured");
  const threshold = typeof spec.options.threshold === "number" ? spec.options.threshold : 0.7;
  const model = typeof spec.options.model === "string" ? spec.options.model : undefined;

  const reply = await ctx.judge(judgePrompt(rubric, ctx.input, output), model);
  let verdict;
  try {
    verdict = parseVerdict(reply);
  } catch (err) {
    return { type: "judge", pass: false, message: (err as Error).message };
  }
  const pass = verdict.score >= threshold;
  const message = `score ${verdict.score.toFixed(2)} ${pass ? ">=" : "<"} ${threshold}${verdict.reason ? `: ${verdict.reason}` : ""}`;
  return { type: "judge", pass, message, score: verdict.score };
}
