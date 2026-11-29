import { useEffect, type RefObject } from 'react';
import type { Command } from '../model/parseCommand';
import { demoQueue, phrasePicker, recognizer } from '../model/recognizer';
import { voiceReplies } from '../model/voiceReplies';

interface Session {
  /** Set while the sheet is closing or gone: late partials are ignored. */
  closedRef: RefObject<boolean>;
  /** A command waiting for yes / no. */
  pendingRef: RefObject<{ cmd: Command } | null>;
  patch: (p: { transcript: string; final: boolean; state?: { tone: 'listening'; text: string } }) => void;
  handleFinal: (text: string) => void;
  clearClose: () => void;
}

/**
 * Wires the recognizer to the voice sheet for as long as it is mounted: starts listening, plays a
 * queued demo phrase, and on unmount stops listening and speaking and detaches the callbacks.
 * The final-result handler is kept current; everything else is bound once per mount.
 */
export function useRecognizerSession({ closedRef, pendingRef, patch, handleFinal, clearClose }: Session) {
  useEffect(() => {
    closedRef.current = false;
    recognizer.onPartial((t) => {
      if (!closedRef.current) patch({ transcript: t, final: false, ...(pendingRef.current ? { state: { tone: 'listening', text: 'Listening for yes or no…' } } : {}) });
    });
    recognizer.onFinal((t) => handleFinal(t));
    recognizer.start(); // the state already starts at "Listening…"
    const q = demoQueue.take();
    const t = q ? setTimeout(() => phrasePicker.say(q), 500) : null;
    return () => {
      closedRef.current = true;
      if (t) clearTimeout(t);
      clearClose();
      recognizer.stop();
      recognizer.onPartial(() => {});
      recognizer.onFinal(() => {});
      voiceReplies.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Keep the final handler current (it closes over fresh callbacks).
  useEffect(() => {
    recognizer.onFinal((t) => handleFinal(t));
  }, [handleFinal]);
}
