// Shared exercise-category colors for the Circuit (Board/Feed/Charts/profiles all use these).
// Single source of truth so the palette can't drift between views.
export const CAT_COLORS: Record<string, string> = {
  arms: '#f46b6b',
  core: '#a78bfa',
  legs: '#5b9cf6',
  bike: '#2ec4b6',
  skate: '#fb923c',
  run: '#22cc78',
  walk: '#f5c060',
  other: '#9aa0aa',
}

export const catColor = (c?: string): string => CAT_COLORS[c || 'other'] || '#9aa0aa'

/**
 * A person's colour as it arrives from the server, or grey if it is not a colour.
 *
 * ⚠️ `circuit_people.color` IS PLAIN TEXT WITH NO CHECK, and the owner of a person can write any
 * string into it. The palette in the circuits panel is only a UI limit. Every place it is drawn
 * hands it straight to a style (`background: p.color`), and `url(https://…)` is a valid
 * background, so a value like that would make the browser of every member who opens the Feed
 * fetch an address the owner chose: their IP, their browser, and when they looked. A hex colour
 * is the only thing the palette ever wrote, so it is the only thing let through.
 */
const HEX_COLOUR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
export const safeColor = (c: unknown, fallback = '#888'): string =>
  typeof c === 'string' && HEX_COLOUR.test(c) ? c : fallback
