import { t } from '../i18n';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?\d{7,15}$/;

/** Login accepts an email or a phone number (spaces, dashes and brackets are ignored). */
export function validateIdentifier(value: string): string | null {
  const v = value.trim();
  if (!v) return t('identifier.empty');
  if (v.includes('@')) return EMAIL_RE.test(v) ? null : t('identifier.badEmail');
  return PHONE_RE.test(v.replace(/[\s()-]/g, '')) ? null : t('identifier.badPhone');
}
