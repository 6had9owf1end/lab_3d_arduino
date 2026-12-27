import { CircuitGraph } from './CircuitGraph';
import type {
  LedSimState,
  LedStatus,
  MnaSolveInput,
  MnaSolveResult,
  PhysicsComponent,
  ResistorSimState,
} from './types';

export const LED_VF = 1.8; // V — yields ~13.33 mA for 5V -> 220 Ω -> LED -> GND
export const LED_R_ON = 20; // Ω — small internal forward resistance
export const DEFAULT_RESISTOR_OHMS = 220; // Ω
export const SHORT_CIRCUIT_OHMS = 1.0; // Ω
export const OVERHEAT_THRESHOLD_MA = 25.0;
export const BURN_THRESHOLD_MA = 40.0;

const G_MIN = 1e-9; // S — floating island regularization
const G_LED_OFF = 1e-9; // S — reverse-biased / off LED conductance
const MAX_LED_ITERATIONS = 8;

interface VoltageSource {
  label: string;
  pinId: string;
  net: string;
  voltage: number;
}

interface LedEndpoints {
  comp: PhysicsComponent;
  anodePin: string;
  cathodePin: string;
  anodeNet: string;
  cathodeNet: string;
  selfShorted: boolean;
  burned: boolean;
}

interface ResistorEndpoints {
  comp: PhysicsComponent;
  pinA: string;
  pinB: string;
  netA: string;
  netB: string;
  resistanceOhms: number;
  selfShorted: boolean;
}

function getLedPins(comp: PhysicsComponent): [string, string] {
  const keys = Object.keys(comp.pins);
  const anodePin = comp.pins.leg_anode ?? comp.pins.anode ?? comp.pins[keys[0]] ?? '';
  const cathodePin = comp.pins.leg_cathode ?? comp.pins.cathode ?? comp.pins[keys[1]] ?? '';
  return [anodePin, cathodePin];
}

function getResistorPins(comp: PhysicsComponent): [string, string] {
  const keys = Object.keys(comp.pins);
  const pinA = comp.pins.leg_1 ?? comp.pins[keys[0]] ?? '';
  const pinB = comp.pins.leg_2 ?? comp.pins[keys[1]] ?? '';
  return [pinA, pinB];
}

/** Gaussian elimination with partial pivoting for dense A * x = b. */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const mat = A.map((row) => row.slice());
  const rhs = b.slice();

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(mat[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(mat[r][col]);
      if (val > pivotAbs) {
        pivotAbs = val;
        pivotRow = r;
      }
    }

    if (pivotAbs < 1e-12) {
      return null;
    }

    if (pivotRow !== col) {
      const tmpRow = mat[col];
      mat[col] = mat[pivotRow];
      mat[pivotRow] = tmpRow;
      const tmpVal = rhs[col];
      rhs[col] = rhs[pivotRow];
      rhs[pivotRow] = tmpVal;
    }

    const pivot = mat[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = mat[r][col] / pivot;
      if (factor === 0) continue;
      mat[r][col] = 0;
      for (let c = col + 1; c < n; c++) {
        mat[r][c] -= factor * mat[col][c];
      }
      rhs[r] -= factor * rhs[col];
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = rhs[r];
    for (let c = r + 1; c < n; c++) {
      sum -= mat[r][c] * x[c];
    }
    x[r] = sum / mat[r][r];
  }
  return x;
}

function buildZeroResult(
  ledsInfo: readonly LedEndpoints[],
  resistorsInfo: readonly ResistorEndpoints[],
  shortCircuit: boolean,
  shortCircuitMessage?: string,
): MnaSolveResult {
  const leds: Record<string, LedSimState> = {};
  for (const l of ledsInfo) {
    leds[l.comp.id] = {
      id: l.comp.id,
      status: l.burned ? 'BURNED' : 'OFF',
      currentMa: 0,
      voltageDrop: 0,
      reversedPolarity: false,
      selfShorted: l.selfShorted,
    };
  }

  const resistors: Record<string, ResistorSimState> = {};
  for (const r of resistorsInfo) {
    resistors[r.comp.id] = {
      id: r.comp.id,
      resistanceOhms: r.resistanceOhms,
      currentMa: 0,
      voltageDrop: 0,
      powerMw: 0,
      selfShorted: r.selfShorted,
    };
  }

  return {
    shortCircuit,
    shortCircuitMessage,
    nodeVoltages: {},
    leds,
    resistors,
  };
}

/**
 * Compact DC Modified Nodal Analysis (MNA) solver.
 * Pure headless TypeScript — zero Three.js imports.
 */
export function solveCircuit(input: MnaSolveInput): MnaSolveResult {
  const graph = CircuitGraph.build(input.wires);
  const gndNet = graph.find('pin_GND_1');

  const ledsInfo: LedEndpoints[] = [];
  const resistorsInfo: ResistorEndpoints[] = [];

  for (const comp of input.components) {
    if (comp.kind === 'led') {
      const [anodePin, cathodePin] = getLedPins(comp);
      const anodeNet = graph.find(anodePin);
      const cathodeNet = graph.find(cathodePin);
      ledsInfo.push({
        comp,
        anodePin,
        cathodePin,
        anodeNet,
        cathodeNet,
        selfShorted: anodeNet === cathodeNet,
        burned: input.burnedIds.has(comp.id),
      });
    } else if (comp.kind === 'resistor') {
      const [pinA, pinB] = getResistorPins(comp);
      const netA = graph.find(pinA);
      const netB = graph.find(pinB);
      resistorsInfo.push({
        comp,
        pinA,
        pinB,
        netA,
        netB,
        resistanceOhms: Math.max(comp.resistanceOhms ?? DEFAULT_RESISTOR_OHMS, 1e-6),
        selfShorted: netA === netB,
      });
    }
  }

  if (!input.powered) {
    return buildZeroResult(ledsInfo, resistorsInfo, false);
  }

  // Active ideal voltage sources relative to GND
  const rawSources: VoltageSource[] = [
    { label: '5V', pinId: 'pin_5V', net: graph.find('pin_5V'), voltage: 5.0 },
    { label: '3V3', pinId: 'pin_3V3', net: graph.find('pin_3V3'), voltage: 3.3 },
    {
      label: input.d13High ? 'D13 (HIGH)' : 'D13 (LOW)',
      pinId: 'pin_D13',
      net: graph.find('pin_D13'),
      voltage: input.d13High ? 5.0 : 0.0,
    },
  ];

  if (input.digitalPinStates) {
    for (const [pinId, high] of Object.entries(input.digitalPinStates)) {
      if (pinId === 'pin_D13') continue;
      rawSources.push({
        label: `${pinId.replace(/^pin_/, '')} (${high ? 'HIGH' : 'LOW'})`,
        pinId,
        net: graph.find(pinId),
        voltage: high ? 5.0 : 0.0,
      });
    }
  }

  // 1. Topological short-circuit check (direct wire/rail between incompatible voltage rails)
  const netVoltageMap = new Map<string, VoltageSource>();
  const activeSources: VoltageSource[] = [];

  for (const src of rawSources) {
    if (src.net === gndNet) {
      if (Math.abs(src.voltage) > 0.01) {
        return buildZeroResult(
          ledsInfo,
          resistorsInfo,
          true,
          `Короткое замыкание: ${src.label} соединён с GND!`,
        );
      }
      continue;
    }

    const existing = netVoltageMap.get(src.net);
    if (existing) {
      if (Math.abs(existing.voltage - src.voltage) > 0.01) {
        return buildZeroResult(
          ledsInfo,
          resistorsInfo,
          true,
          `Короткое замыкание: ${existing.label} соединён с ${src.label}!`,
        );
      }
      // Same net & same voltage — deduplicate
      continue;
    }

    netVoltageMap.set(src.net, src);
    activeSources.push(src);
  }

  // 2. Assign indices 0..N-1 to all non-ground Nets
  const netToIndex = new Map<string, number>();
  const registerNet = (net: string) => {
    if (net !== gndNet && !netToIndex.has(net)) {
      netToIndex.set(net, netToIndex.size);
    }
  };

  for (const src of activeSources) registerNet(src.net);
  for (const r of resistorsInfo) {
    registerNet(r.netA);
    registerNet(r.netB);
  }
  for (const l of ledsInfo) {
    registerNet(l.anodeNet);
    registerNet(l.cathodeNet);
  }

  const numNodes = netToIndex.size;
  const numSources = activeSources.length;
  const dim = numNodes + numSources;

  if (dim === 0) {
    return buildZeroResult(ledsInfo, resistorsInfo, false);
  }

  const conducting = new Map<string, boolean>();
  for (const l of ledsInfo) {
    conducting.set(l.comp.id, false);
  }

  const stampConductance = (A: number[][], i: number | undefined, j: number | undefined, g: number) => {
    if (i !== undefined) A[i][i] += g;
    if (j !== undefined) A[j][j] += g;
    if (i !== undefined && j !== undefined) {
      A[i][j] -= g;
      A[j][i] -= g;
    }
  };

  let solution: number[] | null = null;

  // 3. Iterative solve for piecewise-linear diode model (LED Vf + R_on)
  for (let iter = 0; iter < MAX_LED_ITERATIONS; iter++) {
    const A: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
    const z: number[] = new Array<number>(dim).fill(0);

    // Floating node stabilization
    for (let i = 0; i < numNodes; i++) {
      A[i][i] += G_MIN;
    }

    // Stamp resistors
    for (const r of resistorsInfo) {
      if (r.selfShorted) continue;
      const ia = netToIndex.get(r.netA);
      const ib = netToIndex.get(r.netB);
      stampConductance(A, ia, ib, 1 / r.resistanceOhms);
    }

    // Stamp LEDs (Norton equivalent when conducting, tiny leakage when off/burned)
    for (const l of ledsInfo) {
      if (l.selfShorted || l.burned) continue;
      const ia = netToIndex.get(l.anodeNet);
      const ic = netToIndex.get(l.cathodeNet);

      if (conducting.get(l.comp.id)) {
        const gOn = 1 / LED_R_ON;
        const iEq = LED_VF / LED_R_ON;
        stampConductance(A, ia, ic, gOn);
        // Current source I_eq pointing from cathode -> anode (so Norton pushes current out of anode)
        if (ia !== undefined) z[ia] += iEq;
        if (ic !== undefined) z[ic] -= iEq;
      } else {
        stampConductance(A, ia, ic, G_LED_OFF);
      }
    }

    // Stamp ideal voltage sources (V[net] = V_src)
    for (let k = 0; k < numSources; k++) {
      const src = activeSources[k];
      const idx = netToIndex.get(src.net)!;
      const row = numNodes + k;
      A[idx][row] += 1;
      A[row][idx] += 1;
      z[row] = src.voltage;
    }

    solution = solveLinearSystem(A, z);
    if (!solution) {
      return buildZeroResult(ledsInfo, resistorsInfo, false);
    }

    // Update diode conduction state
    let changed = false;
    for (const l of ledsInfo) {
      if (l.selfShorted || l.burned) continue;
      const va = l.anodeNet === gndNet ? 0 : solution[netToIndex.get(l.anodeNet)!];
      const vc = l.cathodeNet === gndNet ? 0 : solution[netToIndex.get(l.cathodeNet)!];
      const vd = va - vc;
      const isOn = conducting.get(l.comp.id) ?? false;

      if (!isOn && vd >= LED_VF) {
        conducting.set(l.comp.id, true);
        changed = true;
      } else if (isOn && (vd - LED_VF) / LED_R_ON <= 1e-6) {
        conducting.set(l.comp.id, false);
        changed = true;
      }
    }

    if (!changed) break;
  }

  if (!solution) {
    return buildZeroResult(ledsInfo, resistorsInfo, false);
  }

  // 4. Low-resistance branch short-circuit check (< 1 Ω effective load on active source)
  for (let k = 0; k < numSources; k++) {
    const src = activeSources[k];
    if (Math.abs(src.voltage) < 0.1) continue;
    const iSrc = Math.abs(solution[numNodes + k]);
    if (iSrc > Math.abs(src.voltage) / SHORT_CIRCUIT_OHMS) {
      return buildZeroResult(
        ledsInfo,
        resistorsInfo,
        true,
        `Короткое замыкание на ${src.label} (ток ${(iSrc * 1000).toFixed(0)} мА, R < 1 Ω)!`,
      );
    }
  }

  // 5. Collect final node voltages and component states
  const nodeVoltages: Record<string, number> = { [gndNet]: 0 };
  for (const [net, idx] of netToIndex.entries()) {
    nodeVoltages[net] = solution[idx];
  }

  const leds: Record<string, LedSimState> = {};
  for (const l of ledsInfo) {
    const va = l.anodeNet === gndNet ? 0 : solution[netToIndex.get(l.anodeNet)!];
    const vc = l.cathodeNet === gndNet ? 0 : solution[netToIndex.get(l.cathodeNet)!];
    const vd = va - vc;

    if (l.burned) {
      leds[l.comp.id] = {
        id: l.comp.id,
        status: 'BURNED',
        currentMa: 0,
        voltageDrop: vd,
        reversedPolarity: false,
        selfShorted: l.selfShorted,
      };
      continue;
    }

    const isOn = !l.selfShorted && (conducting.get(l.comp.id) ?? false);
    const currentMa = isOn ? Math.max(0, ((vd - LED_VF) / LED_R_ON) * 1000) : 0;
    const reversedPolarity = !l.selfShorted && !isOn && vd < -0.5;

    let status: LedStatus = 'OFF';
    if (currentMa >= OVERHEAT_THRESHOLD_MA) {
      // >40 mA stays OVERHEAT here; SimulationEngine promotes it to BURNED after 0.6s
      status = 'OVERHEAT';
    } else if (currentMa >= 1.0) {
      status = 'NORMAL';
    }

    leds[l.comp.id] = {
      id: l.comp.id,
      status,
      currentMa,
      voltageDrop: vd,
      reversedPolarity,
      selfShorted: l.selfShorted,
    };
  }

  const resistors: Record<string, ResistorSimState> = {};
  for (const r of resistorsInfo) {
    if (r.selfShorted) {
      resistors[r.comp.id] = {
        id: r.comp.id,
        resistanceOhms: r.resistanceOhms,
        currentMa: 0,
        voltageDrop: 0,
        powerMw: 0,
        selfShorted: true,
      };
      continue;
    }
    const va = r.netA === gndNet ? 0 : solution[netToIndex.get(r.netA)!];
    const vb = r.netB === gndNet ? 0 : solution[netToIndex.get(r.netB)!];
    const vd = Math.abs(va - vb);
    const currentMa = (vd / r.resistanceOhms) * 1000;
    resistors[r.comp.id] = {
      id: r.comp.id,
      resistanceOhms: r.resistanceOhms,
      currentMa,
      voltageDrop: vd,
      powerMw: vd * currentMa,
      selfShorted: false,
    };
  }

  return {
    shortCircuit: false,
    nodeVoltages,
    leds,
    resistors,
  };
}
