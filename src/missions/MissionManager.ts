import { solveCircuit } from '../physics/MnaSolver';
import type { PhysicsComponent, PhysicsWire, SimulationState } from '../physics/types';
import missionsData from './missions.json';
import type {
  AppMode,
  MissionChecklistItem,
  MissionConfig,
  MissionEvaluation,
  MissionHintState,
} from './types';

export interface CircuitSnapshot {
  components: readonly PhysicsComponent[];
  wires: readonly PhysicsWire[];
  burnedIds: ReadonlySet<string>;
}

const MISSIONS: readonly MissionConfig[] = missionsData as MissionConfig[];

function isNormalLed(currentMa: number, status: string): boolean {
  return status === 'NORMAL' && currentMa >= 5 && currentMa <= 25;
}

/** Pure headless mission evaluation and 3-level hints — zero Three.js imports. */
export function evaluateMission(
  mission: MissionConfig,
  simState: SimulationState,
  snapshot: CircuitSnapshot,
): MissionEvaluation {
  const leds = snapshot.components.filter((c) => c.kind === 'led');
  const resistors = snapshot.components.filter((c) => c.kind === 'resistor');
  const hasBurned = snapshot.burnedIds.size > 0;

  if (mission.objectiveType === 'beacon_5v') {
    const poweredOn = solveCircuit({
      powered: true,
      d13High: false, // Must work from constant 5V/3V3, not only D13 HIGH
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });
    const normalLeds = Object.values(poweredOn.leds).filter((l) =>
      isNormalLed(l.currentMa, l.status),
    );
    const checklist: MissionChecklistItem[] = [
      { id: 'res', label: 'Установлен резистор 220 Ω', done: resistors.length >= 1 },
      { id: 'led', label: 'Установлен светодиод (LED)', done: leds.length >= 1 },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !simState.shortCircuit && !poweredOn.shortCircuit && !hasBurned,
      },
      {
        id: 'glow',
        label: '1 LED горит от 5V (5–25 мА)',
        done: normalLeds.length >= 1,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Собери цепочку 5V → резистор 220 Ω → анод LED → катод LED → GND и запусти симуляцию.',
    };
  }

  if (mission.objectiveType === 'd13_signal') {
    const highRes = solveCircuit({
      powered: true,
      d13High: true,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });
    const lowRes = solveCircuit({
      powered: true,
      d13High: false,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });

    const controlledNormal = Object.values(highRes.leds).some((highLed) => {
      const lowLed = lowRes.leds[highLed.id];
      return (
        isNormalLed(highLed.currentMa, highLed.status) &&
        lowLed !== undefined &&
        lowLed.status === 'OFF' &&
        lowLed.currentMa < 1.0
      );
    });

    const checklist: MissionChecklistItem[] = [
      { id: 'res', label: 'Установлен резистор 220 Ω', done: resistors.length >= 1 },
      { id: 'led', label: 'Установлен светодиод (LED)', done: leds.length >= 1 },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !highRes.shortCircuit && !lowRes.shortCircuit && !hasBurned,
      },
      {
        id: 'high',
        label: 'При D13 = HIGH диод горит (NORMAL)',
        done: Object.values(highRes.leds).some((l) => isNormalLed(l.currentMa, l.status)),
      },
      {
        id: 'low',
        label: 'При D13 = LOW диод гаснет (OFF)',
        done: controlledNormal,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Подключи питание светодиода именно к пину D13 (а не к 5V), чтобы он слушался переключателя HIGH / LOW.',
    };
  }

  if (mission.objectiveType === 'doctor_fix') {
    const checkRes = solveCircuit({
      powered: true,
      d13High: true,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });
    const normalLeds = Object.values(checkRes.leds).filter((l) =>
      isNormalLed(l.currentMa, l.status),
    );
    const hasOverheat = Object.values(checkRes.leds).some(
      (l) => l.status === 'OVERHEAT' || l.currentMa > 25,
    );

    const checklist: MissionChecklistItem[] = [
      { id: 'res', label: 'Добавлен резистор 220 Ω', done: resistors.length >= 1 },
      {
        id: 'repaired',
        label: 'Нет сгоревших деталей и КЗ',
        done: !checkRes.shortCircuit && !hasBurned,
      },
      {
        id: 'safe',
        label: 'Нет перегрева (ток ≤ 25 мА)',
        done: !hasOverheat && leds.length >= 1,
      },
      {
        id: 'glow',
        label: 'LED безопасно светится (NORMAL)',
        done: normalLeds.length >= 1,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Разорви прямой путь D13 → LED и поставь резистор 220 Ω последовательно. Если диод уже сгорел — нажми «Заменить сгоревшие детали».',
    };
  }

  // Mission 4: two_lights
  const activeState = simState.running
    ? simState
    : solveCircuit({
        powered: true,
        d13High: simState.d13High,
        components: snapshot.components,
        wires: snapshot.wires,
        burnedIds: snapshot.burnedIds,
      });

  const normalLeds = Object.values(activeState.leds).filter((l) =>
    isNormalLed(l.currentMa, l.status),
  );
  const activeResistors = Object.values(activeState.resistors).filter(
    (r) => !r.selfShorted && r.currentMa >= 4.0,
  );

  const checklist: MissionChecklistItem[] = [
    { id: 'leds', label: 'Установлено 2 светодиода', done: leds.length >= 2 },
    { id: 'ress', label: 'Установлено 2 резистора (220 Ω)', done: resistors.length >= 2 },
    {
      id: 'safe',
      label: 'Нет КЗ и сгоревших деталей',
      done: !activeState.shortCircuit && !hasBurned,
    },
    {
      id: 'indep',
      label: 'Оба резистора под нагрузкой (свой на каждый LED)',
      done: activeResistors.length >= 2,
    },
    {
      id: 'glow2',
      label: 'Оба светодиода горят (NORMAL, 5–25 мА)',
      done: normalLeds.length >= 2,
    },
  ];
  const passed = checklist.every((item) => item.done);
  return {
    passed,
    checklist,
    feedback: passed
      ? undefined
      : 'Собери две параллельные ветки от 5V к GND: у каждого из 2 светодиодов должен быть свой отдельный резистор 220 Ω.',
  };
}

export function buildDiagnosticHint(
  mission: MissionConfig,
  simState: SimulationState,
  snapshot: CircuitSnapshot,
): string {
  if (simState.shortCircuit) {
    return 'Диагностика: обнаружено короткое замыкание! Плюсовой пин (5V / 3V3 / D13) напрямую соединён с GND — убери лишний провод.';
  }
  if (snapshot.burnedIds.size > 0) {
    return 'Диагностика: светодиод сгорел из-за тока > 40 мА. Поставь резистор 220 Ω и нажми «Заменить сгоревшие детали».';
  }

  const ledStates = Object.values(simState.leds);
  if (ledStates.some((l) => l.status === 'OVERHEAT')) {
    return 'Диагностика: ток слишком большой (перегрев LED)! Добавь резистор 220 Ω последовательно со светодиодом.';
  }
  if (ledStates.some((l) => l.reversedPolarity)) {
    return 'Диагностика: перепутана полярность светодиода! Удали его и поставь с поворотом R (длинная ножка — к плюсу).';
  }
  if (ledStates.some((l) => l.selfShorted)) {
    return 'Диагностика: обе ножки светодиода стоят в одном полустолбце макетки — ток обходит его. Поверни деталь (R) или переставь через канавку.';
  }
  if (Object.values(simState.resistors).some((r) => r.selfShorted)) {
    return 'Диагностика: обе ножки резистора попали в один полустолбец — он закорочен сам на себя. Поверни его горизонтально (R).';
  }

  const ledCount = snapshot.components.filter((c) => c.kind === 'led').length;
  const resCount = snapshot.components.filter((c) => c.kind === 'resistor').length;
  if (mission.objectiveType === 'two_lights') {
    if (ledCount < 2) return `Диагностика: не хватает светодиодов (${ledCount}/2).`;
    if (resCount < 2) return `Диагностика: нужно 2 резистора по 220 Ω — по одному на каждый LED (${resCount}/2).`;
  } else {
    if (ledCount < 1) return 'Диагностика: на макетке пока нет светодиода (LED).';
    if (resCount < 1) return 'Диагностика: в схеме не хватает резистора 220 Ω для ограничения тока.';
  }

  if (!simState.running) {
    return 'Диагностика: нажми «⚡ Запустить симуляцию», чтобы подать питание на схему.';
  }
  if (mission.objectiveType === 'd13_signal' && !simState.d13High) {
    return 'Диагностика: пин D13 сейчас LOW (0 В). Переключи кнопку «D13: HIGH (5V)», чтобы проверить свечение.';
  }

  return 'Диагностика: цепь пока разомкнута. Проверь, что все соединения попадают в нужные полустолбцы (A–E или F–J) и доходят до GND.';
}

export class MissionManager {
  private missions: MissionConfig[] = [...MISSIONS];
  private mode: AppMode = 'mission';
  private currentIndex = 0;
  private readonly completedIds = new Set<string>();
  private hintLevel: 0 | 1 | 2 | 3 = 0;

  getAllMissions(): readonly MissionConfig[] {
    return this.missions;
  }

  getMode(): AppMode {
    return this.mode;
  }

  setMode(mode: AppMode): void {
    this.mode = mode;
    this.hintLevel = 0;
  }

  loadExternalMission(mission: MissionConfig): void {
    const normalized: MissionConfig = {
      ...mission,
      index: typeof mission.index === 'number' && Number.isFinite(mission.index) ? mission.index : 1,
      description: mission.description ?? '',
      allowedComponents: [...mission.allowedComponents],
      allowedResistors: mission.allowedResistors ? [...mission.allowedResistors] : undefined,
      hintLevel1: mission.hintLevel1 ?? 'Проверь соединения на макетной плате.',
      hintHighlightPins: Array.isArray(mission.hintHighlightPins)
        ? [...mission.hintHighlightPins]
        : [],
      preset: mission.preset
        ? {
            components: mission.preset.components.map((c) => ({ ...c })),
            wires: mission.preset.wires.map((w) => ({ ...w })),
            initialD13High: mission.preset.initialD13High,
          }
        : undefined,
      victoryText: mission.victoryText ?? 'Отлично! Миссия выполнена.',
    };
    this.missions = [normalized];
    this.currentIndex = 0;
    this.mode = 'mission';
    this.hintLevel = 0;
  }

  getCurrentIndex(): number {
    return this.currentIndex;
  }

  getCurrentMission(): MissionConfig {
    return this.missions[this.currentIndex];
  }

  isCompleted(missionId: string): boolean {
    return this.completedIds.has(missionId);
  }

  getCompletedIds(): ReadonlySet<string> {
    return this.completedIds;
  }

  hasNextMission(): boolean {
    return this.currentIndex < this.missions.length - 1;
  }

  selectMission(index: number): MissionConfig {
    const safe = Math.min(Math.max(index, 0), this.missions.length - 1);
    this.currentIndex = safe;
    this.hintLevel = 0;
    return this.missions[safe];
  }

  nextMission(): MissionConfig | null {
    if (!this.hasNextMission()) return null;
    this.currentIndex++;
    this.hintLevel = 0;
    return this.missions[this.currentIndex];
  }

  resetHint(): void {
    this.hintLevel = 0;
  }

  getHintLevel(): 0 | 1 | 2 | 3 {
    return this.hintLevel;
  }

  getHintState(simState: SimulationState, snapshot: CircuitSnapshot): MissionHintState {
    const mission = this.getCurrentMission();
    if (this.hintLevel === 0) {
      return { level: 0, text: '', highlightPinIds: [] };
    }
    if (this.hintLevel === 1) {
      return { level: 1, text: mission.hintLevel1, highlightPinIds: [] };
    }
    const diag = buildDiagnosticHint(mission, simState, snapshot);
    if (this.hintLevel === 2) {
      return { level: 2, text: diag, highlightPinIds: [] };
    }
    return {
      level: 3,
      text: `${diag} Нужные пины подсвечены жёлтыми кольцами на 3D-макетке!`,
      highlightPinIds: [...mission.hintHighlightPins],
    };
  }

  advanceHint(simState: SimulationState, snapshot: CircuitSnapshot): MissionHintState {
    this.hintLevel = this.hintLevel >= 3 ? 1 : ((this.hintLevel + 1) as 1 | 2 | 3);
    return this.getHintState(simState, snapshot);
  }

  evaluateCurrent(
    simState: SimulationState,
    snapshot: CircuitSnapshot,
    markCompleted = false,
  ): MissionEvaluation {
    const mission = this.getCurrentMission();
    const evaluation = evaluateMission(mission, simState, snapshot);
    if (markCompleted && evaluation.passed) {
      this.completedIds.add(mission.id);
    }
    return evaluation;
  }
}
