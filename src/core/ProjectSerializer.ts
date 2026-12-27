import type {
  ArduinoProjectFile,
  CodeEditorMode,
  ComponentKind,
  LedColorId,
  SavedComponent,
  SavedWire,
  WireColorId,
  WorkbenchSnapshot,
} from './types';

const VALID_KINDS = new Set<ComponentKind>([
  'led',
  'resistor',
  'button',
  'buzzer',
  'potentiometer',
  'ldr',
  'rgb_led',
  'servo',
  'hcsr04',
  'ir_receiver',
  'ir_obstacle',
  'lcd1602',
  'battery_9v',
  'slide_switch',
  'dc_motor',
  'transistor_npn',
  'neopixel_8',
]);
const VALID_WIRE_COLORS = new Set<WireColorId>(['red', 'black', 'blue', 'green', 'yellow']);
const VALID_LED_COLORS = new Set<LedColorId>(['red', 'yellow', 'green']);
const VALID_CODE_MODES = new Set<CodeEditorMode>(['blocks', 'blocks_text', 'text']);

export interface SerializeProjectOptions {
  codeMode?: CodeEditorMode;
  blocklyState?: Record<string, unknown> | null;
}

/** Pure JSON serializer / validator for saving & loading Arduino 3D projects. */
export function serializeProject(
  snapshot: WorkbenchSnapshot,
  code: string,
  options?: SerializeProjectOptions,
): string {
  const payload: ArduinoProjectFile = {
    version: 1,
    savedAt: new Date().toISOString(),
    components: snapshot.components.map((c) => ({
      kind: c.kind,
      pins: { ...c.pins },
      rotationDeg: c.rotationDeg,
      ...(c.resistanceOhms !== undefined ? { resistanceOhms: c.resistanceOhms } : {}),
      ...(c.ledColor !== undefined ? { ledColor: c.ledColor } : {}),
      ...(c.potPosition !== undefined ? { potPosition: c.potPosition } : {}),
      ...(c.lightLevel !== undefined ? { lightLevel: c.lightLevel } : {}),
      ...(c.distanceCm !== undefined ? { distanceCm: c.distanceCm } : {}),
      ...(c.obstacleDetected !== undefined ? { obstacleDetected: c.obstacleDetected } : {}),
      ...(c.switchPosition !== undefined ? { switchPosition: c.switchPosition } : {}),
    })),
    wires: snapshot.wires.map((w) => ({
      fromPinId: w.fromPinId,
      toPinId: w.toPinId,
      color: w.color,
      ...(w.waypoints && w.waypoints.length > 0
        ? {
            waypoints: w.waypoints.map((pt) => ({
              x: Math.round(pt.x * 10000) / 10000,
              y: Math.round(pt.y * 10000) / 10000,
              z: Math.round(pt.z * 10000) / 10000,
            })),
          }
        : {}),
    })),
    code,
    ...(options?.codeMode !== undefined ? { codeMode: options.codeMode } : {}),
    ...(options?.blocklyState !== undefined ? { blocklyState: options.blocklyState } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseProjectJson(raw: string): ArduinoProjectFile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Файл не является корректным JSON.');
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Некорректный формат файла проекта.');
  }
  const obj = data as Record<string, unknown>;

  if (!Array.isArray(obj.components) || !Array.isArray(obj.wires)) {
    throw new Error('В файле проекта отсутствуют списки components или wires.');
  }

  const components: SavedComponent[] = obj.components.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Некорректный компонент #${idx + 1}.`);
    }
    const c = item as Record<string, unknown>;
    if (typeof c.kind !== 'string' || !VALID_KINDS.has(c.kind as ComponentKind)) {
      throw new Error(`Неизвестный тип компонента: ${String(c.kind)}.`);
    }
    if (!c.pins || typeof c.pins !== 'object' || Array.isArray(c.pins)) {
      throw new Error(`У компонента ${c.kind} отсутствует карта пинов.`);
    }
    const pins: Record<string, string> = {};
    for (const [k, v] of Object.entries(c.pins as Record<string, unknown>)) {
      if (typeof v !== 'string') {
        throw new Error(`Некорректный ID пина у ${c.kind}.${k}.`);
      }
      pins[k] = v;
    }
    const rotationDeg = typeof c.rotationDeg === 'number' && Number.isFinite(c.rotationDeg) ? c.rotationDeg : 0;
    const saved: SavedComponent = {
      kind: c.kind as ComponentKind,
      pins,
      rotationDeg,
    };
    if (typeof c.resistanceOhms === 'number' && Number.isFinite(c.resistanceOhms)) {
      saved.resistanceOhms = c.resistanceOhms;
    }
    if (typeof c.ledColor === 'string' && VALID_LED_COLORS.has(c.ledColor as LedColorId)) {
      saved.ledColor = c.ledColor as LedColorId;
    }
    if (typeof c.potPosition === 'number' && Number.isFinite(c.potPosition)) {
      saved.potPosition = Math.min(Math.max(c.potPosition, 0), 1);
    }
    if (typeof c.lightLevel === 'number' && Number.isFinite(c.lightLevel)) {
      saved.lightLevel = Math.min(Math.max(c.lightLevel, 0), 1);
    }
    if (typeof c.distanceCm === 'number' && Number.isFinite(c.distanceCm)) {
      saved.distanceCm = Math.min(Math.max(c.distanceCm, 2), 400);
    }
    if (typeof c.obstacleDetected === 'boolean') {
      saved.obstacleDetected = c.obstacleDetected;
    }
    if (c.switchPosition === 0 || c.switchPosition === 1) {
      saved.switchPosition = c.switchPosition;
    }
    return saved;
  });

  const wires: SavedWire[] = obj.wires.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Некорректный провод #${idx + 1}.`);
    }
    const w = item as Record<string, unknown>;
    if (typeof w.fromPinId !== 'string' || typeof w.toPinId !== 'string') {
      throw new Error(`У провода #${idx + 1} отсутствуют пины.`);
    }
    const color: WireColorId =
      typeof w.color === 'string' && VALID_WIRE_COLORS.has(w.color as WireColorId)
        ? (w.color as WireColorId)
        : 'red';
    const savedWire: SavedWire = { fromPinId: w.fromPinId, toPinId: w.toPinId, color };
    if (w.waypoints !== undefined) {
      if (!Array.isArray(w.waypoints) || w.waypoints.length > 64) {
        throw new Error(`У провода #${idx + 1} некорректный список waypoints.`);
      }
      savedWire.waypoints = w.waypoints.map((pt, wpIdx) => {
        if (!pt || typeof pt !== 'object') {
          throw new Error(`У провода #${idx + 1} некорректная точка #${wpIdx + 1}.`);
        }
        const p = pt as Record<string, unknown>;
        if (
          typeof p.x !== 'number' || !Number.isFinite(p.x) ||
          typeof p.y !== 'number' || !Number.isFinite(p.y) ||
          typeof p.z !== 'number' || !Number.isFinite(p.z)
        ) {
          throw new Error(`У провода #${idx + 1} некорректные координаты точки #${wpIdx + 1}.`);
        }
        return { x: p.x, y: p.y, z: p.z };
      });
    }
    return savedWire;
  });

  const code = typeof obj.code === 'string' ? obj.code : '';
  const result: ArduinoProjectFile = {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : undefined,
    components,
    wires,
    code,
  };
  if (typeof obj.codeMode === 'string' && VALID_CODE_MODES.has(obj.codeMode as CodeEditorMode)) {
    result.codeMode = obj.codeMode as CodeEditorMode;
  }
  if (obj.blocklyState === null) {
    result.blocklyState = null;
  } else if (
    obj.blocklyState &&
    typeof obj.blocklyState === 'object' &&
    !Array.isArray(obj.blocklyState)
  ) {
    result.blocklyState = obj.blocklyState as Record<string, unknown>;
  }
  return result;
}
