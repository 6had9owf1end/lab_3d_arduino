import type {
  ArduinoProjectFile,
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
]);
const VALID_WIRE_COLORS = new Set<WireColorId>(['red', 'black', 'blue', 'green', 'yellow']);
const VALID_LED_COLORS = new Set<LedColorId>(['red', 'yellow', 'green']);

/** Pure JSON serializer / validator for saving & loading Arduino 3D projects. */
export function serializeProject(snapshot: WorkbenchSnapshot, code: string): string {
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
    })),
    wires: snapshot.wires.map((w) => ({
      fromPinId: w.fromPinId,
      toPinId: w.toPinId,
      color: w.color,
    })),
    code,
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
    return { fromPinId: w.fromPinId, toPinId: w.toPinId, color };
  });

  const code = typeof obj.code === 'string' ? obj.code : '';
  return {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : undefined,
    components,
    wires,
    code,
  };
}
