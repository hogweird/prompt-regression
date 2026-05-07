import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";

const SKIP_DIRS = new Set(["node_modules", ".git", ".prompt-regression"]);

/**
 * Fixture and schema files are YAML too, so when walking a directory only
 * files that parse to a mapping with `cases` count as suites. Files named
 * explicitly are taken as-is (and fail loudly if they're not suites).
 */
async function looksLikeSuite(file: string): Promise<boolean> {
  try {
    const doc: unknown = parse(await readFile(file, "utf8"));
    return typeof doc === "object" && doc !== null && !Array.isArray(doc) && "cases" in doc;
  } catch {
    return false;
  }
}

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const out: string[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...(await walk(full)));
    } else if (/\.ya?ml$/i.test(e.name) && (await looksLikeSuite(full))) {
      out.push(full);
    }
  }
  return out;
}

export async function findSuites(paths: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) {
    if ((await stat(p)).isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return [...new Set(out)];
}
