/**
 * Accepts either "/pattern/flags" or a bare pattern. Bare patterns are used
 * as-is, so `foo.*bar` works without slashes.
 *
 * g and y are dropped: they make .test() stateful (lastIndex), and compiled
 * patterns are cached and shared, so /x/g used to pass, fail, pass, fail...
 * across results. Nothing here needs them.
 */
export function parseRegex(source: string): RegExp {
  const m = /^\/(.*)\/([dgimsuvy]*)$/s.exec(source);
  if (m) return new RegExp(m[1]!, m[2]!.replace(/[gy]/g, ""));
  return new RegExp(source);
}

export function looksLikeRegex(source: string): boolean {
  return /^\/.*\/[dgimsuvy]*$/s.test(source);
}
