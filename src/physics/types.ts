/** Pure headless physics types — zero Three.js imports allowed in src/physics/. */

export type LedStatus = 'OFF' | 'NORMAL' | 'OVERHEAT' | 'BURNED';
export type PhysicsLedColor = 'red' | 'yellow' | 'green';
export type DigitalPinMode = 'INPUT' | 'OUTPUT' | 'INPUT_PULLUP';

export interface PhysicsComponent {
  id: string;
  kind:
    | 'led'
    | 'resistor'
    | 'button'
    | 'buzzer'
    | 'potentiometer'
    | 'ldr'
    | 'rgb_led';
  /** Maps terminal name (e.g. leg_anode / leg_1 / leg_1a / leg_left) to pin ID. */
  pins: Record<string, string>;
  /** Optional custom resistance in ohms for resistors (defaults to 220 Ω). */
  resistanceOhms?: number;
  /** LED color for forward voltage Vf selection (defaults to 'red'). */
  ledColor?: PhysicsLedColor;
  /** Tactile button pressed state (defaults to false). */
  pressed?: boolean;
  /** Potentiometer wiper position 0..1 (defaults to 0.5). */
  potPosition?: number;
  /** Photoresistor (LDR) ambient light level 0 (night) .. 1 (bright day). */
  lightLevel?: number;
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

export interface ButtonSimState {
  id: string;
  pressed: boolean;
  currentMa: number;
  selfShorted: boolean;
}

export interface BuzzerSimState {
  id: string;
  active: boolean;
  currentMa: number;
  voltageDrop: number;
  reversedPolarity: boolean;
  selfShorted: boolean;
  frequencyHz?: number;
}

export interface PotentiometerSimState {
  id: string;
  position: number;
  r1Ohms: number;
  r2Ohms: number;
  wiperVoltage: number;
}

export interface LdrSimState {
  id: string;
  lightLevel: number;
  resistanceOhms: number;
  currentMa: number;
  voltageDrop: number;
  selfShorted: boolean;
}

export interface RgbLedSimState {
  id: string;
  channels: {
    r: LedSimState;
    g: LedSimState;
    b: LedSimState;
  };
}

export interface MnaSolveInput {
  powered: boolean;
  d13High: boolean;
  components: readonly PhysicsComponent[];
  wires: readonly PhysicsWire[];
  burnedIds: ReadonlySet<string>;
  pinModes?: Record<string, DigitalPinMode>;
  digitalStates?: Record<string, boolean>;
  digitalPinStates?: Record<string, boolean>;
  analogVoltages?: Record<string, number>;
  toneFrequencies?: Record<string, number>;
}

export interface MnaSolveResult {
  shortCircuit: boolean;
  shortCircuitMessage?: string;
  nodeVoltages: Record<string, number>;
  pinVoltages: Record<string, number>;
  leds: Record<string, LedSimState>;
  resistors: Record<string, ResistorSimState>;
  buttons: Record<string, ButtonSimState>;
  buzzers: Record<string, BuzzerSimState>;
  potentiometers: Record<string, PotentiometerSimState>;
  ldrs: Record<string, LdrSimState>;
  rgbLeds: Record<string, RgbLedSimState>;
}

export interface BurnedEventInfo {
  id: string;
  currentMa: number;
  eventSeq: number;
}

export interface SimulationState {
  running: boolean;
  d13High: boolean;
  pinModes: Record<string, DigitalPinMode>;
  digitalStates: Record<string, boolean>;
  pinVoltages: Record<string, number>;
  shortCircuit: boolean;
  shortCircuitMessage?: string;
  arduinoLedOn: boolean;
  arduinoLedL: boolean;
  leds: Record<string, LedSimState>;
  resistors: Record<string, ResistorSimState>;
  buttons: Record<string, ButtonSimState>;
  buzzers: Record<string, BuzzerSimState>;
  potentiometers: Record<string, PotentiometerSimState>;
  ldrs: Record<string, LdrSimState>;
  rgbLeds: Record<string, RgbLedSimState>;
  hasBurnedComponents: boolean;
  latestBurned?: BurnedEventInfo;
}
