/**
 * Text lives in JSON, one `i18n/en.json` per slice; code reads it through a typed `t()`.
 *
 *   // <slice>/i18n/index.ts: import the slice's en.json, then
 *   export const t = createT(en);
 *   t('login.greeting.morning')                  → "Good morning"
 *   t('welcome.switchAccount', { name: 'Lena' }) → "Not Lena? Switch account"
 *
 * Keys are checked at compile time (a typo or a removed key fails typecheck). Placeholders are
 * `{name}`; a missing value leaves the placeholder visible rather than printing "undefined".
 * Plurals: separate keys (`_one` / `_other`) chosen in code with `plural()`.
 *
 * Only English today. A second language is another JSON next to en.json and a locale switch here
 * (expo-localization). Pure: the node tests load it.
 */

type Dict = { readonly [key: string]: string | Dict };

/** Every dotted path in a dictionary that ends at a string. */
export type TextKey<D> = {
  [K in keyof D & string]: D[K] extends string ? K : D[K] extends Dict ? `${K}.${TextKey<D[K]>}` : never;
}[keyof D & string];

export type TextVars = Readonly<Record<string, string | number>>;

export type Translate<D> = (key: TextKey<D>, vars?: TextVars) => string;

export function format(template: string, vars?: TextVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export function createT<D extends Dict>(dict: D): Translate<D> {
  return (key, vars) => {
    let node: string | Dict | undefined = dict;
    for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
    // Unreachable with typed keys; shows the key instead of crashing if a JSON file is edited by hand.
    if (typeof node !== 'string') return key;
    return format(node, vars);
  };
}

/** English plural suffix: `t(`stops${plural(n)}`, { n })` picks `stops_one` or `stops_other`. */
export const plural = (n: number): '_one' | '_other' => (n === 1 ? '_one' : '_other');
