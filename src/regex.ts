/**
 * Accepts either "/pattern/flags" or a bare pattern. Bare patterns are used
 * as-is, so `foo.*bar` works without slashes.
 */
export function parseRegex(source: string): RegExp {
  const m = /^\/(.*)\/([dgimsuvy]*)$/s.exec(source);
  if (m) return new RegExp(m[1]!, m[2]);
  return new RegExp(source);
}

export function looksLikeRegex(source: string): boolean {
  return /^\/.*\/[dgimsuvy]*$/s.test(source);
}
