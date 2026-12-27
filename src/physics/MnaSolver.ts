import { CircuitGraph } from './CircuitGraph';
import type {
  Battery9vSimState,
  ButtonSimState,
  BuzzerSimState,
  DcMotorSimState,
  Hcsr04SimState,
  IrObstacleSimState,
  IrReceiverSimState,
  Lcd1602SimState,
  LdrSimState,
  LedSimState,
  LedStatus,
  MnaSolveInput,
  MnaSolveResult,
  NeoPixelSimState,
  PhysicsComponent,
  PhysicsLedColor,
  PotentiometerSimState,
  ResistorSimState,
  RgbLedSimState,
  ServoSimState,
  SlideSwitchSimState,
  TransistorNpnSimState,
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
export const BATTERY_9V_VOLTAGE = 9.0; // V
export const SWITCH_R_CLOSED = 0.05; // Ω
export const SWITCH_R_OPEN = 10_000_000; // Ω
export const DC_MOTOR_OHMS = 50; // Ω
export const DC_MOTOR_SPIN_THRESHOLD_MA = 20.0; // mA
export const NPN_VBE_THRESHOLD = 0.65; // V
export const NPN_R_BE_ON = 200; // Ω
export const NPN_R_CE_ON = 0.5; // Ω
export const NPN_R_CE_OFF = 10_000_000; // Ω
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

/**
 * Looks up a pin voltage from the compact `pinVoltages` map returned by MnaSolver.
 * Falls back to the canonical breadboard half-column (`hole_A<col>` / `hole_F<col>`)
 * or power-rail (`rail_<code>_1`) representative key.
 */
export function lookupPinVoltage(pinVoltages: Record<string, number>, pinId: string): number {
  if (pinId in pinVoltages) return pinVoltages[pinId];
  const holeMatch = /^hole_([A-J])(\d+)$/.exec(pinId);
  if (holeMatch) {
    const row = holeMatch[1];
    const col = holeMatch[2];
    const rep = row <= 'E' ? `hole_A${col}` : `hole_F${col}`;
    if (rep in pinVoltages) return pinVoltages[rep];
  }
  const railMatch = /^rail_(TP|TN|BP|BN)_(\d+)$/.exec(pinId);
  if (railMatch) {
    const rep = `rail_${railMatch[1]}_1`;
    if (rep in pinVoltages) return pinVoltages[rep];
  }
  return 0;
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
    wireCurrentsMa: {},
    leds,
    resistors,
    buttons,
    buzzers,
    potentiometers,
    ldrs,
    rgbLeds,
    servos: {},
    hcsr04s: {},
    irReceivers: {},
    irObstacles: {},
    lcds: {},
    batteries: {},
    slideSwitches: {},
    dcMotors: {},
    transistors: {},
    neoPixels: {},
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
  const servosInfo: Array<{ comp: PhysicsComponent; vccNet: string; gndNet: string; sigNet: string }> = [];
  const hcsr04sInfo: Array<{ comp: PhysicsComponent; vccNet: string; gndNet: string; trigNet: string; echoNet: string; distanceCm: number }> = [];
  const irRxInfo: Array<{ comp: PhysicsComponent; vccNet: string; gndNet: string; outNet: string }> = [];
  const irObsInfo: Array<{ comp: PhysicsComponent; vccNet: string; gndNet: string; outNet: string; obstacleDetected: boolean }> = [];
  const lcdsInfo: Array<{ comp: PhysicsComponent; vccNet: string; gndNet: string; sdaNet: string; sclNet: string }> = [];
  const batteriesInfo: Array<{ comp: PhysicsComponent; posNet: string; negNet: string; selfShorted: boolean }> = [];
  const switchesInfo: Array<{ comp: PhysicsComponent; leg1Net: string; commonNet: string; leg2Net: string; position: 0 | 1 }> = [];
  const motorsInfo: Array<{ comp: PhysicsComponent; net1: string; net2: string; selfShorted: boolean }> = [];
  const npnsInfo: Array<{ comp: PhysicsComponent; eNet: string; bNet: string; cNet: string }> = [];
  const neoPixelsInfo: Array<{ comp: PhysicsComponent; vccNet: string; dinNet: string; gndNet: string }> = [];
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
    } else if (comp.kind === 'servo') {
      servosInfo.push({
        comp,
        vccNet: graph.find(comp.pins.leg_vcc ?? ''),
        gndNet: graph.find(comp.pins.leg_gnd ?? ''),
        sigNet: graph.find(comp.pins.leg_sig ?? ''),
      });
    } else if (comp.kind === 'hcsr04') {
      hcsr04sInfo.push({
        comp,
        vccNet: graph.find(comp.pins.leg_vcc ?? ''),
        gndNet: graph.find(comp.pins.leg_gnd ?? ''),
        trigNet: graph.find(comp.pins.leg_trig ?? ''),
        echoNet: graph.find(comp.pins.leg_echo ?? ''),
        distanceCm: Math.min(Math.max(comp.distanceCm ?? 100, 2), 400),
      });
    } else if (comp.kind === 'ir_receiver') {
      irRxInfo.push({
        comp,
        vccNet: graph.find(comp.pins.leg_vcc ?? ''),
        gndNet: graph.find(comp.pins.leg_gnd ?? ''),
        outNet: graph.find(comp.pins.leg_out ?? ''),
      });
    } else if (comp.kind === 'ir_obstacle') {
      irObsInfo.push({
        comp,
        vccNet: graph.find(comp.pins.leg_vcc ?? ''),
        gndNet: graph.find(comp.pins.leg_gnd ?? ''),
        outNet: graph.find(comp.pins.leg_out ?? ''),
        obstacleDetected: Boolean(comp.obstacleDetected),
      });
    } else if (comp.kind === 'lcd1602') {
      lcdsInfo.push({
        comp,
        vccNet: graph.find(comp.pins.leg_vcc ?? ''),
        gndNet: graph.find(comp.pins.leg_gnd ?? ''),
        sdaNet: graph.find(comp.pins.leg_sda ?? ''),
        sclNet: graph.find(comp.pins.leg_scl ?? ''),
      });
    } else if (comp.kind === 'battery_9v') {
      const posNet = graph.find(comp.pins.leg_pos ?? '');
      const negNet = graph.find(comp.pins.leg_neg ?? '');
      batteriesInfo.push({ comp, posNet, negNet, selfShorted: posNet === negNet });
    } else if (comp.kind === 'slide_switch') {
      switchesInfo.push({
        comp,
        leg1Net: graph.find(comp.pins.leg_1 ?? ''),
        commonNet: graph.find(comp.pins.leg_common ?? ''),
        leg2Net: graph.find(comp.pins.leg_2 ?? ''),
        position: comp.switchPosition === 1 ? 1 : 0,
      });
    } else if (comp.kind === 'dc_motor') {
      const net1 = graph.find(comp.pins.leg_1 ?? '');
      const net2 = graph.find(comp.pins.leg_2 ?? '');
      motorsInfo.push({ comp, net1, net2, selfShorted: net1 === net2 });
    } else if (comp.kind === 'transistor_npn') {
      npnsInfo.push({
        comp,
        eNet: graph.find(comp.pins.leg_e ?? ''),
        bNet: graph.find(comp.pins.leg_b ?? ''),
        cNet: graph.find(comp.pins.leg_c ?? ''),
      });
    } else if (comp.kind === 'neopixel_8') {
      neoPixelsInfo.push({
        comp,
        vccNet: graph.find(comp.pins.leg_vcc ?? ''),
        dinNet: graph.find(comp.pins.leg_din ?? ''),
        gndNet: graph.find(comp.pins.leg_gnd ?? ''),
      });
    }
  }

  const emptyWave3 = () => {
    const servos: Record<string, ServoSimState> = {};
    for (const s of servosInfo) servos[s.comp.id] = { id: s.comp.id, powered: false, angle: 0 };
    const hcsr04s: Record<string, Hcsr04SimState> = {};
    for (const h of hcsr04sInfo) hcsr04s[h.comp.id] = { id: h.comp.id, powered: false, distanceCm: h.distanceCm };
    const irReceivers: Record<string, IrReceiverSimState> = {};
    for (const r of irRxInfo) irReceivers[r.comp.id] = { id: r.comp.id, powered: false };
    const irObstacles: Record<string, IrObstacleSimState> = {};
    for (const o of irObsInfo) irObstacles[o.comp.id] = { id: o.comp.id, powered: false, obstacleDetected: o.obstacleDetected, outputHigh: false, outVoltage: 0 };
    const lcds: Record<string, Lcd1602SimState> = {};
    for (const l of lcdsInfo) lcds[l.comp.id] = { id: l.comp.id, powered: false, i2cConnected: false, backlight: false, lines: ['                ', '                '] };
    const batteries: Record<string, Battery9vSimState> = {};
    for (const b of batteriesInfo) batteries[b.comp.id] = { id: b.comp.id, voltage: BATTERY_9V_VOLTAGE, currentMa: 0, selfShorted: b.selfShorted };
    const slideSwitches: Record<string, SlideSwitchSimState> = {};
    for (const s of switchesInfo) slideSwitches[s.comp.id] = { id: s.comp.id, position: s.position, currentMa: 0 };
    const dcMotors: Record<string, DcMotorSimState> = {};
    for (const m of motorsInfo) dcMotors[m.comp.id] = { id: m.comp.id, currentMa: 0, voltageDrop: 0, spinning: false, speedNorm: 0, selfShorted: m.selfShorted };
    const transistors: Record<string, TransistorNpnSimState> = {};
    for (const t of npnsInfo) transistors[t.comp.id] = { id: t.comp.id, conducting: false, vbe: 0, vce: 0, baseCurrentMa: 0, collectorCurrentMa: 0 };
    const neoPixels: Record<string, NeoPixelSimState> = {};
    for (const n of neoPixelsInfo) {
      neoPixels[n.comp.id] = {
        id: n.comp.id,
        powered: false,
        pixels: Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]),
      };
    }
    return { servos, hcsr04s, irReceivers, irObstacles, lcds, batteries, slideSwitches, dcMotors, transistors, neoPixels };
  };

  const zero = (sc: boolean, msg?: string): MnaSolveResult => ({
    ...buildZeroResult(
      ledsInfo,
      resistorsInfo,
      buttonsInfo,
      buzzersInfo,
      potsInfo,
      ldrsInfo,
      rgbsInfo,
      sc,
      msg,
    ),
    ...emptyWave3(),
  });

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

  // Check 9V battery shorts and conflicts with grounded Arduino rails
  const activeBatteries: Array<{ comp: PhysicsComponent; posNet: string; negNet: string; selfShorted: boolean }> = [];
  const seenBatteryPairs = new Set<string>();
  for (const b of batteriesInfo) {
    if (b.selfShorted) {
      return zero(true, 'Короткое замыкание: + и − батарейки 9V соединены напрямую!');
    }
    if (b.negNet === gndNet) {
      const existing = netVoltageMap.get(b.posNet);
      if (existing && Math.abs(existing.voltage - BATTERY_9V_VOLTAGE) > 0.01) {
        return zero(true, `Короткое замыкание: батарейка 9V конфликтует с ${existing.label}!`);
      }
      if (existing) continue;
    } else if (b.posNet === gndNet) {
      const existing = netVoltageMap.get(b.negNet);
      if (existing && Math.abs(existing.voltage + BATTERY_9V_VOLTAGE) > 0.01) {
        return zero(true, `Короткое замыкание: батарейка 9V конфликтует с ${existing.label}!`);
      }
      if (existing) continue;
    }
    const revKey = `${b.negNet}|${b.posNet}`;
    if (seenBatteryPairs.has(revKey)) {
      return zero(true, 'Короткое замыкание: две батарейки 9V включены навстречу!');
    }
    const fwdKey = `${b.posNet}|${b.negNet}`;
    if (seenBatteryPairs.has(fwdKey)) continue;
    seenBatteryPairs.add(fwdKey);
    activeBatteries.push(b);
  }

  const netToIndex = new Map<string, number>();
  const reg = (net: string) => {
    if (net !== gndNet && !netToIndex.has(net)) netToIndex.set(net, netToIndex.size);
  };
  for (const src of activeSources) reg(src.net);
  for (const b of activeBatteries) { reg(b.posNet); reg(b.negNet); }
  for (const net of pullupNets) reg(net);
  for (const r of resistorsInfo) { reg(r.netA); reg(r.netB); }
  for (const b of buttonsInfo) { reg(b.net1); reg(b.net2); }
  for (const bz of buzzersInfo) { reg(bz.posNet); reg(bz.negNet); }
  for (const p of potsInfo) { reg(p.leftNet); reg(p.wiperNet); reg(p.rightNet); }
  for (const l of ldrsInfo) { reg(l.net1); reg(l.net2); }
  for (const d of allDiodes) { reg(d.anodeNet); reg(d.cathodeNet); }
  for (const s of servosInfo) { reg(s.vccNet); reg(s.gndNet); reg(s.sigNet); }
  for (const h of hcsr04sInfo) { reg(h.vccNet); reg(h.gndNet); reg(h.trigNet); reg(h.echoNet); }
  for (const r of irRxInfo) { reg(r.vccNet); reg(r.gndNet); reg(r.outNet); }
  for (const o of irObsInfo) { reg(o.vccNet); reg(o.gndNet); reg(o.outNet); }
  for (const l of lcdsInfo) { reg(l.vccNet); reg(l.gndNet); reg(l.sdaNet); reg(l.sclNet); }
  for (const sw of switchesInfo) { reg(sw.leg1Net); reg(sw.commonNet); reg(sw.leg2Net); }
  for (const m of motorsInfo) { reg(m.net1); reg(m.net2); }
  for (const t of npnsInfo) { reg(t.eNet); reg(t.bNet); reg(t.cNet); }
  for (const n of neoPixelsInfo) { reg(n.vccNet); reg(n.dinNet); reg(n.gndNet); }
  for (let i = 0; i <= 13; i++) reg(graph.find(`pin_D${i}`));
  for (let i = 0; i <= 5; i++) reg(graph.find(`pin_A${i}`));

  const numNodes = netToIndex.size;
  const numSources = activeSources.length;
  const numBatteries = activeBatteries.length;
  const dim = numNodes + numSources + numBatteries;
  if (dim === 0) return zero(false);

  const diodeOn = new Map<string, boolean>();
  for (const d of allDiodes) diodeOn.set(d.key, false);
  const buzzerOn = new Map<string, boolean>();
  for (const bz of buzzersInfo) buzzerOn.set(bz.comp.id, false);
  const npnOn = new Map<string, boolean>();
  for (const t of npnsInfo) npnOn.set(t.comp.id, false);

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
    // Light 10 kΩ quiescent loads for Wave 3 modules so floating rails evaluate cleanly as unpowered
    const gModule = 1 / 10_000;
    for (const s of servosInfo) if (s.vccNet !== s.gndNet) stampG(A, netToIndex.get(s.vccNet), netToIndex.get(s.gndNet), gModule);
    for (const h of hcsr04sInfo) if (h.vccNet !== h.gndNet) stampG(A, netToIndex.get(h.vccNet), netToIndex.get(h.gndNet), gModule);
    for (const r of irRxInfo) if (r.vccNet !== r.gndNet) stampG(A, netToIndex.get(r.vccNet), netToIndex.get(r.gndNet), gModule);
    for (const l of lcdsInfo) if (l.vccNet !== l.gndNet) stampG(A, netToIndex.get(l.vccNet), netToIndex.get(l.gndNet), gModule);
    for (const n of neoPixelsInfo) if (n.vccNet !== n.gndNet) stampG(A, netToIndex.get(n.vccNet), netToIndex.get(n.gndNet), gModule);

    // Wave 4: SPDT slide switches, DC motors, NPN transistor switches
    for (const sw of switchesInfo) {
      const r1 = sw.position === 0 ? SWITCH_R_CLOSED : SWITCH_R_OPEN;
      const r2 = sw.position === 1 ? SWITCH_R_CLOSED : SWITCH_R_OPEN;
      if (sw.commonNet !== sw.leg1Net) stampG(A, netToIndex.get(sw.commonNet), netToIndex.get(sw.leg1Net), 1 / r1);
      if (sw.commonNet !== sw.leg2Net) stampG(A, netToIndex.get(sw.commonNet), netToIndex.get(sw.leg2Net), 1 / r2);
    }
    for (const m of motorsInfo) {
      if (!m.selfShorted) stampG(A, netToIndex.get(m.net1), netToIndex.get(m.net2), 1 / DC_MOTOR_OHMS);
    }
    for (const t of npnsInfo) {
      const ib = netToIndex.get(t.bNet);
      const ie = netToIndex.get(t.eNet);
      const ic = netToIndex.get(t.cNet);
      if (npnOn.get(t.comp.id)) {
        if (t.bNet !== t.eNet) {
          const gBe = 1 / NPN_R_BE_ON;
          const iEq = NPN_VBE_THRESHOLD / NPN_R_BE_ON;
          stampG(A, ib, ie, gBe);
          if (ib !== undefined) z[ib] += iEq;
          if (ie !== undefined) z[ie] -= iEq;
        }
        if (t.cNet !== t.eNet) {
          stampG(A, ic, ie, 1 / NPN_R_CE_ON);
        }
      } else {
        if (t.bNet !== t.eNet) stampG(A, ib, ie, G_OFF);
        if (t.cNet !== t.eNet) stampG(A, ic, ie, 1 / NPN_R_CE_OFF);
      }
    }
    const vcc5vNetForObs = graph.find('pin_5V');
    for (const o of irObsInfo) {
      if (o.vccNet !== o.gndNet) stampG(A, netToIndex.get(o.vccNet), netToIndex.get(o.gndNet), gModule);
      if (o.vccNet === vcc5vNetForObs && o.gndNet === gndNet) {
        const outIdx = netToIndex.get(o.outNet);
        if (outIdx !== undefined) {
          const gOut = 1 / 100;
          const vOut = o.obstacleDetected ? 0.0 : 5.0;
          A[outIdx][outIdx] += gOut;
          z[outIdx] += vOut * gOut;
        }
      }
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

    for (let k = 0; k < numBatteries; k++) {
      const bat = activeBatteries[k];
      const row = numNodes + numSources + k;
      const ip = netToIndex.get(bat.posNet);
      const in_ = netToIndex.get(bat.negNet);
      if (ip !== undefined) {
        A[ip][row] += 1;
        A[row][ip] += 1;
      }
      if (in_ !== undefined) {
        A[in_][row] -= 1;
        A[row][in_] -= 1;
      }
      z[row] = BATTERY_9V_VOLTAGE;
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
    for (const t of npnsInfo) {
      if (t.bNet === t.eNet) continue;
      const vbe = voltageOf(solution, t.bNet) - voltageOf(solution, t.eNet);
      const isOn = npnOn.get(t.comp.id) ?? false;
      if (!isOn && vbe > NPN_VBE_THRESHOLD) {
        npnOn.set(t.comp.id, true);
        changed = true;
      } else if (isOn && (vbe - NPN_VBE_THRESHOLD) / NPN_R_BE_ON <= 1e-6) {
        npnOn.set(t.comp.id, false);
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
  for (let k = 0; k < numBatteries; k++) {
    const iBat = Math.abs(solution[numNodes + numSources + k]);
    if (iBat > BATTERY_9V_VOLTAGE / SHORT_CIRCUIT_OHMS) {
      return zero(true, `Короткое замыкание на батарейке 9V (ток ${(iBat * 1000).toFixed(0)} мА, R < 1 Ω)!`);
    }
  }

  const nodeVoltages: Record<string, number> = { [gndNet]: 0 };
  for (const [net, idx] of netToIndex.entries()) nodeVoltages[net] = solution[idx];

  const pinVoltages: Record<string, number> = {};
  for (const pid of ['pin_5V', 'pin_3V3', 'pin_VIN', 'pin_GND_1', 'pin_GND_2', 'pin_GND_3']) {
    pinVoltages[pid] = voltageOf(solution, graph.find(pid));
  }
  for (let i = 0; i <= 13; i++) {
    const pid = `pin_D${i}`;
    pinVoltages[pid] = voltageOf(solution, graph.find(pid));
  }
  for (let i = 0; i <= 5; i++) {
    const pid = `pin_A${i}`;
    pinVoltages[pid] = voltageOf(solution, graph.find(pid));
  }
  for (let col = 1; col <= 30; col++) {
    const topRep = `hole_A${col}`;
    const botRep = `hole_F${col}`;
    pinVoltages[topRep] = voltageOf(solution, graph.find(topRep));
    pinVoltages[botRep] = voltageOf(solution, graph.find(botRep));
  }
  for (const rail of ['rail_TP_1', 'rail_TN_1', 'rail_BP_1', 'rail_BN_1']) {
    pinVoltages[rail] = voltageOf(solution, graph.find(rail));
  }

  // Track branch current magnitudes per net & per voltage source to estimate wire currents
  const netBranchAbsSumMa = new Map<string, number>();
  const addNetBranch = (net: string, iMa: number) => {
    if (iMa <= 0 || !Number.isFinite(iMa)) return;
    netBranchAbsSumMa.set(net, (netBranchAbsSumMa.get(net) ?? 0) + iMa);
  };
  const sourceCurrentByPin = new Map<string, number>();
  let gndNetReturnSignedMa = 0;
  for (let k = 0; k < numSources; k++) {
    const src = activeSources[k];
    const signedOutMa = -solution[numNodes + k] * 1000;
    const absMa = Math.abs(signedOutMa);
    sourceCurrentByPin.set(src.pinId, absMa);
    addNetBranch(src.net, absMa);
    gndNetReturnSignedMa += signedOutMa;
  }
  addNetBranch(gndNet, Math.abs(gndNetReturnSignedMa));

  const batteryCurrentById = new Map<string, number>();
  for (let k = 0; k < numBatteries; k++) {
    const bat = activeBatteries[k];
    const iMa = Math.abs(solution[numNodes + numSources + k]) * 1000;
    batteryCurrentById.set(bat.comp.id, iMa);
    addNetBranch(bat.posNet, iMa);
    addNetBranch(bat.negNet, iMa);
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
    if (isOn && currentMa > 0) {
      addNetBranch(d.anodeNet, currentMa);
      addNetBranch(d.cathodeNet, currentMa);
    }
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
    addNetBranch(r.netA, currentMa);
    addNetBranch(r.netB, currentMa);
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
    const currentMa = (vd / b.resistanceOhms) * 1000;
    addNetBranch(b.net1, currentMa);
    addNetBranch(b.net2, currentMa);
    buttons[b.comp.id] = {
      id: b.comp.id,
      pressed: b.pressed,
      currentMa,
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
    if (isOn && currentMa > 0) {
      addNetBranch(bz.posNet, currentMa);
      addNetBranch(bz.negNet, currentMa);
    }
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
    const vWiper = voltageOf(solution, p.wiperNet);
    if (p.leftNet !== p.wiperNet) {
      const i1 = (Math.abs(voltageOf(solution, p.leftNet) - vWiper) / p.r1Ohms) * 1000;
      addNetBranch(p.leftNet, i1);
      addNetBranch(p.wiperNet, i1);
    }
    if (p.wiperNet !== p.rightNet) {
      const i2 = (Math.abs(vWiper - voltageOf(solution, p.rightNet)) / p.r2Ohms) * 1000;
      addNetBranch(p.wiperNet, i2);
      addNetBranch(p.rightNet, i2);
    }
    potentiometers[p.comp.id] = {
      id: p.comp.id,
      position: p.position,
      r1Ohms: p.r1Ohms,
      r2Ohms: p.r2Ohms,
      wiperVoltage: vWiper,
    };
  }

  const ldrs: Record<string, LdrSimState> = {};
  for (const l of ldrsInfo) {
    const vd = l.selfShorted
      ? 0
      : Math.abs(voltageOf(solution, l.net1) - voltageOf(solution, l.net2));
    const currentMa = l.selfShorted ? 0 : (vd / l.resistanceOhms) * 1000;
    if (!l.selfShorted && currentMa > 0) {
      addNetBranch(l.net1, currentMa);
      addNetBranch(l.net2, currentMa);
    }
    ldrs[l.comp.id] = {
      id: l.comp.id,
      lightLevel: l.lightLevel,
      resistanceOhms: l.resistanceOhms,
      currentMa,
      voltageDrop: vd,
      selfShorted: l.selfShorted,
    };
  }

  for (const net of pullupNets) {
    const iPull = (Math.abs(5.0 - voltageOf(solution, net)) / 50_000) * 1000;
    addNetBranch(net, iPull);
  }
  const addModLoad = (vccNet: string, gndN: string) => {
    if (vccNet === gndN) return;
    const iMod = (Math.abs(voltageOf(solution!, vccNet) - voltageOf(solution!, gndN)) / 10_000) * 1000;
    addNetBranch(vccNet, iMod);
    addNetBranch(gndN, iMod);
  };
  for (const s of servosInfo) addModLoad(s.vccNet, s.gndNet);
  for (const h of hcsr04sInfo) addModLoad(h.vccNet, h.gndNet);
  for (const r of irRxInfo) addModLoad(r.vccNet, r.gndNet);
  for (const l of lcdsInfo) addModLoad(l.vccNet, l.gndNet);
  for (const n of neoPixelsInfo) addModLoad(n.vccNet, n.gndNet);
  for (const o of irObsInfo) {
    addModLoad(o.vccNet, o.gndNet);
    if (o.vccNet === rail5vNet && o.gndNet === gndNet) {
      const vOut = o.obstacleDetected ? 0.0 : 5.0;
      const iOut = (Math.abs(vOut - voltageOf(solution, o.outNet)) / 100) * 1000;
      addNetBranch(o.outNet, iOut);
    }
  }

  const batteries: Record<string, Battery9vSimState> = {};
  for (const b of batteriesInfo) {
    batteries[b.comp.id] = {
      id: b.comp.id,
      voltage: BATTERY_9V_VOLTAGE,
      currentMa: batteryCurrentById.get(b.comp.id) ?? 0,
      selfShorted: b.selfShorted,
    };
  }

  const slideSwitches: Record<string, SlideSwitchSimState> = {};
  for (const sw of switchesInfo) {
    const activeNet = sw.position === 0 ? sw.leg1Net : sw.leg2Net;
    const vd = sw.commonNet === activeNet
      ? 0
      : Math.abs(voltageOf(solution, sw.commonNet) - voltageOf(solution, activeNet));
    const currentMa = sw.commonNet === activeNet ? 0 : (vd / SWITCH_R_CLOSED) * 1000;
    if (currentMa > 0) {
      addNetBranch(sw.commonNet, currentMa);
      addNetBranch(activeNet, currentMa);
    }
    slideSwitches[sw.comp.id] = {
      id: sw.comp.id,
      position: sw.position,
      currentMa,
    };
  }

  const dcMotors: Record<string, DcMotorSimState> = {};
  for (const m of motorsInfo) {
    if (m.selfShorted) {
      dcMotors[m.comp.id] = {
        id: m.comp.id,
        currentMa: 0,
        voltageDrop: 0,
        spinning: false,
        speedNorm: 0,
        selfShorted: true,
      };
      continue;
    }
    const vd = voltageOf(solution, m.net1) - voltageOf(solution, m.net2);
    const currentMa = (vd / DC_MOTOR_OHMS) * 1000;
    const absMa = Math.abs(currentMa);
    if (absMa > 0) {
      addNetBranch(m.net1, absMa);
      addNetBranch(m.net2, absMa);
    }
    const spinning = absMa > DC_MOTOR_SPIN_THRESHOLD_MA;
    dcMotors[m.comp.id] = {
      id: m.comp.id,
      currentMa,
      voltageDrop: vd,
      spinning,
      speedNorm: spinning ? Math.max(-1.5, Math.min(1.5, currentMa / 180)) : 0,
      selfShorted: false,
    };
  }

  const transistors: Record<string, TransistorNpnSimState> = {};
  for (const t of npnsInfo) {
    const conducting = npnOn.get(t.comp.id) ?? false;
    const vbe = voltageOf(solution, t.bNet) - voltageOf(solution, t.eNet);
    const vce = voltageOf(solution, t.cNet) - voltageOf(solution, t.eNet);
    const baseCurrentMa =
      conducting && t.bNet !== t.eNet ? Math.max(0, ((vbe - NPN_VBE_THRESHOLD) / NPN_R_BE_ON) * 1000) : 0;
    const collectorCurrentMa =
      conducting && t.cNet !== t.eNet ? Math.max(0, (vce / NPN_R_CE_ON) * 1000) : 0;
    if (baseCurrentMa > 0) {
      addNetBranch(t.bNet, baseCurrentMa);
      addNetBranch(t.eNet, baseCurrentMa);
    }
    if (collectorCurrentMa > 0) {
      addNetBranch(t.cNet, collectorCurrentMa);
      addNetBranch(t.eNet, collectorCurrentMa);
    }
    transistors[t.comp.id] = {
      id: t.comp.id,
      conducting,
      vbe,
      vce,
      baseCurrentMa,
      collectorCurrentMa,
    };
  }

  const wireCurrentsMa: Record<string, number> = {};
  for (const wire of input.wires) {
    if (sourceCurrentByPin.has(wire.fromPinId)) {
      wireCurrentsMa[wire.id] = sourceCurrentByPin.get(wire.fromPinId)!;
    } else if (sourceCurrentByPin.has(wire.toPinId)) {
      wireCurrentsMa[wire.id] = sourceCurrentByPin.get(wire.toPinId)!;
    } else {
      const net = graph.find(wire.fromPinId);
      wireCurrentsMa[wire.id] = (netBranchAbsSumMa.get(net) ?? 0) * 0.5;
    }
  }

  const railSdaNet = graph.find('pin_A4');
  const railSclNet = graph.find('pin_A5');
  const findDigitalPinId = (net: string): string | undefined => {
    for (let i = 0; i <= 13; i++) {
      const pid = `pin_D${i}`;
      if (graph.find(pid) === net) return pid;
    }
    return undefined;
  };
  const isModulePowered = (vccNet: string, gndN: string): boolean => {
    const vVcc = voltageOf(solution!, vccNet);
    const vGnd = voltageOf(solution!, gndN);
    return vVcc - vGnd >= 4.0 && Math.abs(vGnd) < 0.5;
  };

  const servos: Record<string, ServoSimState> = {};
  for (const s of servosInfo) {
    const powered = isModulePowered(s.vccNet, s.gndNet);
    const signalPinId = findDigitalPinId(s.sigNet);
    const targetAngle = powered && signalPinId ? (input.servoAngles?.[signalPinId] ?? 0) : 0;
    servos[s.comp.id] = { id: s.comp.id, powered, angle: targetAngle, signalPinId };
  }

  const hcsr04s: Record<string, Hcsr04SimState> = {};
  for (const h of hcsr04sInfo) {
    const powered = isModulePowered(h.vccNet, h.gndNet);
    hcsr04s[h.comp.id] = {
      id: h.comp.id,
      powered,
      distanceCm: h.distanceCm,
      trigPinId: findDigitalPinId(h.trigNet),
      echoPinId: findDigitalPinId(h.echoNet),
    };
  }

  const irReceivers: Record<string, IrReceiverSimState> = {};
  for (const r of irRxInfo) {
    irReceivers[r.comp.id] = {
      id: r.comp.id,
      powered: isModulePowered(r.vccNet, r.gndNet),
      outPinId: findDigitalPinId(r.outNet),
    };
  }

  const irObstacles: Record<string, IrObstacleSimState> = {};
  for (const o of irObsInfo) {
    const powered = isModulePowered(o.vccNet, o.gndNet);
    const outVoltage = powered ? voltageOf(solution, o.outNet) : 0;
    irObstacles[o.comp.id] = {
      id: o.comp.id,
      powered,
      obstacleDetected: o.obstacleDetected,
      outputHigh: powered ? !o.obstacleDetected : false,
      outVoltage,
    };
  }

  const lcds: Record<string, Lcd1602SimState> = {};
  const defaultLines: [string, string] = ['                ', '                '];
  for (const l of lcdsInfo) {
    const powered = isModulePowered(l.vccNet, l.gndNet);
    const i2cConnected =
      powered &&
      l.sdaNet === railSdaNet &&
      l.sclNet === railSclNet;
    lcds[l.comp.id] = {
      id: l.comp.id,
      powered,
      i2cConnected,
      backlight: i2cConnected ? Boolean(input.lcdState?.backlight) : false,
      lines: i2cConnected && input.lcdState ? [input.lcdState.lines[0], input.lcdState.lines[1]] : defaultLines,
    };
  }

  const neoPixels: Record<string, NeoPixelSimState> = {};
  for (const n of neoPixelsInfo) {
    const powered = isModulePowered(n.vccNet, n.gndNet);
    const dataPinId = findDigitalPinId(n.dinNet);
    const srcBuf = powered && dataPinId ? input.neoPixelBuffers?.[dataPinId] : undefined;
    const pixels: Array<[number, number, number]> = Array.from({ length: 8 }, (_, idx) => {
      const p = srcBuf?.[idx];
      return p ? [p[0], p[1], p[2]] : [0, 0, 0];
    });
    neoPixels[n.comp.id] = {
      id: n.comp.id,
      powered,
      dataPinId,
      pixels,
    };
  }

  return {
    shortCircuit: false,
    nodeVoltages,
    pinVoltages,
    wireCurrentsMa,
    leds,
    resistors,
    buttons,
    buzzers,
    potentiometers,
    ldrs,
    rgbLeds,
    servos,
    hcsr04s,
    irReceivers,
    irObstacles,
    lcds,
    batteries,
    slideSwitches,
    dcMotors,
    transistors,
    neoPixels,
  };
}
