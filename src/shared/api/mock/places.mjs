// Pickup moves for the mock dispatcher. Pure, so they can be tested without the server.

const ALT = { Bay: ['Bay 4', 'Bay 7', 'Bay 2'], Gate: ['Gate 1', 'Gate 2', 'Gate 3'] };
const ALT_SUFFIX = ' (alt. entrance)';

/** Next pickup spot in a fixed rotation. Never grows the string, however often it is called. */
export function movePickup(place) {
  const m = /(Bay|Gate) \d+/.exec(place);
  if (!m) {
    // No bay or gate to rotate: toggle one suffix on and off.
    return place.endsWith(ALT_SUFFIX) ? place.slice(0, -ALT_SUFFIX.length) : place + ALT_SUFFIX;
  }
  const list = ALT[m[1]];
  const i = list.indexOf(m[0]);
  const next = list[(i + 1) % list.length];
  return place.replace(m[0], i < 0 ? list[0] : next);
}

/** Removes suffixes that older mock versions stacked up ("… (north side) (north side)"). */
export function cleanPlace(place) {
  return place.replace(/( \((north|south) side\)| \(alt\. entrance\))+$/, '');
}
