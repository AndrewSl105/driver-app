/**
 * "Northfield Plant · Gate 2" or "Northfield Plant, Gate 2" → { name: "Northfield Plant", detail: "Gate 2" }.
 * The name is what a driver recognises on the road; the detail (gate, bay, terminal) is secondary.
 */
export function splitPlace(place: string): { name: string; detail: string | null } {
  const sep = place.includes(' · ') ? ' · ' : place.includes(', ') ? ', ' : null;
  if (!sep) return { name: place.trim(), detail: null };
  const i = place.indexOf(sep);
  const detail = place.slice(i + sep.length).trim();
  return { name: place.slice(0, i).trim(), detail: detail || null };
}

/** "1 h 55 min" → "1h 55m", for a tight duration label. */
export function formatDurationCompact(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
