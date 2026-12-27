/** Standard IEC 60062 4-band resistor color code utility (10 Ω – 10 MΩ, ±5% gold). */

export const MIN_RESISTANCE_OHMS = 10;
export const MAX_RESISTANCE_OHMS = 10_000_000;

export const RESISTOR_PRESETS: readonly number[] = [
  220,
  330,
  1000,
  4700,
  10000,
];

const DIGIT_COLORS: readonly string[] = [
  '#18181b', // 0 - black
  '#78350f', // 1 - brown
  '#dc2626', // 2 - red
  '#ea580c', // 3 - orange
  '#eab308', // 4 - yellow
  '#16a34a', // 5 - green
  '#2563eb', // 6 - blue
  '#7c3aed', // 7 - violet
  '#6b7280', // 8 - gray
  '#f8fafc', // 9 - white
];

const MULTIPLIER_COLORS: Record<number, string> = {
  [-2]: '#c0c0c0', // ×0.01 silver
  [-1]: '#d4af37', // ×0.1 gold
  0: '#18181b',    // ×1 black
  1: '#78350f',    // ×10 brown
  2: '#dc2626',    // ×100 red
  3: '#ea580c',    // ×1k orange
  4: '#eab308',    // ×10k yellow
  5: '#16a34a',    // ×100k green
  6: '#2563eb',    // ×1M blue
  7: '#7c3aed',    // ×10M violet
};

const TOLERANCE_GOLD = '#d4af37';

export function clampResistance(ohms: number): number {
  if (!Number.isFinite(ohms)) return 220;
  return Math.min(Math.max(ohms, MIN_RESISTANCE_OHMS), MAX_RESISTANCE_OHMS);
}

/**
 * Returns [band1, band2, multiplierBand, toleranceBand] hex colors for a
 * 4-band ±5% resistor in the range 10 Ω – 10 MΩ.
 */
export function getResistorBands(ohms: number): [string, string, string, string] {
  const value = clampResistance(ohms);
  let exp = Math.floor(Math.log10(value)) - 1;
  let sig = Math.round(value / Math.pow(10, exp));

  if (sig >= 100) {
    sig = Math.round(sig / 10);
    exp += 1;
  } else if (sig < 10) {
    sig = 10;
  }

  const d1 = Math.floor(sig / 10);
  const d2 = sig % 10;
  const band1 = DIGIT_COLORS[Math.min(Math.max(d1, 0), 9)];
  const band2 = DIGIT_COLORS[Math.min(Math.max(d2, 0), 9)];
  const band3 = MULTIPLIER_COLORS[Math.min(Math.max(exp, -2), 7)] ?? '#18181b';
  return [band1, band2, band3, TOLERANCE_GOLD];
}

function formatCleanNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatResistance(ohms: number): string {
  const value = clampResistance(ohms);
  if (value >= 1_000_000) {
    return `${formatCleanNumber(value / 1_000_000)} МОм`;
  }
  if (value >= 1000) {
    return `${formatCleanNumber(value / 1000)} кОм`;
  }
  return `${formatCleanNumber(value)} Ω`;
}
