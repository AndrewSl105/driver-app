/**
 * Speech recognition, behind one interface.
 *
 * SIMULATED. Speech-to-text for React Native is a native module (e.g. @react-native-voice/voice), so it
 * needs a development build: Expo Go only ships its bundled modules, and the Web Speech API exists only
 * on web. For the demo, `mockRecognizer` takes its "heard" phrase from the phrase picker in the
 * listening sheet (or the debug chips) and plays it back as live transcription: partials character by
 * character (25–55 ms each), then the final text 350 ms later. Nothing chosen within 7 s → an empty
 * final, which the screen treats as "didn't catch that".
 *
 * Understanding is real: see parseCommand.ts. To ship real recognition, replace `mockRecognizer` with
 * an on-device STT implementation of `Recognizer`. Nothing else changes.
 *
 * No React or RN imports here; the picker UI subscribes through `phrasePicker`.
 */
import { t } from '../i18n';

export interface Recognizer {
  /** Begins "listening". */
  start(): void;
  stop(): void;
  onPartial(cb: (text: string) => void): void;
  onFinal(cb: (text: string) => void): void;
}

export const SILENCE_TIMEOUT_MS = 7_000;
const FINAL_DELAY_MS = 350;
const charDelay = () => 25 + Math.random() * 30;

/** The demo phrases: the sheet picker and the debug tools show the same chips. */
export const DEMO_PHRASES: readonly string[] = [
  t('demoPhrases.arrived'),
  t('demoPhrases.late'),
  t('demoPhrases.traffic'),
  t('demoPhrases.next'),
  t('demoPhrases.passenger'),
  t('demoPhrases.breakdown'),
  t('demoPhrases.yes'),
  t('demoPhrases.no'),
  t('demoPhrases.undo'),
  t('demoPhrases.complete'),
  t('demoPhrases.call'),
  t('demoPhrases.ukArrived'),
  t('demoPhrases.ukLate'),
  t('demoPhrases.ukTraffic'),
  t('demoPhrases.nonsense'),
];

type Listener = () => void;

interface PickerState {
  /** The mock is listening and will accept a phrase. */
  listening: boolean;
  /** A phrase is being "heard" (partials are typing in). */
  hearing: boolean;
}

let picker: PickerState = { listening: false, hearing: false };
const listeners = new Set<Listener>();
const setPicker = (patch: Partial<PickerState>) => {
  picker = { ...picker, ...patch };
  listeners.forEach((l) => l());
};

let partialCb: ((t: string) => void) | null = null;
let finalCb: ((t: string) => void) | null = null;
let timers: ReturnType<typeof setTimeout>[] = [];
const clearTimers = () => {
  timers.forEach(clearTimeout);
  timers = [];
};

function emitFinal(text: string) {
  clearTimers();
  setPicker({ listening: false, hearing: false });
  finalCb?.(text);
}

const mockRecognizer: Recognizer = {
  start() {
    clearTimers();
    setPicker({ listening: true, hearing: false });
    timers.push(setTimeout(() => emitFinal(''), SILENCE_TIMEOUT_MS));
  },
  stop() {
    clearTimers();
    setPicker({ listening: false, hearing: false });
  },
  onPartial(cb) {
    partialCb = cb;
  },
  onFinal(cb) {
    finalCb = cb;
  },
};

/** The demo side of the mock: what the picker chips and the text field call. */
export const phrasePicker = {
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  get: () => picker,
  /** "Say" a phrase. Ignored unless the recognizer is listening and not already hearing one. */
  say(phrase: string): boolean {
    if (!picker.listening || picker.hearing) return false;
    clearTimers();
    setPicker({ hearing: true });
    const chars = Array.from(phrase);
    let delay = 0;
    chars.forEach((_, i) => {
      delay += charDelay();
      timers.push(setTimeout(() => partialCb?.(chars.slice(0, i + 1).join('')), delay));
    });
    timers.push(setTimeout(() => emitFinal(phrase), delay + FINAL_DELAY_MS));
    return true;
  },
};

/** A phrase from the debug tools, said as soon as the trip screen's mic opens. */
let queued: string | null = null;
export const demoQueue = {
  set: (phrase: string) => {
    queued = phrase;
  },
  take: (): string | null => {
    const q = queued;
    queued = null;
    return q;
  },
};

/** The single place to swap in a real speech-to-text module later. */
export const recognizer: Recognizer = mockRecognizer;
