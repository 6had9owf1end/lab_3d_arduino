import type * as THREE from 'three';

/** Standard 2.54 mm breadboard/header grid pitch in cm (1 BU = 1 cm). */
export const PITCH = 0.254;

export type BoardType = 'breadboard' | 'arduino';
export type HoleType = 'terminal' | 'power_rail' | 'arduino_pin';
export type ComponentKind = 'led' | 'resistor';
export type CameraPresetId = 'assembly' | 'isometric' | 'reset';
export type WireColorId = 'red' | 'black' | 'blue' | 'green' | 'yellow';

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
  /** Maps terminal name (e.g. leg_anode / leg_1) to PinRecord.id */
  pins: Record<string, string>;
  rotationDeg: number;
  position: THREE.Vector3;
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

export type SelectionState =
  | { type: 'none' }
  | { type: 'component'; id: string; kind: ComponentKind; label: string }
  | { type: 'wire'; id: string; color: WireColorId; fromName: string; toName: string };

export interface TooltipState {
  visible: boolean;
  text: string;
  subtext?: string;
  occupied?: boolean;
  screenX: number;
  screenY: number;
}
