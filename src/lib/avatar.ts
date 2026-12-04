/** Badge colors, all readable with white text. */
const PALETTE = [
  '#2563EB', // blue
  '#7C3AED', // violet
  '#059669', // green
  '#D97706', // amber
  '#DB2777', // pink
  '#DC2626', // red
  '#0891B2', // cyan
  '#4F46E5', // indigo
  '#65A30D', // lime
  '#9333EA', // purple
  '#EA580C', // orange
  '#0F766E', // teal
];

const normalize = (name: string) => name.trim().toLowerCase().normalize('NFC');

/** FNV-1a 32-bit hash: stable across devices and sessions for the same first name. */
export function hashName(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of normalize(name)) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const colorFor = (name: string) => PALETTE[hashName(name) % PALETTE.length];

/** First character of the first name, uppercased (handles accents and emoji). */
export const initialOf = (name: string) => (Array.from(name.trim())[0] ?? '?').toUpperCase();

function toRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** sRGB -> CIELAB (D65), the color space where Euclidean distance matches perceived difference. */
function toLab(hex: string): [number, number, number] {
  const [r, g, b] = toRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Perceived difference between two #RRGGBB colors (CIE76 ΔE: 0 = identical, ~2 = barely visible). */
export function colorDistance(a: string, b: string) {
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** Below this distance the badge blends into the tile, so it gets a halo. */
const MIN_BADGE_DISTANCE = 25;

/** Halo color to separate the badge from the tile, or null when the badge already stands out. */
export function haloFor(badge: string, tileBg: string): string | null {
  if (colorDistance(badge, tileBg) >= MIN_BADGE_DISTANCE) return null;
  return toLab(tileBg)[0] < 60 ? '#FFFFFF' : '#1E293B';
}
