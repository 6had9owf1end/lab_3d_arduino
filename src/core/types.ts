import type * as THREE from 'three';

/** Standard 2.54 mm breadboard/header grid pitch in cm (1 BU = 1 cm). */
export const PITCH = 0.254;

export type BoardType = 'breadboard' | 'arduino';
export type HoleType = 'terminal' | 'power_rail' | 'arduino_pin';
export type ComponentKind =
  | 'led'
  | 'resistor'
  | 'button'
  | 'buzzer'
  | 'potentiometer'
  | 'ldr'
  | 'rgb_led';
export type DigitalPinMode = 'INPUT' | 'OUTPUT' | 'INPUT_PULLUP';
export type LedColorId = 'red' | 'yellow' | 'green';
export type CameraPresetId = 'assembly' | 'isometric' | 'reset';
export type WireColorId = 'red' | 'black' | 'blue' | 'green' | 'yellow';

export interface LedColorSpec {
  id: LedColorId;
  label: string;
  baseHex: string;
  glowHex: string;
  vf: number;
}

export const LED_COLORS: readonly LedColorSpec[] = [
  { id: 'red', label: 'Красный', baseHex: '#e62020', glowHex: '#ff2614', vf: 2.0 },
  { id: 'yellow', label: 'Жёлтый', baseHex: '#eab308', glowHex: '#facc15', vf: 2.1 },
  { id: 'green', label: 'Зелёный', baseHex: '#16a34a', glowHex: '#22c55e', vf: 2.2 },
];

export const LED_COLOR_SPECS: Record<LedColorId, LedColorSpec> = {
  red: LED_COLORS[0],
  yellow: LED_COLORS[1],
  green: LED_COLORS[2],
};

export interface WireColorSpec {
  id: WireColorId;
  label: string;
  hex: string;
}

export const WIRE_COLORS: readonly WireColorSpec[] = [
  { id: 'red', label: 'Красный', hex: '#dc2626' },
  { id: 'black', label: 'Чёрный', hex: '#1f2937' },
  { id: 'blue', label: 'Синий', hex: '#2563eb' },
  { id: 'green', label: 'Зелёный', hex: '#16a34a' },
  { id: 'yellow', label: 'Жёлтый', hex: '#eab308' },
];

export const WIRE_COLOR_HEX: Record<WireColorId, string> = {
  red: '#dc2626',
  black: '#1f2937',
  blue: '#2563eb',
  green: '#16a34a',
  yellow: '#eab308',
};

export interface PinRecord {
  id: string;
  displayName: string;
  worldPos: THREE.Vector3;
  boardType: BoardType;
  occupied: boolean;
  occupiedBy?: string;
  instanceIndex: number;
  net?: string;
  holeType: HoleType;
  row?: string;
  col?: number;
  rail?: string;
  polarity?: string;
}

export interface PlacedComponentRecord {
  id: string;
  kind: ComponentKind;
  /** Maps terminal name (e.g. leg_anode / leg_1 / leg_1a / leg_left) to PinRecord.id */
  pins: Record<string, string>;
  rotationDeg: number;
  position: THREE.Vector3;
  resistanceOhms?: number;
  ledColor?: LedColorId;
  pressed?: boolean;
  potPosition?: number;
  lightLevel?: number;
}

export interface WireRecord {
  id: string;
  fromPinId: string;
  toPinId: string;
  color: WireColorId;
}

export interface ComponentPlacedEvent {
  id: string;
  kind: ComponentKind;
  pins: Record<string, string>;
  rotationDeg: number;
  resistanceOhms?: number;
  ledColor?: LedColorId;
  pressed?: boolean;
  potPosition?: number;
  lightLevel?: number;
}

export interface ComponentUpdatedEvent {
  id: string;
  kind: ComponentKind;
  pins?: Record<string, string>;
  rotationDeg?: number;
  resistanceOhms?: number;
  ledColor?: LedColorId;
  pressed?: boolean;
  potPosition?: number;
  lightLevel?: number;
}

export interface ComponentRemovedEvent {
  id: string;
  kind: ComponentKind;
  pins: Record<string, string>;
}

export interface WireConnectedEvent {
  id: string;
  fromPinId: string;
  toPinId: string;
  color: WireColorId;
}

export interface WireRemovedEvent {
  id: string;
  fromPinId: string;
  toPinId: string;
}

export interface DigitalPinModeEvent {
  pin: number;
  pinId: string;
  mode: DigitalPinMode;
}

export interface DigitalWriteEvent {
  pin: number;
  pinId: string;
  high: boolean;
}

export interface DigitalPinsResetEvent {
  allInput?: boolean;
}

export interface AnalogWriteEvent {
  pin: number;
  pinId: string;
  value: number;
  voltage: number;
}

export interface ToneEvent {
  pin: number;
  pinId: string;
  frequency: number | null;
}

export interface SerialOutputEvent {
  text: string;
  newline: boolean;
}

export interface SavedComponent {
  kind: ComponentKind;
  pins: Record<string, string>;
  rotationDeg: number;
  resistanceOhms?: number;
  ledColor?: LedColorId;
  potPosition?: number;
  lightLevel?: number;
}

export interface SavedWire {
  fromPinId: string;
  toPinId: string;
  color: WireColorId;
}

export interface WorkbenchSnapshot {
  components: SavedComponent[];
  wires: SavedWire[];
}

export interface ArduinoProjectFile {
  version: 1;
  savedAt?: string;
  components: SavedComponent[];
  wires: SavedWire[];
  code: string;
}

export type SelectionState =
  | { type: 'none' }
  | {
      type: 'component';
      id: string;
      kind: ComponentKind;
      label: string;
      resistanceOhms?: number;
      ledColor?: LedColorId;
      pressed?: boolean;
      potPosition?: number;
      lightLevel?: number;
    }
  | { type: 'wire'; id: string; color: WireColorId; fromName: string; toName: string };

export interface TooltipState {
  visible: boolean;
  text: string;
  subtext?: string;
  occupied?: boolean;
  screenX: number;
  screenY: number;
}
