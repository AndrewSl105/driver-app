const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?\d{7,15}$/;

/** Login accepts an email or a phone number (spaces, dashes and brackets are ignored). */
export function validateIdentifier(value: string): string | null {
  const v = value.trim();
  if (!v) return 'Enter your phone number or email.';
  if (v.includes('@')) return EMAIL_RE.test(v) ? null : 'That email doesn’t look right.';
  return PHONE_RE.test(v.replace(/[\s()-]/g, '')) ? null : 'Enter a phone number with country code, e.g. +49 151 …';
}
