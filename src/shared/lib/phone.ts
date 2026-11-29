/**
 * "+4930123456789" → "+49 301 2345 6789". A readable grouping for the call row, not a full
 * numbering-plan implementation: country code, then 2-4-4 (10 digits), 3-4-4 (11), or 3-4-rest
 * (longer); shorter numbers in threes. The tel: link keeps the raw value.
 */

/** E.164 country codes that are one or two digits long; everything else is treated as three. */
const ONE_DIGIT = new Set(['1', '7']);
const TWO_DIGIT = new Set([
  '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49',
  '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84',
  '86', '90', '91', '92', '93', '94', '95', '98',
]);

function groups(digits: string, sizes: number[]): string[] {
  const out: string[] = [];
  let i = 0;
  for (const n of sizes) {
    if (i >= digits.length) break;
    out.push(digits.slice(i, i + n));
    i += n;
  }
  if (i < digits.length) out.push(digits.slice(i));
  return out;
}

/**
 * The `tel:` link for a number that came from the server: digits and one leading "+".
 * Anything that isn't a plainly written phone number is refused (null) rather than cleaned up, so a
 * tampered value can't smuggle in a pause-and-dial suffix or a USSD/MMI code ("*", "#", ",", ";"),
 * and the app never dials a number other than the one shown.
 */
export function telUrl(phone: string): string | null {
  const trimmed = phone.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 15) return null;
  return `tel:${trimmed.startsWith('+') ? '+' : ''}${digits}`;
}

export function formatPhone(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  if (!e164.trim().startsWith('+') || digits.length < 8) return e164.trim();
  const cc = ONE_DIGIT.has(digits[0]) ? digits.slice(0, 1) : TWO_DIGIT.has(digits.slice(0, 2)) ? digits.slice(0, 2) : digits.slice(0, 3);
  const rest = digits.slice(cc.length);
  const sizes =
    rest.length === 10 ? [2, 4, 4] : rest.length === 11 ? [3, 4, 4] : rest.length > 11 ? [3, 4] : [3, 3, 3];
  return `+${cc} ${groups(rest, sizes).join(' ')}`;
}
