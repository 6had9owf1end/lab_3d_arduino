/**
 * Pure headless helpers for grid snapping wire waypoints and buffering numeric
 * Serial Monitor output for the 2D Serial Plotter. Zero DOM / Three.js imports.
 */

export function snapToGridCm(val: number, step = 0.254): number {
  if (!Number.isFinite(val) || !Number.isFinite(step) || step <= 0) return 0;
  return Math.round(val / step) * step;
}

const TRAILING_NUM_RE = /(?:^|[\s:=])(-?\d+(?:\.\d+)?)\s*$/;

export function parseSerialPlotNumber(line: string): number | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const match = TRAILING_NUM_RE.exec(trimmed);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) ? val : null;
}

export interface SerialPlotRange {
  min: number;
  max: number;
  last: number | null;
}

export class SerialPlotBuffer {
  private readonly samples: number[] = [];

  constructor(private readonly maxPoints = 100) {}

  pushLine(line: string): number | null {
    const val = parseSerialPlotNumber(line);
    if (val === null) return null;
    this.samples.push(val);
    if (this.samples.length > this.maxPoints) {
      this.samples.shift();
    }
    return val;
  }

  clear(): void {
    this.samples.length = 0;
  }

  getSamples(): readonly number[] {
    return this.samples;
  }

  getRange(): SerialPlotRange {
    if (this.samples.length === 0) {
      return { min: 0, max: 1, last: null };
    }
    let min = this.samples[0];
    let max = this.samples[0];
    for (let i = 1; i < this.samples.length; i++) {
      const v = this.samples[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const last = this.samples[this.samples.length - 1];
    if (Math.abs(max - min) < 1e-6) {
      const pad = Math.max(1, Math.abs(min) * 0.1);
      return { min: min - pad, max: max + pad, last };
    }
    const pad = (max - min) * 0.08;
    return { min: min - pad, max: max + pad, last };
  }
}
