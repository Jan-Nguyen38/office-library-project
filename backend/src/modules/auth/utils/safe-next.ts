// Post-login redirect target: only same-site paths. "//evil.com" and "/\evil.com" are
// protocol-relative URLs to browsers, so they are rejected along with absolute URLs.
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || next.length > 2048) return '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  // Control characters (CR/LF could split headers) are rejected on purpose
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/';
  return next;
}
