// Personal Google accounts: Google sends no `hd` claim for them, so they can only be matched by email domain.
// Listing one of these in ALLOWED_EMAIL_DOMAINS lets ANY personal Gmail account sign in.
export const CONSUMER_GOOGLE_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

// Workspace domains must match both the email domain and the `hd` claim (hd cannot be faked by a
// personal account). Consumer domains must be listed and must have no `hd` at all.
export function isAllowedGoogleAccount(
  email: string,
  hd: string | undefined,
  emailVerified: boolean,
  allowedDomains: readonly string[],
): boolean {
  if (!emailVerified) return false;
  const emailDomain = (email.toLowerCase().split('@')[1] ?? '');
  if (!allowedDomains.includes(emailDomain)) return false;
  const hostedDomain = (hd ?? '').toLowerCase();
  if (CONSUMER_GOOGLE_DOMAINS.has(emailDomain)) return hostedDomain === '';
  return hostedDomain === emailDomain;
}
