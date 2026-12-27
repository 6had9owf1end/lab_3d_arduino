/** Pure headless educational mission types — zero Three.js imports allowed. */

export type AppMode = 'mission' | 'free';
export type MissionComponentKind =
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
  | 'lcd1602';
export type MissionWireColor = 'red' | 'black' | 'blue' | 'green' | 'yellow';
export type MissionObjectiveType =
  | 'beacon_5v'
  | 'd13_signal'
  | 'doctor_fix'
  | 'two_lights';

export interface PresetComponentSpec {
  kind: MissionComponentKind;
  pinA: string;
  pinB: string;
  rotationDeg: number;
  resistanceOhms?: number;
}

export interface PresetWireSpec {
  fromPinId: string;
  toPinId: string;
  color: MissionWireColor;
}

export interface MissionPreset {
  components: PresetComponentSpec[];
  wires: PresetWireSpec[];
  initialD13High?: boolean;
}

export interface MissionConfig {
  id: string;
  index: number;
  title: string;
  description: string;
  objectiveType: MissionObjectiveType;
  allowedComponents: MissionComponentKind[];
  /** Optional list of allowed resistor nominal presets in ohms (omit for full list). */
  allowedResistors?: number[];
  hintLevel1: string;
  hintHighlightPins: string[];
  preset?: MissionPreset;
  victoryText: string;
}

export interface MissionChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface MissionHintState {
  level: 0 | 1 | 2 | 3;
  text: string;
  highlightPinIds: string[];
}

export interface MissionEvaluation {
  passed: boolean;
  checklist: MissionChecklistItem[];
  feedback?: string;
}
