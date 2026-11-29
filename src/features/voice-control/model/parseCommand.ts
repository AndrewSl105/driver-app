/**
 * Voice understanding: free text (English or Ukrainian) → one command. Pure, no React or RN.
 *
 * Recognition is simulated (see recognizer.ts); this parser is the real thing. It never guesses:
 * anything that matches no rule is `none`, and the screen answers "Sorry, I didn't get that".
 *
 * Rules run in a fixed order so the dangerous intents win ties: "broke down, we'll be late" is a
 * breakdown, not a delay.
 *
 * Word boundaries: JavaScript's \b only knows ASCII letters, so /\bзатор/ never matches anything.
 * Every rule uses Unicode lookarounds with the `u` flag instead: (?<!\p{L}) before a word, and
 * (?!\p{L}) after short whole words (yes / no / так / ні…) so "nobody" or "ніхто" don't match.
 * Stems (поломк, запізн, пробк) only get the left boundary, so their endings can vary.
 */

export type Command =
  | { intent: 'checkin' }
  | { intent: 'late'; minutes?: number }
  | { intent: 'traffic'; minutes?: number }
  | { intent: 'passenger' }
  | { intent: 'breakdown' }
  | { intent: 'complete' }
  | { intent: 'next' }
  | { intent: 'call' }
  | { intent: 'undo' }
  | { intent: 'yes' }
  | { intent: 'no' }
  | { intent: 'none' };

export type Intent = Command['intent'];

const L = '(?<!\\p{L})';
const R = '(?!\\p{L})';
/** Alternatives that must stand as whole words. */
const words = (alts: string) => new RegExp(`${L}(?:${alts})${R}`, 'u');
/** Alternatives that may be followed by more letters (stems, inflected forms). */
const stems = (alts: string) => new RegExp(`${L}(?:${alts})`, 'u');

const YES = words('yes|yeah|yep|confirm|так|да|підтверджую');
const NO = words('no|nope|cancel|ні|скасуй|відміна');

/** Checked in this order (after yes/no, which only count while a confirmation is pending). */
const RULES: { intent: Exclude<Intent, 'yes' | 'no' | 'none'>; re: RegExp }[] = [
  { intent: 'undo', re: words('undo|cancel that|скасуй|відміни') },
  { intent: 'breakdown', re: stems('break ?down|broke down|broken|engine|flat tyre|flat tire|поломк|зламав|не заводиться|колесо') },
  { intent: 'complete', re: stems("complete|finish|end (?:the )?trip|завершив|кінець рейсу") },
  { intent: 'traffic', re: stems('traffic|jam|stuck|затор|пробк|застряг|стоїмо') },
  { intent: 'late', re: stems('late|delay|behind|запізн|затримую') },
  { intent: 'passenger', re: stems('passenger|пасажир') },
  { intent: 'call', re: stems('call|ring|подзвони|зателефонуй|диспетчер') },
  { intent: 'next', re: stems("what's next|next stop|where next|наступна|куди далі|що далі") },
  { intent: 'checkin', re: stems("arrived|i'm here|we're here|at the stop|check ?in|прибув|прибули|на місці|на зупинці|приїхав") },
];

/** Number words, longest first so "fifteen" / "п'ятнадцять" win over "five" / "п'ять". */
const NUMBER_WORDS = (
  [
    ['five', 5],
    ['ten', 10],
    ['fifteen', 15],
    ['twenty', 20],
    ['thirty', 30],
    ["п'ять", 5],
    ['десять', 10],
    ["п'ятнадцять", 15],
    ['двадцять', 20],
    ['тридцять', 30],
  ] as [string, number][]
)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([w, n]) => ({ re: new RegExp(`${L}${w}`, 'u'), n }));

export function normalise(text: string): string {
  return text.toLowerCase().replace(/[’`ʼ]/g, "'").replace(/\s+/g, ' ').trim();
}

/** "10", "15 min", "хвилин 20", "fifteen", "п'ятнадцять" → minutes. */
export function extractMinutes(normalised: string): number | undefined {
  const digits = normalised.match(/(?<!\d)(\d{1,3})(?!\d)/);
  if (digits) {
    const n = Number(digits[1]);
    return n > 0 ? n : undefined;
  }
  return NUMBER_WORDS.find((w) => w.re.test(normalised))?.n;
}

export function parseCommand(text: string, ctx: { awaitingConfirm: boolean }): Command {
  const t = normalise(text);
  if (!t) return { intent: 'none' };
  if (ctx.awaitingConfirm) {
    if (YES.test(t)) return { intent: 'yes' };
    if (NO.test(t)) return { intent: 'no' };
  }
  for (const rule of RULES) {
    if (!rule.re.test(t)) continue;
    if (rule.intent === 'late' || rule.intent === 'traffic') {
      const minutes = extractMinutes(t);
      return minutes !== undefined ? { intent: rule.intent, minutes } : { intent: rule.intent };
    }
    return { intent: rule.intent };
  }
  return { intent: 'none' };
}
