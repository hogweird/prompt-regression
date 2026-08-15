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

/**
 * The matching rule used everywhere a user gives a pattern (--filter, mock
 * rules): /regex/flags, or else a case-insensitive substring.
 */
export function textMatcher(pattern: string): (text: string) => boolean {
  if (looksLikeRegex(pattern)) {
    const re = parseRegex(pattern);
    return (text) => re.test(text);
  }
  const needle = pattern.toLowerCase();
  return (text) => text.toLowerCase().includes(needle);
}
