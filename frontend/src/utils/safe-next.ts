// Post-login target: only same-site paths ("//host" and "/\host" are protocol-relative URLs)
export function safeNext(next: string | null | undefined): string {
  if (!next || next.length > 2048) return '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/';
  return next;
}

export const loginPath = (next: string) => `/login?next=${encodeURIComponent(safeNext(next))}`;
