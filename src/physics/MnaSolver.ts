import { CircuitGraph } from './CircuitGraph';
import type {
  ButtonSimState,
  BuzzerSimState,
  LdrSimState,
  LedSimState,
  LedStatus,
  MnaSolveInput,
  MnaSolveResult,
  PhysicsComponent,
  PhysicsLedColor,
  PotentiometerSimState,
  ResistorSimState,
  RgbLedSimState,
} from './types';

export const LED_VF_BY_COLOR: Record<PhysicsLedColor, number> = {
  red: 2.0,
  yellow: 2.1,
  green: 2.2,
};
export const RGB_VF: Record<'r' | 'g' | 'b', number> = {
  r: 2.0,
  g: 2.2,
  b: 3.0,
};
export const LED_VF = LED_VF_BY_COLOR.red;
export const LED_R_ON = 10; // Ω
export const DEFAULT_RESISTOR_OHMS = 220; // Ω
export const BUTTON_R_OPEN = 10_000_000; // Ω
export const BUTTON_R_CLOSED = 0.05; // Ω
export const BUZZER_R_ON = 100; // Ω
export const BUZZER_ACTIVE_THRESHOLD_MA = 5.0; // mA
export const POT_TOTAL_OHMS = 10_000; // Ω
export const POT_MIN_LEG_OHMS = 1.0; // Ω (avoid division by zero)
export const LDR_DARK_OHMS = 100_000; // Ω (night)
export const LDR_BRIGHT_OHMS = 500; // Ω (bright day)
export const SHORT_CIRCUIT_OHMS = 1.0; // Ω
export const OVERHEAT_THRESHOLD_MA = 25.0;
export const BURN_THRESHOLD_MA = 40.0;

const G_MIN = 1e-9;
const G_OFF = 1e-9;
const MAX_NONLINEAR_ITERS = 10;

export function ldrResistanceFromLight(lightLevel: number): number {
  const t = Math.min(Math.max(Number.isFinite(lightLevel) ? lightLevel : 0.5, 0), 1);
  return LDR_DARK_OHMS * Math.pow(LDR_BRIGHT_OHMS / LDR_DARK_OHMS, t);
}

interface VoltageSource {
  label: string;
  pinId: string;
  net: string;
  voltage: number;
}

interface DiodeEndpoint {
  key: string;
  anodeNet: string;
  cathodeNet: string;
  vf: number;
  rOn: number;
  selfShorted: boolean;
  burned: boolean;
}

interface ResistorEndpoint {
  comp: PhysicsComponent;
  netA: string;
  netB: string;
  resistanceOhms: number;
  selfShorted: boolean;
}

interface ButtonEndpoint {
  comp: PhysicsComponent;
  net1: string;
  net2: string;
  pressed: boolean;
  resistanceOhms: number;
  selfShorted: boolean;
}

interface BuzzerEndpoint {
  comp: PhysicsComponent;
  posNet: string;
  negNet: string;
  selfShorted: boolean;
}

interface PotEndpoint {
  comp: PhysicsComponent;
  leftNet: string;
  wiperNet: string;
  rightNet: string;
  position: number;
  r1Ohms: number;
  r2Ohms: number;
}

interface LdrEndpoint {
  comp: PhysicsComponent;
  net1: string;
  net2: string;
  lightLevel: number;
  resistanceOhms: number;
  selfShorted: boolean;
}

interface RgbEndpoint {
  comp: PhysicsComponent;
  channels: {
    r: DiodeEndpoint;
    g: DiodeEndpoint;
    b: DiodeEndpoint;
  };
}

function getLedPins(comp: PhysicsComponent): [string, string] {
  const keys = Object.keys(comp.pins);
  return [
    comp.pins.leg_anode ?? comp.pins.anode ?? comp.pins[keys[0]] ?? '',
    comp.pins.leg_cathode ?? comp.pins.cathode ?? comp.pins[keys[1]] ?? '',
  ];
}

function getResistorPins(comp: PhysicsComponent): [string, string] {
  const keys = Object.keys(comp.pins);
  return [
    comp.pins.leg_1 ?? comp.pins[keys[0]] ?? '',
    comp.pins.leg_2 ?? comp.pins[keys[1]] ?? '',
  ];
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
    if (pivotAbs < 1e-12) return null;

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

function makeZeroLed(id: string, burned: boolean, selfShorted: boolean): LedSimState {
  return {
    id,
    status: burned ? 'BURNED' : 'OFF',
    currentMa: 0,
    voltageDrop: 0,
    reversedPolarity: false,
    selfShorted,
  };
}

function buildZeroResult(
  ledsInfo: readonly DiodeEndpoint[],
  resistorsInfo: readonly ResistorEndpoint[],
  buttonsInfo: readonly ButtonEndpoint[],
  buzzersInfo: readonly BuzzerEndpoint[],
  potsInfo: readonly PotEndpoint[],
  ldrsInfo: readonly LdrEndpoint[],
  rgbsInfo: readonly RgbEndpoint[],
  shortCircuit: boolean,
  shortCircuitMessage?: string,
): MnaSolveResult {
  const leds: Record<string, LedSimState> = {};
  for (const l of ledsInfo) leds[l.key] = makeZeroLed(l.key, l.burned, l.selfShorted);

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

  const buttons: Record<string, ButtonSimState> = {};
  for (const b of buttonsInfo) {
    buttons[b.comp.id] = {
      id: b.comp.id,
      pressed: b.pressed,
      currentMa: 0,
      selfShorted: b.selfShorted,
    };
  }

  const buzzers: Record<string, BuzzerSimState> = {};
  for (const bz of buzzersInfo) {
    buzzers[bz.comp.id] = {
      id: bz.comp.id,
      active: false,
      currentMa: 0,
      voltageDrop: 0,
      reversedPolarity: false,
      selfShorted: bz.selfShorted,
    };
  }

  const potentiometers: Record<string, PotentiometerSimState> = {};
  for (const p of potsInfo) {
    potentiometers[p.comp.id] = {
      id: p.comp.id,
      position: p.position,
      r1Ohms: p.r1Ohms,
      r2Ohms: p.r2Ohms,
      wiperVoltage: 0,
    };
  }

  const ldrs: Record<string, LdrSimState> = {};
  for (const l of ldrsInfo) {
    ldrs[l.comp.id] = {
      id: l.comp.id,
      lightLevel: l.lightLevel,
      resistanceOhms: l.resistanceOhms,
      currentMa: 0,
      voltageDrop: 0,
      selfShorted: l.selfShorted,
    };
  }

  const rgbLeds: Record<string, RgbLedSimState> = {};
  for (const rgb of rgbsInfo) {
    rgbLeds[rgb.comp.id] = {
      id: rgb.comp.id,
      channels: {
        r: makeZeroLed(rgb.channels.r.key, rgb.channels.r.burned, rgb.channels.r.selfShorted),
        g: makeZeroLed(rgb.channels.g.key, rgb.channels.g.burned, rgb.channels.g.selfShorted),
        b: makeZeroLed(rgb.channels.b.key, rgb.channels.b.burned, rgb.channels.b.selfShorted),
      },
    };
  }

  return {
    shortCircuit,
    shortCircuitMessage,
    nodeVoltages: {},
    pinVoltages: {},
    leds,
    resistors,
    buttons,
    buzzers,
    potentiometers,
    ldrs,
    rgbLeds,
  };
}

/**
 * Compact DC Modified Nodal Analysis (MNA) solver.
 * Pure headless TypeScript — zero Three.js imports.
 */
export function solveCircuit(input: MnaSolveInput): MnaSolveResult {
  const graph = CircuitGraph.build(input.wires, input.components);
  const gndNet = graph.find('pin_GND_1');

  const ledsInfo: DiodeEndpoint[] = [];
  const resistorsInfo: ResistorEndpoint[] = [];
  const buttonsInfo: ButtonEndpoint[] = [];
  const buzzersInfo: BuzzerEndpoint[] = [];
  const potsInfo: PotEndpoint[] = [];
  const ldrsInfo: LdrEndpoint[] = [];
  const rgbsInfo: RgbEndpoint[] = [];
  const allDiodes: DiodeEndpoint[] = [];

  for (const comp of input.components) {
    if (comp.kind === 'led') {
      const [anodePin, cathodePin] = getLedPins(comp);
      const anodeNet = graph.find(anodePin);
      const cathodeNet = graph.find(cathodePin);
      const ep: DiodeEndpoint = {
        key: comp.id,
        anodeNet,
        cathodeNet,
        vf: LED_VF_BY_COLOR[comp.ledColor ?? 'red'] ?? LED_VF,
        rOn: LED_R_ON,
        selfShorted: anodeNet === cathodeNet,
        burned: input.burnedIds.has(comp.id),
      };
      ledsInfo.push(ep);
      allDiodes.push(ep);
    } else if (comp.kind === 'rgb_led') {
      const cathNet = graph.find(comp.pins.leg_cathode ?? '');
      const makeCh = (ch: 'r' | 'g' | 'b', pinKey: string): DiodeEndpoint => {
        const anodeNet = graph.find(comp.pins[pinKey] ?? '');
        const key = `${comp.id}:${ch}`;
        const ep: DiodeEndpoint = {
          key,
          anodeNet,
          cathodeNet: cathNet,
          vf: RGB_VF[ch],
          rOn: LED_R_ON,
          selfShorted: anodeNet === cathNet,
          burned: input.burnedIds.has(key),
        };
        allDiodes.push(ep);
        return ep;
      };
      rgbsInfo.push({
        comp,
        channels: {
          r: makeCh('r', 'leg_r'),
          g: makeCh('g', 'leg_g'),
          b: makeCh('b', 'leg_b'),
        },
      });
    } else if (comp.kind === 'resistor') {
      const [pinA, pinB] = getResistorPins(comp);
      const netA = graph.find(pinA);
      const netB = graph.find(pinB);
      resistorsInfo.push({
        comp,
        netA,
        netB,
        resistanceOhms: Math.max(comp.resistanceOhms ?? DEFAULT_RESISTOR_OHMS, 1e-6),
        selfShorted: netA === netB,
      });
    } else if (comp.kind === 'button') {
      const net1 = graph.find(comp.pins.leg_1a ?? comp.pins.leg_1b ?? '');
      const net2 = graph.find(comp.pins.leg_2a ?? comp.pins.leg_2b ?? '');
      const pressed = Boolean(comp.pressed);
      buttonsInfo.push({
        comp,
        net1,
        net2,
        pressed,
        resistanceOhms: pressed ? BUTTON_R_CLOSED : BUTTON_R_OPEN,
        selfShorted: net1 === net2,
      });
    } else if (comp.kind === 'buzzer') {
      const posNet = graph.find(comp.pins.leg_pos ?? '');
      const negNet = graph.find(comp.pins.leg_neg ?? '');
      buzzersInfo.push({
        comp,
        posNet,
        negNet,
        selfShorted: posNet === negNet,
      });
    } else if (comp.kind === 'potentiometer') {
      const pos = Math.min(Math.max(comp.potPosition ?? 0.5, 0), 1);
      potsInfo.push({
        comp,
        leftNet: graph.find(comp.pins.leg_left ?? ''),
        wiperNet: graph.find(comp.pins.leg_wiper ?? ''),
        rightNet: graph.find(comp.pins.leg_right ?? ''),
        position: pos,
        r1Ohms: Math.max(POT_MIN_LEG_OHMS, POT_TOTAL_OHMS * pos),
        r2Ohms: Math.max(POT_MIN_LEG_OHMS, POT_TOTAL_OHMS * (1 - pos)),
      });
    } else if (comp.kind === 'ldr') {
      const net1 = graph.find(comp.pins.leg_1 ?? '');
      const net2 = graph.find(comp.pins.leg_2 ?? '');
      const lightLevel = Math.min(Math.max(comp.lightLevel ?? 0.5, 0), 1);
      ldrsInfo.push({
        comp,
        net1,
        net2,
        lightLevel,
        resistanceOhms: ldrResistanceFromLight(lightLevel),
        selfShorted: net1 === net2,
      });
    }
  }

  const zero = (sc: boolean, msg?: string) =>
    buildZeroResult(
      ledsInfo,
      resistorsInfo,
      buttonsInfo,
      buzzersInfo,
      potsInfo,
      ldrsInfo,
      rgbsInfo,
      sc,
      msg,
    );

  if (!input.powered) return zero(false);

  const rawSources: VoltageSource[] = [
    { label: '5V', pinId: 'pin_5V', net: graph.find('pin_5V'), voltage: 5.0 },
    { label: '3V3', pinId: 'pin_3V3', net: graph.find('pin_3V3'), voltage: 3.3 },
  ];
  const pullupNets: string[] = [];
  if (input.pinModes) {
    for (let i = 0; i <= 13; i++) {
      const pinId = `pin_D${i}`;
      const mode = input.pinModes[pinId];
      if (mode === 'OUTPUT') {
        const pwmV = input.analogVoltages?.[pinId];
        if (pwmV !== undefined) {
          const clampedV = Math.min(Math.max(pwmV, 0), 5.0);
          rawSources.push({
            label: `D${i} (PWM ${clampedV.toFixed(1)}V)`,
            pinId,
            net: graph.find(pinId),
            voltage: clampedV,
          });
        } else {
          const high = input.digitalStates?.[pinId] ?? (i === 13 ? input.d13High : false);
          rawSources.push({
            label: `D${i} (${high ? 'HIGH' : 'LOW'})`,
            pinId,
            net: graph.find(pinId),
            voltage: high ? 5.0 : 0.0,
          });
        }
      } else if (mode === 'INPUT_PULLUP') {
        pullupNets.push(graph.find(pinId));
      }
    }
  } else {
    rawSources.push({
      label: input.d13High ? 'D13 (HIGH)' : 'D13 (LOW)',
      pinId: 'pin_D13',
      net: graph.find('pin_D13'),
      voltage: input.d13High ? 5.0 : 0.0,
    });
    const extraStates = input.digitalStates ?? input.digitalPinStates;
    if (extraStates) {
      for (const [pinId, high] of Object.entries(extraStates)) {
        if (pinId === 'pin_D13') continue;
        rawSources.push({
          label: `${pinId.replace(/^pin_/, '')} (${high ? 'HIGH' : 'LOW'})`,
          pinId,
          net: graph.find(pinId),
          voltage: high ? 5.0 : 0.0,
        });
      }
    }
  }

  const netVoltageMap = new Map<string, VoltageSource>();
  const activeSources: VoltageSource[] = [];
  for (const src of rawSources) {
    if (src.net === gndNet) {
      if (Math.abs(src.voltage) > 0.01) {
        return zero(true, `Короткое замыкание: ${src.label} соединён с GND!`);
      }
      continue;
    }
    const existing = netVoltageMap.get(src.net);
    if (existing) {
      if (Math.abs(existing.voltage - src.voltage) > 0.01) {
        return zero(true, `Короткое замыкание: ${existing.label} соединён с ${src.label}!`);
      }
      continue;
    }
    netVoltageMap.set(src.net, src);
    activeSources.push(src);
  }

  const netToIndex = new Map<string, number>();
  const reg = (net: string) => {
    if (net !== gndNet && !netToIndex.has(net)) netToIndex.set(net, netToIndex.size);
  };
  for (const src of activeSources) reg(src.net);
  for (const net of pullupNets) reg(net);
  for (const r of resistorsInfo) { reg(r.netA); reg(r.netB); }
  for (const b of buttonsInfo) { reg(b.net1); reg(b.net2); }
  for (const bz of buzzersInfo) { reg(bz.posNet); reg(bz.negNet); }
  for (const p of potsInfo) { reg(p.leftNet); reg(p.wiperNet); reg(p.rightNet); }
  for (const l of ldrsInfo) { reg(l.net1); reg(l.net2); }
  for (const d of allDiodes) { reg(d.anodeNet); reg(d.cathodeNet); }
  for (let i = 0; i <= 13; i++) reg(graph.find(`pin_D${i}`));
  for (let i = 0; i <= 5; i++) reg(graph.find(`pin_A${i}`));

  const numNodes = netToIndex.size;
  const numSources = activeSources.length;
  const dim = numNodes + numSources;
  if (dim === 0) return zero(false);

  const diodeOn = new Map<string, boolean>();
  for (const d of allDiodes) diodeOn.set(d.key, false);
  const buzzerOn = new Map<string, boolean>();
  for (const bz of buzzersInfo) buzzerOn.set(bz.comp.id, false);

  const stampG = (A: number[][], i: number | undefined, j: number | undefined, g: number) => {
    if (i !== undefined) A[i][i] += g;
    if (j !== undefined) A[j][j] += g;
    if (i !== undefined && j !== undefined) {
      A[i][j] -= g;
      A[j][i] -= g;
    }
  };

  let solution: number[] | null = null;
  const voltageOf = (sol: number[], net: string) =>
    net === gndNet ? 0 : sol[netToIndex.get(net)!];

  for (let iter = 0; iter < MAX_NONLINEAR_ITERS; iter++) {
    const A: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
    const z: number[] = new Array<number>(dim).fill(0);

    for (let i = 0; i < numNodes; i++) A[i][i] += G_MIN;

    // Internal ~50 kΩ pull-up resistors to +5.0 V for INPUT_PULLUP pins
    const gPullup = 1 / 50_000;
    for (const net of pullupNets) {
      const idx = netToIndex.get(net);
      if (idx !== undefined) {
        A[idx][idx] += gPullup;
        z[idx] += 5.0 * gPullup;
      }
    }

    for (const r of resistorsInfo) {
      if (!r.selfShorted) stampG(A, netToIndex.get(r.netA), netToIndex.get(r.netB), 1 / r.resistanceOhms);
    }
    for (const b of buttonsInfo) {
      if (!b.selfShorted) stampG(A, netToIndex.get(b.net1), netToIndex.get(b.net2), 1 / b.resistanceOhms);
    }
    for (const p of potsInfo) {
      if (p.leftNet !== p.wiperNet) stampG(A, netToIndex.get(p.leftNet), netToIndex.get(p.wiperNet), 1 / p.r1Ohms);
      if (p.wiperNet !== p.rightNet) stampG(A, netToIndex.get(p.wiperNet), netToIndex.get(p.rightNet), 1 / p.r2Ohms);
    }
    for (const l of ldrsInfo) {
      if (!l.selfShorted) stampG(A, netToIndex.get(l.net1), netToIndex.get(l.net2), 1 / l.resistanceOhms);
    }
    for (const bz of buzzersInfo) {
      if (bz.selfShorted) continue;
      stampG(
        A,
        netToIndex.get(bz.posNet),
        netToIndex.get(bz.negNet),
        buzzerOn.get(bz.comp.id) ? 1 / BUZZER_R_ON : G_OFF,
      );
    }
    for (const d of allDiodes) {
      if (d.selfShorted || d.burned) continue;
      const ia = netToIndex.get(d.anodeNet);
      const ic = netToIndex.get(d.cathodeNet);
      if (diodeOn.get(d.key)) {
        const gOn = 1 / d.rOn;
        const iEq = d.vf / d.rOn;
        stampG(A, ia, ic, gOn);
        if (ia !== undefined) z[ia] += iEq;
        if (ic !== undefined) z[ic] -= iEq;
      } else {
        stampG(A, ia, ic, G_OFF);
      }
    }

    for (let k = 0; k < numSources; k++) {
      const src = activeSources[k];
      const idx = netToIndex.get(src.net)!;
      const row = numNodes + k;
      A[idx][row] += 1;
      A[row][idx] += 1;
      z[row] = src.voltage;
    }

    solution = solveLinearSystem(A, z);
    if (!solution) return zero(false);

    let changed = false;
    for (const d of allDiodes) {
      if (d.selfShorted || d.burned) continue;
      const vd = voltageOf(solution, d.anodeNet) - voltageOf(solution, d.cathodeNet);
      const isOn = diodeOn.get(d.key) ?? false;
      if (!isOn && vd >= d.vf) {
        diodeOn.set(d.key, true);
        changed = true;
      } else if (isOn && (vd - d.vf) / d.rOn <= 1e-6) {
        diodeOn.set(d.key, false);
        changed = true;
      }
    }
    for (const bz of buzzersInfo) {
      if (bz.selfShorted) continue;
      const vd = voltageOf(solution, bz.posNet) - voltageOf(solution, bz.negNet);
      const isOn = buzzerOn.get(bz.comp.id) ?? false;
      if (!isOn && vd > 0.05) {
        buzzerOn.set(bz.comp.id, true);
        changed = true;
      } else if (isOn && vd < 0.0) {
        buzzerOn.set(bz.comp.id, false);
        changed = true;
      }
    }

    if (!changed) break;
  }

  if (!solution) return zero(false);

  for (let k = 0; k < numSources; k++) {
    const src = activeSources[k];
    if (Math.abs(src.voltage) < 0.1) continue;
    const iSrc = Math.abs(solution[numNodes + k]);
    if (iSrc > Math.abs(src.voltage) / SHORT_CIRCUIT_OHMS) {
      return zero(true, `Короткое замыкание на ${src.label} (ток ${(iSrc * 1000).toFixed(0)} мА, R < 1 Ω)!`);
    }
  }

  const nodeVoltages: Record<string, number> = { [gndNet]: 0 };
  for (const [net, idx] of netToIndex.entries()) nodeVoltages[net] = solution[idx];

  const pinVoltages: Record<string, number> = {};
  for (let i = 0; i <= 13; i++) {
    const pid = `pin_D${i}`;
    pinVoltages[pid] = voltageOf(solution, graph.find(pid));
  }
  for (let i = 0; i <= 5; i++) {
    const pid = `pin_A${i}`;
    pinVoltages[pid] = voltageOf(solution, graph.find(pid));
  }

  const evalDiode = (d: DiodeEndpoint): LedSimState => {
    const vd = voltageOf(solution!, d.anodeNet) - voltageOf(solution!, d.cathodeNet);
    if (d.burned) {
      return {
        id: d.key,
        status: 'BURNED',
        currentMa: 0,
        voltageDrop: vd,
        reversedPolarity: false,
        selfShorted: d.selfShorted,
      };
    }
    const isOn = !d.selfShorted && (diodeOn.get(d.key) ?? false);
    const currentMa = isOn ? Math.max(0, ((vd - d.vf) / d.rOn) * 1000) : 0;
    const reversedPolarity = !d.selfShorted && !isOn && vd < -0.5;
    let status: LedStatus = 'OFF';
    if (currentMa >= OVERHEAT_THRESHOLD_MA) status = 'OVERHEAT';
    else if (currentMa >= 1.0) status = 'NORMAL';
    return {
      id: d.key,
      status,
      currentMa,
      voltageDrop: vd,
      reversedPolarity,
      selfShorted: d.selfShorted,
    };
  };

  const leds: Record<string, LedSimState> = {};
  for (const l of ledsInfo) leds[l.key] = evalDiode(l);

  const rgbLeds: Record<string, RgbLedSimState> = {};
  for (const rgb of rgbsInfo) {
    rgbLeds[rgb.comp.id] = {
      id: rgb.comp.id,
      channels: {
        r: evalDiode(rgb.channels.r),
        g: evalDiode(rgb.channels.g),
        b: evalDiode(rgb.channels.b),
      },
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
    const vd = Math.abs(voltageOf(solution, r.netA) - voltageOf(solution, r.netB));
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

  const buttons: Record<string, ButtonSimState> = {};
  for (const b of buttonsInfo) {
    if (b.selfShorted) {
      buttons[b.comp.id] = { id: b.comp.id, pressed: b.pressed, currentMa: 0, selfShorted: true };
      continue;
    }
    const vd = Math.abs(voltageOf(solution, b.net1) - voltageOf(solution, b.net2));
    buttons[b.comp.id] = {
      id: b.comp.id,
      pressed: b.pressed,
      currentMa: (vd / b.resistanceOhms) * 1000,
      selfShorted: false,
    };
  }

  // Build passive adjacency graph for resolving tone(pin, freq) through series resistors/buttons
  const toneByNet = new Map<string, number>();
  if (input.toneFrequencies) {
    for (const [pinId, freq] of Object.entries(input.toneFrequencies)) {
      if (freq > 0) toneByNet.set(graph.find(pinId), freq);
    }
  }
  const passiveAdj = new Map<string, string[]>();
  const addEdge = (a: string, b: string) => {
    if (a === b) return;
    let la = passiveAdj.get(a);
    if (!la) { la = []; passiveAdj.set(a, la); }
    la.push(b);
    let lb = passiveAdj.get(b);
    if (!lb) { lb = []; passiveAdj.set(b, lb); }
    lb.push(a);
  };
  if (toneByNet.size > 0 && buzzersInfo.length > 0) {
    for (const r of resistorsInfo) if (!r.selfShorted) addEdge(r.netA, r.netB);
    for (const b of buttonsInfo) if (!b.selfShorted && b.pressed) addEdge(b.net1, b.net2);
    for (const p of potsInfo) {
      addEdge(p.leftNet, p.wiperNet);
      addEdge(p.wiperNet, p.rightNet);
    }
    for (const l of ldrsInfo) if (!l.selfShorted) addEdge(l.net1, l.net2);
  }
  const rail5vNet = graph.find('pin_5V');
  const rail3v3Net = graph.find('pin_3V3');
  const findToneFrequency = (startNet: string, negNet: string): number | undefined => {
    if (toneByNet.size === 0) return undefined;
    const direct = toneByNet.get(startNet) ?? toneByNet.get(negNet);
    if (direct !== undefined) return direct;
    const visited = new Set<string>([startNet, gndNet, rail5vNet, rail3v3Net]);
    const queue: string[] = [startNet];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of passiveAdj.get(curr) ?? []) {
        if (visited.has(next)) continue;
        const f = toneByNet.get(next);
        if (f !== undefined) return f;
        visited.add(next);
        queue.push(next);
      }
    }
    return undefined;
  };

  const buzzers: Record<string, BuzzerSimState> = {};
  for (const bz of buzzersInfo) {
    const vd = voltageOf(solution, bz.posNet) - voltageOf(solution, bz.negNet);
    const isOn = !bz.selfShorted && (buzzerOn.get(bz.comp.id) ?? false);
    const currentMa = isOn ? Math.max(0, (vd / BUZZER_R_ON) * 1000) : 0;
    const active = isOn && currentMa > BUZZER_ACTIVE_THRESHOLD_MA;
    buzzers[bz.comp.id] = {
      id: bz.comp.id,
      active,
      currentMa,
      voltageDrop: vd,
      reversedPolarity: !bz.selfShorted && !isOn && vd < -0.5,
      selfShorted: bz.selfShorted,
      frequencyHz: active ? (findToneFrequency(bz.posNet, bz.negNet) ?? 880) : undefined,
    };
  }

  const potentiometers: Record<string, PotentiometerSimState> = {};
  for (const p of potsInfo) {
    potentiometers[p.comp.id] = {
      id: p.comp.id,
      position: p.position,
      r1Ohms: p.r1Ohms,
      r2Ohms: p.r2Ohms,
      wiperVoltage: voltageOf(solution, p.wiperNet),
    };
  }

  const ldrs: Record<string, LdrSimState> = {};
  for (const l of ldrsInfo) {
    const vd = l.selfShorted
      ? 0
      : Math.abs(voltageOf(solution, l.net1) - voltageOf(solution, l.net2));
    ldrs[l.comp.id] = {
      id: l.comp.id,
      lightLevel: l.lightLevel,
      resistanceOhms: l.resistanceOhms,
      currentMa: l.selfShorted ? 0 : (vd / l.resistanceOhms) * 1000,
      voltageDrop: vd,
      selfShorted: l.selfShorted,
    };
  }

  return {
    shortCircuit: false,
    nodeVoltages,
    pinVoltages,
    leds,
    resistors,
    buttons,
    buzzers,
    potentiometers,
    ldrs,
    rgbLeds,
  };
}
