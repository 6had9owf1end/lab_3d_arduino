import type { ArduinoProjectFile, PortalMission } from '../types/models';

export const FREE_LAB_ID = 'free_lab';

export const EMPTY_PROJECT: ArduinoProjectFile = {
  version: 1,
  components: [],
  wires: [],
  code: 'void setup() {\n  // Инициализация пинов\n}\n\nvoid loop() {\n  // Основной цикл\n}\n',
};

export const MISSIONS: PortalMission[] = [
  {
    id: 'mission_1',
    index: 1,
    icon: '💡',
    difficulty: 'Старт',
    durationMin: 10,
    config: {
      id: 'mission_1',
      index: 1,
      title: 'Первый маяк (5V)',
      description:
        'Подключи светодиод (LED) через резистор 220 Ω к пину 5V и GND, чтобы он безопасно светился.',
      objectiveType: 'beacon_5v',
      allowedComponents: ['led', 'resistor'],
      allowedResistors: [220, 10000],
      hintLevel1:
        'Проверь, идёт ли ток от плюса (5V) через резистор 220 Ω к длинной ножке LED (аноду), а от короткой (катода) — к GND.',
      hintHighlightPins: [
        'pin_5V',
        'pin_GND_1',
        'hole_A5',
        'hole_B5',
        'hole_C5',
        'hole_D5',
        'hole_E5',
      ],
      victoryText:
        'Отлично! Первый светодиод горит стабильно и безопасно (~13.3 мА) — резистор ограничил ток как надо.',
    },
  },
  {
    id: 'mission_2',
    index: 2,
    icon: '⚡',
    difficulty: 'Базовый',
    durationMin: 12,
    config: {
      id: 'mission_2',
      index: 2,
      title: 'Управляемый сигнал (D13)',
      description:
        'Подключи LED и резистор 220 Ω к пину D13 и GND: при D13 = HIGH диод должен гореть, при D13 = LOW — гаснуть.',
      objectiveType: 'd13_signal',
      allowedComponents: ['led', 'resistor'],
      allowedResistors: [220, 330, 10000],
      hintLevel1:
        'Схема такая же, как в миссии 1, но провод питания подключи не к 5V, а к управляемому пину D13. Проверь переключателем D13: HIGH / LOW.',
      hintHighlightPins: [
        'pin_D13',
        'pin_GND_1',
        'hole_A10',
        'hole_B10',
        'hole_C10',
        'hole_D10',
        'hole_E10',
      ],
      victoryText:
        'Супер! Теперь ты можешь программно включать и выключать светодиод через цифровой выход D13.',
    },
  },
  {
    id: 'mission_3',
    index: 3,
    icon: '🩺',
    difficulty: 'Практика',
    durationMin: 15,
    config: {
      id: 'mission_3',
      index: 3,
      title: 'Доктор схем 3D',
      description:
        'На столе уже собрана сломанная схема: найди причину перегрева/сгорания светодиода, добавь резистор 220 Ω последовательно и запусти схему безопасно.',
      objectiveType: 'doctor_fix',
      allowedComponents: ['resistor'],
      allowedResistors: [220, 330, 1000],
      hintLevel1:
        'Посмотри на провод от D13 к светодиоду: есть ли на пути ограничивающий резистор? Удали прямой провод D13 → A10 и поставь резистор 220 Ω между D13 и анодом LED.',
      hintHighlightPins: [
        'pin_D13',
        'hole_A10',
        'hole_B10',
        'hole_C10',
        'hole_E10',
        'hole_D6',
      ],
      preset: {
        components: [
          {
            kind: 'led',
            pinA: 'hole_D10',
            pinB: 'hole_D11',
            rotationDeg: 0,
          },
        ],
        wires: [
          {
            fromPinId: 'pin_D13',
            toPinId: 'hole_A10',
            color: 'red',
          },
          {
            fromPinId: 'hole_A11',
            toPinId: 'pin_GND_1',
            color: 'black',
          },
        ],
        initialD13High: true,
      },
      victoryText:
        'Пациент спасён! Ты нашёл отсутствие токоограничивающего резистора и вернул ток в безопасный диапазон.',
    },
  },
  {
    id: 'mission_4',
    index: 4,
    icon: '🔥',
    difficulty: 'Практика',
    durationMin: 20,
    config: {
      id: 'mission_4',
      index: 4,
      title: 'Два огня',
      description:
        'Собери на макетке 2 светодиода — оба должны гореть в статусе NORMAL, и у каждого должен быть свой резистор 220 Ω.',
      objectiveType: 'two_lights',
      allowedComponents: ['led', 'resistor'],
      hintLevel1:
        'Проведи питание 5V и GND на верхнюю или нижнюю шину питания макетки, а затем собери две независимые ветки: каждая со своим резистором 220 Ω и светодиодом.',
      hintHighlightPins: ['pin_5V', 'pin_GND_1', 'rail_TP_1', 'rail_TN_1'],
      victoryText:
        'Блестяще! Обе ветки работают параллельно со своими резисторами — яркость ровная и перегрева нет.',
    },
  },
  {
    id: 'mission_5',
    index: 5,
    icon: '🚦',
    difficulty: 'Практика',
    durationMin: 20,
    config: {
      id: 'mission_5',
      index: 5,
      title: 'Светофор (D11–D13)',
      description:
        'Собери светофор из 3 светодиодов (красный, жёлтый, зелёный): каждый через свой резистор 220 Ω к цифровым пинам Arduino.',
      objectiveType: 'traffic_light',
      allowedComponents: ['led', 'resistor'],
      allowedResistors: [220, 330],
      hintLevel1:
        'Подключи 3 светодиода через 3 отдельных резистора 220 Ω к пинам D11, D12 и D13, а их короткие ножки (катоды) — к общей шине GND.',
      hintHighlightPins: ['pin_D11', 'pin_D12', 'pin_D13', 'pin_GND_1'],
      victoryText:
        'Отлично! Светофор готов — теперь можно открыть вкладку «Код», выбрать шаблон «Светофор» и запустить переключение сигналов.',
    },
  },
  {
    id: 'mission_6',
    index: 6,
    icon: '🌙',
    difficulty: 'Практика',
    durationMin: 25,
    config: {
      id: 'mission_6',
      index: 6,
      title: 'Ночник на LDR',
      description:
        'Собери делитель напряжения на фоторезисторе (LDR) и резисторе 10 кОм, подключи сигнал к A0–A5 и добавь светодиод через 220 Ω к цифровому пину.',
      objectiveType: 'ldr_nightlight',
      allowedComponents: ['ldr', 'led', 'resistor'],
      allowedResistors: [220, 1000, 10000],
      hintLevel1:
        'Соедини 5V → LDR → узел на пин A0 → резистор 10 кОм → GND. Отдельной веткой подключи LED через резистор 220 Ω к D13 и GND.',
      hintHighlightPins: ['pin_5V', 'pin_A0', 'pin_D13', 'pin_GND_1'],
      victoryText:
        'Супер! Делитель напряжения реагирует на освещённость — открой шаблон «Ночник (LDR + Serial)» и покрути ползунок День/Ночь.',
    },
  },
  {
    id: 'mission_7',
    index: 7,
    icon: '🚧',
    difficulty: 'Практика',
    durationMin: 25,
    config: {
      id: 'mission_7',
      index: 7,
      title: 'Шлагбаум на серво (SG90)',
      description:
        'Подключи сервопривод SG90 к Arduino Uno: питание 5V и GND плюс сигнальный провод (SIG) к цифровому пину.',
      objectiveType: 'servo_barrier',
      allowedComponents: ['servo', 'hcsr04', 'button'],
      hintLevel1:
        'У SG90 три контакта: коричневый/GND → GND, красный/VCC → 5V, оранжевый/SIG → D9 (или другой цифровой пин).',
      hintHighlightPins: ['pin_5V', 'pin_GND_1', 'pin_D9'],
      victoryText:
        'Готово! Сервопривод запитан и ждёт команд Servo.write(0..180) из кода или Blockly.',
    },
  },
  {
    id: 'mission_8',
    index: 8,
    icon: '📡',
    difficulty: 'Продвинутый',
    durationMin: 30,
    config: {
      id: 'mission_8',
      index: 8,
      title: 'Парктроник (HC-SR04)',
      description:
        'Подключи ультразвуковой дальномер HC-SR04 (VCC, GND, TRIG, ECHO) и добавь пищалку или LED на цифровой пин для звукового/светового сигнала.',
      objectiveType: 'hcsr04_parktronic',
      allowedComponents: ['hcsr04', 'buzzer', 'led', 'resistor'],
      allowedResistors: [220, 330],
      hintLevel1:
        'Подключи HC-SR04: VCC → 5V, GND → GND, TRIG → D9, ECHO → D10. Пищалку (+ к D8, − к GND) или LED через 220 Ω.',
      hintHighlightPins: ['pin_5V', 'pin_GND_1', 'pin_D9', 'pin_D10', 'pin_D8'],
      victoryText:
        'Отличная сборка! Парктроник готов к измерению дистанции через pulseIn(echoPin, HIGH).',
    },
  },
  {
    id: 'mission_9',
    index: 9,
    icon: '🖥️',
    difficulty: 'Продвинутый',
    durationMin: 25,
    config: {
      id: 'mission_9',
      index: 9,
      title: 'Умный экран (LCD 1602)',
      description:
        'Подключи дисплей LCD 1602 по шине I2C (5V, GND, SDA → A4, SCL → A5) и выведи на него свой первый текст из кода.',
      objectiveType: 'lcd_display',
      allowedComponents: ['lcd1602', 'potentiometer', 'hcsr04'],
      hintLevel1:
        'Подключи 4 пина дисплея: GND → GND, VCC → 5V, SDA → A4, SCL → A5. Затем открой «Код», выбери шаблон «Умный экран (LCD 1602)» и нажми «Запустить код».',
      hintHighlightPins: ['pin_5V', 'pin_GND_1', 'pin_A4', 'pin_A5'],
      victoryText:
        'Класс! I2C-экран работает и отображает данные прямо в 3D-сцене.',
    },
  },
  {
    id: 'mission_10',
    index: 10,
    icon: '🌈',
    difficulty: 'Продвинутый',
    durationMin: 25,
    config: {
      id: 'mission_10',
      index: 10,
      title: 'Световая лента (NeoPixel 8)',
      description:
        'Подключи адресную планку NeoPixel 8 (5V, GND, DIN → D6) и зажги хотя бы один светодиод с помощью strip.setPixelColor() и strip.show().',
      objectiveType: 'neopixel_strip',
      allowedComponents: ['neopixel_8', 'button', 'potentiometer'],
      hintLevel1:
        'Соедини VCC → 5V, GND → GND, DIN → D6. В редакторе кода вызови strip.begin(), strip.setPixelColor(0, 255, 0, 128) и strip.show().',
      hintHighlightPins: ['pin_5V', 'pin_GND_1', 'pin_D6'],
      victoryText:
        'Яркая победа! Ты подключил и программно зажёг адресную светодиодную ленту WS2812B.',
    },
  },
];

export function findMissionById(id: string): PortalMission | undefined {
  return MISSIONS.find((m) => m.id === id);
}
