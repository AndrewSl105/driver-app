import { createT } from '../../../shared/lib/i18n';
import en from './en.json';
import uk from './uk.json';

/** The header's theme button and its sheet. */
export const t = createT(en);

/**
 * Ukrainian, ready for the locale switch shared/lib/i18n doesn't have yet (the app is English-only
 * today). Typed against en.json, so a missing or extra key fails typecheck.
 */
export const ukText: typeof en = uk;
