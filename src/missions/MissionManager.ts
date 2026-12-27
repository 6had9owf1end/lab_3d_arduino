import { solveCircuit } from '../physics/MnaSolver';
import type {
  DigitalPinMode,
  PhysicsComponent,
  PhysicsWire,
  SimulationState,
} from '../physics/types';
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

function buildAllDigitalState(high: boolean): {
  pinModes: Record<string, DigitalPinMode>;
  digitalStates: Record<string, boolean>;
} {
  const pinModes: Record<string, DigitalPinMode> = {};
  const digitalStates: Record<string, boolean> = {};
  for (let i = 2; i <= 13; i++) {
    const id = `pin_D${i}`;
    pinModes[id] = 'OUTPUT';
    digitalStates[id] = high;
  }
  return { pinModes, digitalStates };
}

function hasLitNeoPixel(pixels: ReadonlyArray<readonly [number, number, number]>): boolean {
  return pixels.some(([r, g, b]) => r + g + b > 0);
}

const COMPONENT_NAMES_RU: Record<string, string> = {
  led: 'светодиод (LED)',
  resistor: 'резистор',
  button: 'кнопка',
  buzzer: 'пищалка',
  potentiometer: 'потенциометр',
  ldr: 'фоторезистор (LDR)',
  rgb_led: 'RGB-светодиод',
  servo: 'сервопривод SG90',
  hcsr04: 'дальномер HC-SR04',
  ir_receiver: 'ИК-приёмник',
  ir_obstacle: 'ИК-датчик препятствий',
  lcd1602: 'дисплей LCD 1602',
  battery_9v: 'батарейка 9V',
  slide_switch: 'переключатель',
  dc_motor: 'DC-мотор',
  transistor_npn: 'NPN-транзистор',
  neopixel_8: 'лента NeoPixel 8',
};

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

  if (mission.objectiveType === 'traffic_light') {
    const highCfg = buildAllDigitalState(true);
    const lowCfg = buildAllDigitalState(false);
    const highRes = solveCircuit({
      powered: true,
      d13High: true,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
      pinModes: highCfg.pinModes,
      digitalStates: highCfg.digitalStates,
    });
    const lowRes = solveCircuit({
      powered: true,
      d13High: false,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
      pinModes: lowCfg.pinModes,
      digitalStates: lowCfg.digitalStates,
    });

    const controlledLeds = Object.values(highRes.leds).filter((highLed) => {
      const lowLed = lowRes.leds[highLed.id];
      return (
        isNormalLed(highLed.currentMa, highLed.status) &&
        lowLed !== undefined &&
        lowLed.status === 'OFF' &&
        lowLed.currentMa < 1.0
      );
    });

    const checklist: MissionChecklistItem[] = [
      { id: 'leds', label: 'Установлено 3 светодиода', done: leds.length >= 3 },
      { id: 'ress', label: 'Установлено 3 резистора (220 Ω)', done: resistors.length >= 3 },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !highRes.shortCircuit && !lowRes.shortCircuit && !hasBurned,
      },
      {
        id: 'ctrl',
        label: 'Все 3 LED управляются цифровыми пинами Arduino',
        done: controlledLeds.length >= 3,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Подключи 3 светодиода через 3 отдельных резистора 220 Ω к цифровым пинам (например, D11, D12, D13) и GND.',
    };
  }

  if (mission.objectiveType === 'ldr_nightlight') {
    const ldrs = snapshot.components.filter((c) => c.kind === 'ldr');
    const highCfg = buildAllDigitalState(true);
    const darkComps = snapshot.components.map((c) =>
      c.kind === 'ldr' ? { ...c, lightLevel: 0 } : c,
    );
    const brightComps = snapshot.components.map((c) =>
      c.kind === 'ldr' ? { ...c, lightLevel: 1 } : c,
    );
    const darkRes = solveCircuit({
      powered: true,
      d13High: true,
      components: darkComps,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
      pinModes: highCfg.pinModes,
      digitalStates: highCfg.digitalStates,
    });
    const brightRes = solveCircuit({
      powered: true,
      d13High: true,
      components: brightComps,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
      pinModes: highCfg.pinModes,
      digitalStates: highCfg.digitalStates,
    });

    let dividerResponsive = false;
    for (let i = 0; i <= 5; i++) {
      const aPin = `pin_A${i}`;
      const vDark = darkRes.pinVoltages[aPin] ?? 0;
      const vBright = brightRes.pinVoltages[aPin] ?? 0;
      if (Math.abs(vBright - vDark) >= 1.0) {
        dividerResponsive = true;
        break;
      }
    }
    const normalLeds = Object.values(darkRes.leds).filter((l) =>
      isNormalLed(l.currentMa, l.status),
    );

    const checklist: MissionChecklistItem[] = [
      { id: 'ldr', label: 'Установлен фоторезистор (LDR)', done: ldrs.length >= 1 },
      {
        id: 'parts',
        label: 'Установлены LED и 2 резистора (делитель + 220 Ω)',
        done: leds.length >= 1 && resistors.length >= 2,
      },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !darkRes.shortCircuit && !brightRes.shortCircuit && !hasBurned,
      },
      {
        id: 'divider',
        label: 'Делитель LDR подключён к A0–A5 и реагирует на свет',
        done: dividerResponsive,
      },
      {
        id: 'led',
        label: 'Светодиод подключён через резистор к цифровому пину',
        done: normalLeds.length >= 1,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Собери делитель 5V → LDR → A0 → резистор 10 кОм → GND и подключи LED через резистор 220 Ω к D13 и GND.',
    };
  }

  if (mission.objectiveType === 'servo_barrier') {
    const servos = snapshot.components.filter((c) => c.kind === 'servo');
    const res = solveCircuit({
      powered: true,
      d13High: false,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });
    const servoStates = Object.values(res.servos);
    const hasPowered = servoStates.some((s) => s.powered);
    const hasSignal = servoStates.some((s) => s.powered && Boolean(s.signalPinId));

    const checklist: MissionChecklistItem[] = [
      { id: 'servo', label: 'Установлен сервопривод SG90', done: servos.length >= 1 },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !res.shortCircuit && !hasBurned,
      },
      { id: 'pwr', label: 'Подано питание 5V и GND на сервопривод', done: hasPowered },
      { id: 'sig', label: 'Сигнальный пин (SIG) подключён к Arduino', done: hasSignal },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Подключи VCC сервопривода к 5V, GND к GND, а оранжевый SIG — к цифровому пину (например, D9).',
    };
  }

  if (mission.objectiveType === 'hcsr04_parktronic') {
    const hcsr04s = snapshot.components.filter((c) => c.kind === 'hcsr04');
    const buzzers = snapshot.components.filter((c) => c.kind === 'buzzer');
    const highCfg = buildAllDigitalState(true);
    const highRes = solveCircuit({
      powered: true,
      d13High: true,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
      pinModes: highCfg.pinModes,
      digitalStates: highCfg.digitalStates,
    });
    const sensorReady = Object.values(highRes.hcsr04s).some(
      (s) => s.powered && Boolean(s.trigPinId) && Boolean(s.echoPinId),
    );
    const alertReady =
      Object.values(highRes.buzzers).some((b) => b.active) ||
      Object.values(highRes.leds).some((l) => isNormalLed(l.currentMa, l.status));

    const checklist: MissionChecklistItem[] = [
      { id: 'sensor', label: 'Установлен дальномер HC-SR04', done: hcsr04s.length >= 1 },
      {
        id: 'alert',
        label: 'Установлена пищалка (или индикаторный LED)',
        done: buzzers.length >= 1 || leds.length >= 1,
      },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !highRes.shortCircuit && !hasBurned,
      },
      {
        id: 'wired',
        label: 'HC-SR04 запитан (5V/GND) и подключены TRIG + ECHO',
        done: sensorReady,
      },
      {
        id: 'out',
        label: 'Пищалка/LED подключены к цифровому пину',
        done: alertReady,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Подключи HC-SR04 (VCC→5V, GND→GND, TRIG→D9, ECHO→D10) и пищалку/LED к свободному цифровому пину.',
    };
  }

  if (mission.objectiveType === 'lcd_display') {
    const lcds = snapshot.components.filter((c) => c.kind === 'lcd1602');
    const res = solveCircuit({
      powered: true,
      d13High: false,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });
    const lcdStates = Object.values(res.lcds);
    const hasPowered = lcdStates.some((l) => l.powered);
    const hasI2c = lcdStates.some((l) => l.i2cConnected);
    const liveLcds = Object.values(simState.lcds ?? {});
    const hasText = liveLcds.some(
      (l) =>
        l.powered &&
        l.i2cConnected &&
        (l.lines[0].trim().length > 0 || l.lines[1].trim().length > 0),
    );

    const checklist: MissionChecklistItem[] = [
      { id: 'lcd', label: 'Установлен дисплей LCD 1602', done: lcds.length >= 1 },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !res.shortCircuit && !hasBurned,
      },
      { id: 'pwr', label: 'Подано питание 5V и GND на дисплей', done: hasPowered },
      {
        id: 'i2c',
        label: 'Подключена шина I2C: SDA → A4, SCL → A5',
        done: hasI2c,
      },
      {
        id: 'text',
        label: 'Запущен код и на экран выведен текст',
        done: hasText,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Подключи LCD 1602 (GND→GND, VCC→5V, SDA→A4, SCL→A5), открой «Код», выбери шаблон экрана и запусти его.',
    };
  }

  if (mission.objectiveType === 'neopixel_strip') {
    const strips = snapshot.components.filter((c) => c.kind === 'neopixel_8');
    const res = solveCircuit({
      powered: true,
      d13High: false,
      components: snapshot.components,
      wires: snapshot.wires,
      burnedIds: snapshot.burnedIds,
    });
    const stripStates = Object.values(res.neoPixels);
    const hasPowered = stripStates.some((n) => n.powered);
    const hasData = stripStates.some((n) => n.powered && Boolean(n.dataPinId));
    const liveStrips = Object.values(simState.neoPixels ?? {});
    const hasLit = liveStrips.some((n) => n.powered && hasLitNeoPixel(n.pixels));

    const checklist: MissionChecklistItem[] = [
      { id: 'np', label: 'Установлена лента NeoPixel 8', done: strips.length >= 1 },
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !res.shortCircuit && !hasBurned,
      },
      { id: 'pwr', label: 'Подано питание 5V и GND на ленту', done: hasPowered },
      {
        id: 'din',
        label: 'Сигнал DIN подключён к цифровому пину Arduino',
        done: hasData,
      },
      {
        id: 'lit',
        label: 'Запущен код и зажжён хотя бы 1 пиксель',
        done: hasLit,
      },
    ];
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed
        ? undefined
        : 'Подключи NeoPixel 8 (VCC→5V, GND→GND, DIN→D6) и запусти код с strip.setPixelColor(...) + strip.show().',
    };
  }

  if (mission.objectiveType === 'custom_circuit') {
    const req = mission.requirements ?? {};
    const checkRes = simState.running
      ? simState
      : solveCircuit({
          powered: true,
          d13High: simState.d13High,
          components: snapshot.components,
          wires: snapshot.wires,
          burnedIds: snapshot.burnedIds,
        });
    const checklist: MissionChecklistItem[] = [
      {
        id: 'safe',
        label: 'Нет КЗ и сгоревших деталей',
        done: !checkRes.shortCircuit && !hasBurned,
      },
    ];
    if (req.requiredComponents) {
      for (const [kind, minCount] of Object.entries(req.requiredComponents)) {
        if (!minCount || minCount <= 0) continue;
        const have = snapshot.components.filter((c) => c.kind === kind).length;
        const labelName = COMPONENT_NAMES_RU[kind] ?? kind;
        checklist.push({
          id: `comp_${kind}`,
          label: `Установлено: ${labelName} (${have}/${minCount})`,
          done: have >= minCount,
        });
      }
    }
    if (req.requirePowered) {
      for (const kind of req.requirePowered) {
        let poweredOk = false;
        if (kind === 'servo') poweredOk = Object.values(checkRes.servos ?? {}).some((s) => s.powered);
        else if (kind === 'hcsr04')
          poweredOk = Object.values(checkRes.hcsr04s ?? {}).some((s) => s.powered);
        else if (kind === 'ir_receiver')
          poweredOk = Object.values(checkRes.irReceivers ?? {}).some((s) => s.powered);
        else if (kind === 'ir_obstacle')
          poweredOk = Object.values(checkRes.irObstacles ?? {}).some((s) => s.powered);
        else if (kind === 'lcd1602')
          poweredOk = Object.values(checkRes.lcds ?? {}).some((s) => s.powered);
        else if (kind === 'neopixel_8')
          poweredOk = Object.values(checkRes.neoPixels ?? {}).some((s) => s.powered);
        checklist.push({
          id: `pwr_${kind}`,
          label: `Подано питание 5V/GND: ${COMPONENT_NAMES_RU[kind] ?? kind}`,
          done: poweredOk,
        });
      }
    }
    if (req.minNormalLeds && req.minNormalLeds > 0) {
      const normalCount = Object.values(checkRes.leds).filter((l) =>
        isNormalLed(l.currentMa, l.status),
      ).length;
      checklist.push({
        id: 'leds_normal',
        label: `Горят LED в норме (${normalCount}/${req.minNormalLeds})`,
        done: normalCount >= req.minNormalLeds,
      });
    }
    if (req.requireLcdText) {
      const hasText = Object.values(simState.lcds ?? {}).some(
        (l) =>
          l.powered &&
          l.i2cConnected &&
          (l.lines[0].trim().length > 0 || l.lines[1].trim().length > 0),
      );
      checklist.push({
        id: 'lcd_text',
        label: 'На экране LCD 1602 выведен текст',
        done: hasText,
      });
    }
    if (req.requireNeoPixelLit) {
      const hasLit = Object.values(simState.neoPixels ?? {}).some(
        (n) => n.powered && hasLitNeoPixel(n.pixels),
      );
      checklist.push({
        id: 'np_lit',
        label: 'На ленте NeoPixel 8 светится хотя бы 1 пиксель',
        done: hasLit,
      });
    }
    if (req.requireMotorSpinning) {
      const spinning = Object.values(checkRes.dcMotors ?? {}).some((m) => m.spinning);
      checklist.push({
        id: 'motor_spin',
        label: 'DC-мотор вращается',
        done: spinning,
      });
    }
    const passed = checklist.every((item) => item.done);
    return {
      passed,
      checklist,
      feedback: passed ? undefined : mission.hintLevel1,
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
  if (mission.objectiveType === 'traffic_light') {
    if (ledCount < 3) return `Диагностика: не хватает светодиодов для светофора (${ledCount}/3).`;
    if (resCount < 3) return `Диагностика: нужно 3 резистора по 220 Ω — по одному на каждый LED (${resCount}/3).`;
  } else if (mission.objectiveType === 'ldr_nightlight') {
    if (!snapshot.components.some((c) => c.kind === 'ldr')) {
      return 'Диагностика: добавь фоторезистор (LDR) на макетку.';
    }
    if (resCount < 2) return `Диагностика: нужно минимум 2 резистора — 10 кОм для делителя LDR и 220 Ω для LED (${resCount}/2).`;
    if (ledCount < 1) return 'Диагностика: добавь светодиод (LED) для ночника.';
  } else if (mission.objectiveType === 'servo_barrier') {
    if (!snapshot.components.some((c) => c.kind === 'servo')) {
      return 'Диагностика: добавь сервопривод SG90 на сцену.';
    }
    const servo = Object.values(simState.servos ?? {})[0];
    if (servo && !servo.powered) return 'Диагностика: сервопривод не запитан — подключи VCC к 5V и GND к GND.';
    if (servo && !servo.signalPinId) return 'Диагностика: подключи оранжевый провод SIG сервопривода к цифровому пину (например, D9).';
  } else if (mission.objectiveType === 'hcsr04_parktronic') {
    if (!snapshot.components.some((c) => c.kind === 'hcsr04')) {
      return 'Диагностика: добавь ультразвуковой дальномер HC-SR04.';
    }
    const sensor = Object.values(simState.hcsr04s ?? {})[0];
    if (sensor && !sensor.powered) return 'Диагностика: подключи питание HC-SR04: VCC к 5V и GND к GND.';
    if (sensor && (!sensor.trigPinId || !sensor.echoPinId)) {
      return 'Диагностика: подключи оба сигнальных пина HC-SR04 — TRIG и ECHO — к цифровым пинам Arduino.';
    }
  } else if (mission.objectiveType === 'lcd_display') {
    if (!snapshot.components.some((c) => c.kind === 'lcd1602')) {
      return 'Диагностика: добавь дисплей LCD 1602 на макетку.';
    }
    const lcd = Object.values(simState.lcds ?? {})[0];
    if (lcd && !lcd.powered) return 'Диагностика: подключи питание дисплея: VCC к 5V и GND к GND.';
    if (lcd && !lcd.i2cConnected) return 'Диагностика: подключи I2C-шину: SDA → A4, SCL → A5.';
  } else if (mission.objectiveType === 'neopixel_strip') {
    if (!snapshot.components.some((c) => c.kind === 'neopixel_8')) {
      return 'Диагностика: добавь планку NeoPixel 8.';
    }
    const strip = Object.values(simState.neoPixels ?? {})[0];
    if (strip && !strip.powered) return 'Диагностика: подключи питание NeoPixel: VCC к 5V и GND к GND.';
    if (strip && !strip.dataPinId) return 'Диагностика: подключи пин DIN к цифровому пину (например, D6).';
  } else if (mission.objectiveType === 'custom_circuit') {
    if (!simState.running) {
      return 'Диагностика: нажми «Старт», чтобы подать питание на схему.';
    }
    return `Диагностика: ${mission.hintLevel1}`;
  } else if (mission.objectiveType === 'two_lights') {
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
      requirements: mission.requirements
        ? {
            ...mission.requirements,
            requiredComponents: mission.requirements.requiredComponents
              ? { ...mission.requirements.requiredComponents }
              : undefined,
            requirePowered: mission.requirements.requirePowered
              ? [...mission.requirements.requirePowered]
              : undefined,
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
