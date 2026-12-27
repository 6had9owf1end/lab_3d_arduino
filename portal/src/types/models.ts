export type ThemeName = 'light' | 'dark';
export type UserRole = 'student' | 'teacher';
export type MissionStatus = 'not_started' | 'in_progress' | 'passed';

export interface UserProfile {
  uid: string;
  login: string;
  displayName: string;
  role: UserRole;
  verified: boolean;
  createdAt: string;
}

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
  | 'lcd1602'
  | 'battery_9v'
  | 'slide_switch'
  | 'dc_motor'
  | 'transistor_npn'
  | 'neopixel_8';

export type MissionWireColor = 'red' | 'black' | 'blue' | 'green' | 'yellow';
export type MissionObjectiveType =
  | 'beacon_5v'
  | 'd13_signal'
  | 'doctor_fix'
  | 'two_lights'
  | 'traffic_light'
  | 'ldr_nightlight'
  | 'servo_barrier'
  | 'hcsr04_parktronic'
  | 'lcd_display'
  | 'neopixel_strip'
  | 'custom_circuit';

export interface CustomMissionRequirements {
  requiredComponents?: Partial<Record<MissionComponentKind, number>>;
  requirePowered?: Array<
    'servo' | 'hcsr04' | 'ir_receiver' | 'ir_obstacle' | 'lcd1602' | 'neopixel_8'
  >;
  minNormalLeds?: number;
  requireLcdText?: boolean;
  requireNeoPixelLit?: boolean;
  requireMotorSpinning?: boolean;
}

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

/** Exact payload format accepted by ArduinoLab PlatformBridge `LOAD_MISSION`. */
export interface MissionConfig {
  id: string;
  index: number;
  title: string;
  description: string;
  objectiveType: MissionObjectiveType;
  allowedComponents: MissionComponentKind[];
  allowedResistors?: number[];
  hintLevel1: string;
  hintHighlightPins: string[];
  preset?: MissionPreset;
  requirements?: CustomMissionRequirements;
  victoryText: string;
}

export interface PortalMission {
  id: string;
  index: number;
  icon: string;
  difficulty: 'Старт' | 'Базовый' | 'Практика' | 'Продвинутый';
  durationMin: number;
  config: MissionConfig;
}

export interface ArduinoProjectFile {
  version: 1;
  savedAt?: string;
  components: unknown[];
  wires: unknown[];
  code: string;
  codeMode?: 'blocks' | 'blocks_text' | 'text';
  blocklyState?: Record<string, unknown> | null;
}

export interface ProjectDoc {
  id: string;
  uid: string;
  missionId: string;
  status: 'in_progress' | 'passed';
  project: ArduinoProjectFile;
  updatedAt: string;
}
