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
    | 'rgb_led'
    | 'servo'
    | 'hcsr04'
    | 'ir_receiver'
    | 'ir_obstacle'
    | 'lcd1602'
    | 'battery_9v'
    | 'slide_switch'
    | 'dc_motor'
    | 'transistor_npn'
    | 'neopixel_8';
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
  /** HC-SR04 target distance in centimeters (2..400). */
  distanceCm?: number;
  /** IR obstacle avoidance sensor state. */
  obstacleDetected?: boolean;
  /** SPDT slide switch position (0 = leg_1, 1 = leg_2). */
  switchPosition?: 0 | 1;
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

export interface ServoSimState {
  id: string;
  powered: boolean;
  angle: number;
  signalPinId?: string;
}

export interface Hcsr04SimState {
  id: string;
  powered: boolean;
  distanceCm: number;
  trigPinId?: string;
  echoPinId?: string;
}

export interface IrReceiverSimState {
  id: string;
  powered: boolean;
  outPinId?: string;
}

export interface IrObstacleSimState {
  id: string;
  powered: boolean;
  obstacleDetected: boolean;
  outputHigh: boolean;
  outVoltage: number;
}

export interface Lcd1602SimState {
  id: string;
  powered: boolean;
  i2cConnected: boolean;
  backlight: boolean;
  lines: [string, string];
}

export interface Battery9vSimState {
  id: string;
  voltage: number;
  currentMa: number;
  selfShorted: boolean;
}

export interface SlideSwitchSimState {
  id: string;
  position: 0 | 1;
  currentMa: number;
}

export interface DcMotorSimState {
  id: string;
  currentMa: number;
  voltageDrop: number;
  spinning: boolean;
  speedNorm: number;
  selfShorted: boolean;
}

export interface TransistorNpnSimState {
  id: string;
  conducting: boolean;
  vbe: number;
  vce: number;
  baseCurrentMa: number;
  collectorCurrentMa: number;
}

export interface NeoPixelSimState {
  id: string;
  powered: boolean;
  dataPinId?: string;
  pixels: Array<[number, number, number]>;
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
  servoAngles?: Record<string, number>;
  lcdState?: { backlight: boolean; lines: [string, string] };
  neoPixelBuffers?: Record<string, Array<[number, number, number]>>;
}

export interface MnaSolveResult {
  shortCircuit: boolean;
  shortCircuitMessage?: string;
  nodeVoltages: Record<string, number>;
  pinVoltages: Record<string, number>;
  wireCurrentsMa: Record<string, number>;
  leds: Record<string, LedSimState>;
  resistors: Record<string, ResistorSimState>;
  buttons: Record<string, ButtonSimState>;
  buzzers: Record<string, BuzzerSimState>;
  potentiometers: Record<string, PotentiometerSimState>;
  ldrs: Record<string, LdrSimState>;
  rgbLeds: Record<string, RgbLedSimState>;
  servos: Record<string, ServoSimState>;
  hcsr04s: Record<string, Hcsr04SimState>;
  irReceivers: Record<string, IrReceiverSimState>;
  irObstacles: Record<string, IrObstacleSimState>;
  lcds: Record<string, Lcd1602SimState>;
  batteries: Record<string, Battery9vSimState>;
  slideSwitches: Record<string, SlideSwitchSimState>;
  dcMotors: Record<string, DcMotorSimState>;
  transistors: Record<string, TransistorNpnSimState>;
  neoPixels: Record<string, NeoPixelSimState>;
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
  wireCurrentsMa: Record<string, number>;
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
  servos: Record<string, ServoSimState>;
  hcsr04s: Record<string, Hcsr04SimState>;
  irReceivers: Record<string, IrReceiverSimState>;
  irObstacles: Record<string, IrObstacleSimState>;
  lcds: Record<string, Lcd1602SimState>;
  batteries: Record<string, Battery9vSimState>;
  slideSwitches: Record<string, SlideSwitchSimState>;
  dcMotors: Record<string, DcMotorSimState>;
  transistors: Record<string, TransistorNpnSimState>;
  neoPixels: Record<string, NeoPixelSimState>;
  hasBurnedComponents: boolean;
  latestBurned?: BurnedEventInfo;
}
