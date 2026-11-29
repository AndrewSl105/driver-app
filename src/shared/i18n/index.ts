import { createT } from '../lib/i18n';
import en from './en.json';

/** Text shared by every layer: errors, common actions, empty states. */
export const strings = en;
export const t = createT(en);
