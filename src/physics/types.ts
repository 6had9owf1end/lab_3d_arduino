/** Pure headless physics types — zero Three.js imports allowed in src/physics/. */

export type LedStatus = 'OFF' | 'NORMAL' | 'OVERHEAT' | 'BURNED';

export interface PhysicsComponent {
  id: string;
  kind: 'led' | 'resistor';
  /** Maps terminal name (e.g. leg_anode / leg_cathode or leg_1 / leg_2) to pin ID. */
  pins: Record<string, string>;
  /** Optional custom resistance in ohms for resistors (defaults to 220 Ω). */
  resistanceOhms?: number;
}

export interface PhysicsWire {
  id: string;
  fromPinId: string;
  toPinId: string;
}

export interface LedSimState {
  id: string;
  status: LedStatus;
  currentMa: number;
  voltageDrop: number;
  reversedPolarity: boolean;
  selfShorted: boolean;
  burnedCurrentMa?: number;
}

export interface ResistorSimState {
  id: string;
  resistanceOhms: number;
  currentMa: number;
  voltageDrop: number;
  powerMw: number;
  selfShorted: boolean;
}

export interface MnaSolveInput {
  powered: boolean;
  d13High: boolean;
  components: readonly PhysicsComponent[];
  wires: readonly PhysicsWire[];
  burnedIds: ReadonlySet<string>;
  digitalPinStates?: Record<string, boolean>;
}

export interface MnaSolveResult {
  shortCircuit: boolean;
  shortCircuitMessage?: string;
  nodeVoltages: Record<string, number>;
  leds: Record<string, LedSimState>;
  resistors: Record<string, ResistorSimState>;
}

export interface BurnedEventInfo {
  id: string;
  currentMa: number;
  eventSeq: number;
}

export interface SimulationState {
  running: boolean;
  d13High: boolean;
  shortCircuit: boolean;
  shortCircuitMessage?: string;
  arduinoLedOn: boolean;
  arduinoLedL: boolean;
  leds: Record<string, LedSimState>;
  resistors: Record<string, ResistorSimState>;
  hasBurnedComponents: boolean;
  latestBurned?: BurnedEventInfo;
}
