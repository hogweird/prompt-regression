import { sha256, stableStringify } from "../cache/hash.js";
import { textMatcher } from "../regex.js";
import type { Message } from "../suite/types.js";
import type { CompletionRequest, CompletionResponse, Provider } from "./types.js";

export interface MockRule {
  /** substring (case-insensitive) or /regex/ matched against the last user message */
  match: string;
  reply?: string;
  /**
   * Alternatives for fake sampling: temperature 0 always gets the first one,
   * anything above picks one by hashing the request. Same request, same pick,
   * so runs stay reproducible while a matrix over temperatures still shows
   * different answers.
   */
  replies?: string[];
  /** only apply the rule for this model */
  model?: string;
}

export interface MockOptions {
  responses?: MockRule[];
  /** "echo" returns the last user message; anything else is returned verbatim */
  fallback?: string;
  /** pretend to think for this long; for poking at concurrency and progress output */
  latencyMs?: number;
}

function lastUser(messages: Message[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") return messages[i]!.content;
  }
  return "";
}

const STOPWORDS = new Set(
  (
    "the and with that this should must reply output answer mentions mention includes include does from about " +
    "have into than then them they their your some only also when what which while each very more most less " +
    "clear clearly briefly brief response user customer"
  ).split(" "),
);

function keywords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

function tag(prompt: string, name: string): string | undefined {
  return new RegExp(`<${name}>\\n?([\\s\\S]*?)\\n?</${name}>`).exec(prompt)?.[1];
}

/**
 * Poor man's grader for `*judge*` models: each rubric bullet counts as covered
 * when at least half of its keywords show up in the output (prefix match, so
 * "apologise" covers "apologising"). Obviously not a real judge, but it is
 * deterministic and good enough to exercise the plumbing.
 */
export function heuristicJudge(prompt: string): string | undefined {
  const rubric = tag(prompt, "rubric");
  const output = tag(prompt, "output");
  if (rubric === undefined || output === undefined) return undefined;

  const bullets = rubric
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
  const items = bullets.length ? bullets : [rubric];
  const words = new Set(keywords(output));
  const has = (k: string) => [...words].some((w) => w.startsWith(k.slice(0, Math.max(4, k.length - 2))));

  const missing: string[] = [];
  for (const item of items) {
    const ks = keywords(item);
    const hit = ks.filter(has).length;
    if (ks.length > 0 && hit * 2 < ks.length) missing.push(item);
  }
  const score = Math.round(((items.length - missing.length) / items.length) * 100) / 100;
  const reason = missing.length
    ? `missing: ${missing.join("; ")}`
    : `covers all ${items.length} rubric point${items.length === 1 ? "" : "s"}`;
  return JSON.stringify({ score, reason });
}

function pick(rule: MockRule, req: CompletionRequest): string {
  const options = rule.replies?.length ? rule.replies : [rule.reply ?? ""];
  if (!req.temperature || options.length === 1) return options[0]!;
  const h = sha256(stableStringify({ model: req.model, t: req.temperature, messages: req.messages }));
  return options[parseInt(h.slice(0, 8), 16) % options.length]!;
}

function countTokens(text: string): number {
  // close enough for a fake
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Deterministic stand-in for a model. Same request in, same text out, no
 * network. Used by the tests and the examples.
 */
export class MockProvider implements Provider {
  readonly id = "mock";
  readonly cacheId: string;

  constructor(private readonly options: MockOptions = {}) {
    this.cacheId = `mock:${sha256(stableStringify(options)).slice(0, 16)}`;
  }

  async complete(req: CompletionRequest): Promise<CompletionResponse> {
    const input = lastUser(req.messages);
    // judge prompts embed the graded input/output, so ordinary rules would
    // happily match them too. Judges only listen to rules that name them.
    const isJudge = /judge/i.test(req.model);
    let text: string | undefined;
    for (const rule of this.options.responses ?? []) {
      if (isJudge ? rule.model !== req.model : rule.model && rule.model !== req.model) continue;
      if (textMatcher(rule.match)(input)) {
        text = pick(rule, req);
        break;
      }
    }
    if (text === undefined && isJudge) text = heuristicJudge(input);
    if (text === undefined) {
      const fallback = this.options.fallback ?? "echo";
      text = fallback === "echo" ? input : fallback;
    }
    if (this.options.latencyMs) await new Promise((r) => setTimeout(r, this.options.latencyMs));
    const promptTokens = req.messages.reduce((n, m) => n + countTokens(m.content), 0);
    return { text, usage: { promptTokens, completionTokens: countTokens(text) } };
  }
}
