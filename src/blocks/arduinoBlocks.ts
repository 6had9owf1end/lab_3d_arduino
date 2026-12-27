import * as Blockly from 'blockly/core';
import 'blockly/blocks';

/**
 * Custom Arduino Blockly block definitions & Russian toolbox.
 * Pure headless — works in both browser and Node.js without a DOM. Zero Three.js imports.
 */

export const DIGITAL_PIN_OPTIONS: Array<[string, string]> = Array.from(
  { length: 14 },
  (_, i) => [String(i), String(i)],
);

export const PWM_PIN_OPTIONS: Array<[string, string]> = ['3', '5', '6', '9', '10', '11'].map(
  (p) => [p, p],
);

export const ANALOG_PIN_OPTIONS: Array<[string, string]> = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map(
  (p) => [p, p],
);

const STATE_OPTIONS: Array<[string, string]> = [
  ['HIGH (5 В)', 'HIGH'],
  ['LOW (0 В)', 'LOW'],
];

const DELAY_UNIT_OPTIONS: Array<[string, string]> = [
  ['мс', 'ms'],
  ['сек', 's'],
];

const LCD_ROW_OPTIONS: Array<[string, string]> = [
  ['0', '0'],
  ['1', '1'],
];

let registered = false;

export function registerArduinoBlocks(): void {
  if (registered) return;
  registered = true;

  Blockly.common.defineBlocksWithJsonArray([
    // ---------- Вывод (Output, #2563eb) ----------
    {
      type: 'arduino_digital_write',
      message0: 'Назначить пин %1 на %2',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        { type: 'field_dropdown', name: 'STATE', options: STATE_OPTIONS },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Устанавливает цифровой пин Arduino в HIGH (5 В) или LOW (0 В).',
    },
    {
      type: 'arduino_analog_write',
      message0: 'ШИМ (analogWrite) пин %1 значение %2',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: PWM_PIN_OPTIONS },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Задаёт ШИМ-сигнал (0..255) на PWM-пине (3, 5, 6, 9, 10, 11).',
    },
    {
      type: 'arduino_tone',
      message0: 'Звук (tone) пин %1 частота %2 Гц длит. %3 мс',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        { type: 'input_value', name: 'FREQ', check: 'Number' },
        { type: 'input_value', name: 'DURATION', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Воспроизводит тон заданной частоты (Гц) на пьезопищалке.',
    },
    {
      type: 'arduino_no_tone',
      message0: 'Выключить звук (noTone) пин %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS }],
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Останавливает звук на указанном пине.',
    },
    {
      type: 'arduino_servo_write',
      message0: 'Повернуть серво на пине %1 на угол %2 °',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        { type: 'input_value', name: 'ANGLE', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Поворачивает сервопривод SG90 на угол от 0 до 180 градусов.',
    },
    {
      type: 'arduino_lcd_print',
      message0: 'LCD 1602: строка %1 столбец %2 печать %3',
      args0: [
        { type: 'field_dropdown', name: 'ROW', options: LCD_ROW_OPTIONS },
        { type: 'input_value', name: 'COL', check: 'Number' },
        { type: 'input_value', name: 'TEXT' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Выводит текст или число на дисплей LCD 1602 (I2C, адрес 0x27).',
    },
    {
      type: 'arduino_lcd_clear',
      message0: 'LCD 1602: очистить экран',
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Очищает обе строки дисплея LCD 1602.',
    },
    {
      type: 'arduino_serial_println',
      message0: 'Монитор порта (Serial.println) %1',
      args0: [{ type: 'input_value', name: 'VALUE' }],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: '#2563eb',
      tooltip: 'Отправляет текст или число в Монитор порта (9600 бод).',
    },

    // ---------- Ввод (Input, #7c3aed) ----------
    {
      type: 'arduino_digital_read',
      message0: 'Цифровой пин %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS }],
      output: 'Number',
      colour: '#7c3aed',
      tooltip: 'Читает цифровой уровень (0 или 1) с пина Arduino.',
    },
    {
      type: 'arduino_analog_read',
      message0: 'Аналоговый пин %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: ANALOG_PIN_OPTIONS }],
      output: 'Number',
      colour: '#7c3aed',
      tooltip: 'Читает аналоговый сигнал (0..1023) с пина A0..A5.',
    },
    {
      type: 'arduino_hcsr04_distance',
      message0: 'Дистанция HC-SR04 (см) Trig %1 Echo %2',
      args0: [
        { type: 'field_dropdown', name: 'TRIG', options: DIGITAL_PIN_OPTIONS },
        { type: 'field_dropdown', name: 'ECHO', options: DIGITAL_PIN_OPTIONS },
      ],
      output: 'Number',
      colour: '#7c3aed',
      tooltip: 'Измеряет расстояние в сантиметрах с помощью датчика HC-SR04.',
    },
    {
      type: 'arduino_ir_read',
      message0: 'Код кнопки ИК-пульта на пине %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS }],
      output: 'Number',
      colour: '#7c3aed',
      tooltip: 'Возвращает код последней нажатой кнопки ИК-пульта (0, если нет нажатия).',
    },

    // ---------- Управление (Control, #d97706) ----------
    {
      type: 'arduino_setup_loop',
      message0: 'При запуске (setup) %1 %2 Всегда (loop) %3 %4',
      args0: [
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'SETUP' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'LOOP' },
      ],
      colour: '#d97706',
      tooltip: 'Главная структура программы Arduino: setup() выполняется один раз, loop() — бесконечно.',
    },
    {
      type: 'arduino_delay',
      message0: 'Ждать %1 %2',
      args0: [
        { type: 'input_value', name: 'TIME', check: 'Number' },
        { type: 'field_dropdown', name: 'UNIT', options: DELAY_UNIT_OPTIONS },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: '#d97706',
      tooltip: 'Приостанавливает выполнение программы на заданное время.',
    },

    // ---------- Математика (Math, #059669) ----------
    {
      type: 'arduino_map',
      message0: 'map %1 из %2 .. %3 в %4 .. %5',
      args0: [
        { type: 'input_value', name: 'VALUE', check: 'Number' },
        { type: 'input_value', name: 'IN_MIN', check: 'Number' },
        { type: 'input_value', name: 'IN_MAX', check: 'Number' },
        { type: 'input_value', name: 'OUT_MIN', check: 'Number' },
        { type: 'input_value', name: 'OUT_MAX', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      colour: '#059669',
      tooltip: 'Масштабирует число из одного диапазона в другой (функция Arduino map).',
    },
  ]);
}

function numShadow(num: number): Record<string, unknown> {
  return {
    shadow: {
      type: 'math_number',
      fields: { NUM: num },
    },
  };
}

function textShadow(text: string): Record<string, unknown> {
  return {
    shadow: {
      type: 'text',
      fields: { TEXT: text },
    },
  };
}

export const ARDUINO_TOOLBOX = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: 'Вывод',
      colour: '#2563eb',
      contents: [
        { kind: 'block', type: 'arduino_digital_write', fields: { PIN: '13', STATE: 'HIGH' } },
        {
          kind: 'block',
          type: 'arduino_analog_write',
          fields: { PIN: '9' },
          inputs: { VALUE: numShadow(128) },
        },
        {
          kind: 'block',
          type: 'arduino_tone',
          fields: { PIN: '8' },
          inputs: { FREQ: numShadow(440), DURATION: numShadow(500) },
        },
        { kind: 'block', type: 'arduino_no_tone', fields: { PIN: '8' } },
        {
          kind: 'block',
          type: 'arduino_servo_write',
          fields: { PIN: '9' },
          inputs: { ANGLE: numShadow(90) },
        },
        {
          kind: 'block',
          type: 'arduino_lcd_print',
          fields: { ROW: '0' },
          inputs: { COL: numShadow(0), TEXT: textShadow('Привет!') },
        },
        { kind: 'block', type: 'arduino_lcd_clear' },
        {
          kind: 'block',
          type: 'arduino_serial_println',
          inputs: { VALUE: textShadow('Привет!') },
        },
      ],
    },
    {
      kind: 'category',
      name: 'Ввод',
      colour: '#7c3aed',
      contents: [
        { kind: 'block', type: 'arduino_digital_read', fields: { PIN: '2' } },
        { kind: 'block', type: 'arduino_analog_read', fields: { PIN: 'A0' } },
        {
          kind: 'block',
          type: 'arduino_hcsr04_distance',
          fields: { TRIG: '7', ECHO: '6' },
        },
        { kind: 'block', type: 'arduino_ir_read', fields: { PIN: '2' } },
      ],
    },
    {
      kind: 'category',
      name: 'Управление',
      colour: '#d97706',
      contents: [
        { kind: 'block', type: 'arduino_setup_loop' },
        {
          kind: 'block',
          type: 'arduino_delay',
          fields: { UNIT: 'ms' },
          inputs: { TIME: numShadow(1000) },
        },
        {
          kind: 'block',
          type: 'controls_repeat_ext',
          inputs: { TIMES: numShadow(3) },
        },
        { kind: 'block', type: 'controls_if' },
        {
          kind: 'block',
          type: 'controls_if',
          extraState: { hasElse: true },
        },
        { kind: 'block', type: 'controls_whileUntil' },
      ],
    },
    {
      kind: 'category',
      name: 'Математика',
      colour: '#059669',
      contents: [
        { kind: 'block', type: 'math_number', fields: { NUM: 0 } },
        { kind: 'block', type: 'math_arithmetic' },
        { kind: 'block', type: 'logic_compare' },
        { kind: 'block', type: 'logic_operation' },
        { kind: 'block', type: 'logic_negate' },
        { kind: 'block', type: 'logic_boolean' },
        {
          kind: 'block',
          type: 'arduino_map',
          inputs: {
            VALUE: numShadow(512),
            IN_MIN: numShadow(0),
            IN_MAX: numShadow(1023),
            OUT_MIN: numShadow(0),
            OUT_MAX: numShadow(255),
          },
        },
        { kind: 'block', type: 'text', fields: { TEXT: 'текст' } },
      ],
    },
    {
      kind: 'category',
      name: 'Переменные',
      colour: '#db2777',
      custom: 'VARIABLE',
    },
  ],
};
