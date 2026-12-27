import * as Blockly from 'blockly/core';
import { registerArduinoBlocks } from './arduinoBlocks';

/**
 * Pure headless Blockly -> Arduino C++ code generator.
 * Produces clean sketches directly executable by ArduinoRunner.
 * Zero Three.js imports.
 */

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

const RESERVED_CPP_WORDS = new Set([
  'int', 'long', 'float', 'double', 'bool', 'boolean', 'byte', 'char', 'void',
  'const', 'unsigned', 'short', 'if', 'else', 'for', 'while', 'do', 'switch',
  'case', 'default', 'break', 'continue', 'return', 'true', 'false', 'setup',
  'loop', 'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP', 'Serial', 'lcd',
]);

export function sanitizeCppIdentifier(raw: string): string {
  let out = '';
  for (const ch of raw.trim()) {
    const lower = ch.toLowerCase();
    if (lower in CYRILLIC_MAP) {
      const tr = CYRILLIC_MAP[lower];
      out += ch === lower ? tr : tr.charAt(0).toUpperCase() + tr.slice(1);
    } else if (/[A-Za-z0-9_]/.test(ch)) {
      out += ch;
    } else {
      out += '_';
    }
  }
  out = out.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (!out) out = 'var';
  if (/^[0-9]/.test(out)) out = `v_${out}`;
  if (RESERVED_CPP_WORDS.has(out)) out = `${out}_var`;
  return out;
}

const Order = {
  ATOMIC: 0,
  UNARY: 2,
  MULTIPLICATIVE: 4,
  ADDITIVE: 5,
  RELATIONAL: 6,
  EQUALITY: 7,
  LOGICAL_AND: 8,
  LOGICAL_OR: 9,
  NONE: 99,
} as const;

class ArduinoCodeGenerator extends Blockly.CodeGenerator {
  includes = new Set<string>();
  globals = new Map<string, string>();
  helpers = new Map<string, string>();
  setupLines: string[] = [];
  setupSeen = new Set<string>();
  pinModes = new Map<number, 'INPUT' | 'OUTPUT'>();
  varNameMap = new Map<string, string>();
  private loopVarCounter = 0;

  constructor() {
    super('Arduino');
    this.INDENT = '  ';
    this.addReservedWords(Array.from(RESERVED_CPP_WORDS).join(','));
  }

  override init(workspace: Blockly.Workspace): void {
    super.init(workspace);
    this.includes.clear();
    this.globals.clear();
    this.helpers.clear();
    this.setupLines = [];
    this.setupSeen.clear();
    this.pinModes.clear();
    this.varNameMap.clear();
    this.loopVarCounter = 0;

    const usedNames = new Set<string>(RESERVED_CPP_WORDS);
    const getVars = () => {
      const maybeMap = (workspace as unknown as {
        getVariableMap?: () => { getAllVariables: () => Array<{ getId: () => string; getName: () => string }> };
        getAllVariables?: () => Array<{ getId: () => string; getName: () => string }>;
      });
      if (typeof maybeMap.getVariableMap === 'function') {
        return maybeMap.getVariableMap().getAllVariables();
      }
      return typeof maybeMap.getAllVariables === 'function' ? maybeMap.getAllVariables() : [];
    };

    for (const v of getVars()) {
      const base = sanitizeCppIdentifier(v.getName());
      let unique = base;
      let suffix = 2;
      while (usedNames.has(unique)) {
        unique = `${base}_${suffix++}`;
      }
      usedNames.add(unique);
      this.varNameMap.set(v.getId(), unique);
      this.globals.set(`var_${unique}`, `int ${unique} = 0;`);
    }
  }

  resolveVarName(block: Blockly.Block, fieldName = 'VAR'): string {
    const varId = block.getFieldValue(fieldName);
    if (varId && this.varNameMap.has(varId)) {
      return this.varNameMap.get(varId)!;
    }
    const field = block.getField(fieldName) as { getText?: () => string } | null;
    const raw = field?.getText ? field.getText() : String(varId || 'var');
    const clean = sanitizeCppIdentifier(raw);
    if (!this.globals.has(`var_${clean}`)) {
      this.globals.set(`var_${clean}`, `int ${clean} = 0;`);
    }
    return clean;
  }

  requirePinMode(pin: number, mode: 'INPUT' | 'OUTPUT'): void {
    const existing = this.pinModes.get(pin);
    // OUTPUT takes precedence over INPUT if a pin is written
    if (existing === 'OUTPUT' && mode === 'INPUT') return;
    this.pinModes.set(pin, mode);
  }

  addSetupOnce(line: string): void {
    if (this.setupSeen.has(line)) return;
    this.setupSeen.add(line);
    this.setupLines.push(line);
  }

  ensureServo(pin: number): string {
    const name = `servo_${pin}`;
    this.includes.add('#include <Servo.h>');
    this.globals.set(`servo_${pin}`, `Servo ${name};`);
    this.addSetupOnce(`${name}.attach(${pin});`);
    return name;
  }

  ensureLcd(): void {
    this.includes.add('#include <LiquidCrystal_I2C.h>');
    this.globals.set('lcd', 'LiquidCrystal_I2C lcd(0x27, 16, 2);');
    this.addSetupOnce('lcd.init();');
    this.addSetupOnce('lcd.backlight();');
  }

  ensureSerial(): void {
    this.addSetupOnce('Serial.begin(9600);');
  }

  ensureUltrasonicHelper(): void {
    this.helpers.set(
      'readUltrasonicDistance',
      `long readUltrasonicDistance(int triggerPin, int echoPin) {
  pinMode(triggerPin, OUTPUT);
  digitalWrite(triggerPin, LOW);
  delayMicroseconds(2);
  digitalWrite(triggerPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(triggerPin, LOW);
  pinMode(echoPin, INPUT);
  return pulseIn(echoPin, HIGH) / 58;
}`,
    );
  }

  nextLoopVar(): string {
    const candidates = ['i', 'j', 'k'];
    const name =
      this.loopVarCounter < candidates.length
        ? candidates[this.loopVarCounter]
        : `idx_${this.loopVarCounter}`;
    this.loopVarCounter++;
    return name;
  }

  override scrub_(block: Blockly.Block, code: string, thisOnly?: boolean): string {
    const nextBlock = block.nextConnection?.targetBlock();
    if (!nextBlock || thisOnly) return code;
    return `${code}${this.blockToCode(nextBlock) as string}`;
  }
}

export const arduinoGenerator = new ArduinoCodeGenerator();

function escapeCppString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function registerGeneratorHandlers(): void {
  const g = arduinoGenerator;

  // ---------- Вывод ----------
  g.forBlock.arduino_digital_write = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 13);
    const state = block.getFieldValue('STATE') === 'LOW' ? 'LOW' : 'HIGH';
    g.requirePinMode(pin, 'OUTPUT');
    return `digitalWrite(${pin}, ${state});\n`;
  };

  g.forBlock.arduino_analog_write = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 9);
    const val = g.valueToCode(block, 'VALUE', Order.NONE) || '0';
    g.requirePinMode(pin, 'OUTPUT');
    return `analogWrite(${pin}, ${val});\n`;
  };

  g.forBlock.arduino_tone = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 8);
    const freq = g.valueToCode(block, 'FREQ', Order.NONE) || '440';
    const dur = g.valueToCode(block, 'DURATION', Order.NONE);
    g.requirePinMode(pin, 'OUTPUT');
    return dur ? `tone(${pin}, ${freq}, ${dur});\n` : `tone(${pin}, ${freq});\n`;
  };

  g.forBlock.arduino_no_tone = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 8);
    return `noTone(${pin});\n`;
  };

  g.forBlock.arduino_servo_write = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 9);
    const angle = g.valueToCode(block, 'ANGLE', Order.NONE) || '90';
    const name = g.ensureServo(pin);
    return `${name}.write(${angle});\n`;
  };

  g.forBlock.arduino_lcd_print = (block) => {
    g.ensureLcd();
    const row = Number(block.getFieldValue('ROW') || 0);
    const col = g.valueToCode(block, 'COL', Order.NONE) || '0';
    const text = g.valueToCode(block, 'TEXT', Order.NONE) || '""';
    return `lcd.setCursor(${col}, ${row});\nlcd.print(${text});\n`;
  };

  g.forBlock.arduino_lcd_clear = () => {
    g.ensureLcd();
    return 'lcd.clear();\n';
  };

  g.forBlock.arduino_serial_println = (block) => {
    g.ensureSerial();
    const val = g.valueToCode(block, 'VALUE', Order.NONE) || '""';
    return `Serial.println(${val});\n`;
  };

  // ---------- Ввод ----------
  g.forBlock.arduino_digital_read = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 2);
    g.requirePinMode(pin, 'INPUT');
    return [`digitalRead(${pin})`, Order.ATOMIC];
  };

  g.forBlock.arduino_analog_read = (block) => {
    const pin = block.getFieldValue('PIN') || 'A0';
    return [`analogRead(${pin})`, Order.ATOMIC];
  };

  g.forBlock.arduino_hcsr04_distance = (block) => {
    const trig = Number(block.getFieldValue('TRIG') || 7);
    const echo = Number(block.getFieldValue('ECHO') || 6);
    g.ensureUltrasonicHelper();
    return [`readUltrasonicDistance(${trig}, ${echo})`, Order.ATOMIC];
  };

  g.forBlock.arduino_ir_read = (block) => {
    const pin = Number(block.getFieldValue('PIN') || 2);
    g.requirePinMode(pin, 'INPUT');
    return [`irRead(${pin})`, Order.ATOMIC];
  };

  // ---------- Управление ----------
  g.forBlock.arduino_setup_loop = () => '';

  g.forBlock.arduino_delay = (block) => {
    const unit = block.getFieldValue('UNIT') || 'ms';
    const raw = g.valueToCode(block, 'TIME', unit === 's' ? Order.MULTIPLICATIVE : Order.NONE) || '0';
    if (unit === 's') {
      const asNum = Number(raw);
      if (Number.isFinite(asNum)) {
        return `delay(${Math.round(asNum * 1000)});\n`;
      }
      return `delay(${raw} * 1000);\n`;
    }
    return `delay(${raw});\n`;
  };

  g.forBlock.controls_repeat_ext = (block) => {
    const times = g.valueToCode(block, 'TIMES', Order.NONE) || '0';
    const body = g.statementToCode(block, 'DO');
    const idx = g.nextLoopVar();
    return `for (int ${idx} = 0; ${idx} < ${times}; ${idx}++) {\n${body}}\n`;
  };

  g.forBlock.controls_if = (block) => {
    let n = 0;
    let code = '';
    do {
      const cond = g.valueToCode(block, `IF${n}`, Order.NONE) || 'false';
      const branch = g.statementToCode(block, `DO${n}`);
      code += `${n === 0 ? 'if' : ' else if'} (${cond}) {\n${branch}}`;
      n++;
    } while (block.getInput(`IF${n}`));

    if (block.getInput('ELSE')) {
      const elseBranch = g.statementToCode(block, 'ELSE');
      code += ` else {\n${elseBranch}}`;
    }
    return `${code}\n`;
  };

  g.forBlock.controls_whileUntil = (block) => {
    const until = block.getFieldValue('MODE') === 'UNTIL';
    let cond = g.valueToCode(block, 'BOOL', until ? Order.UNARY : Order.NONE) || 'false';
    if (until) {
      cond = `!(${cond})`;
    }
    const body = g.statementToCode(block, 'DO');
    return `while (${cond}) {\n${body}}\n`;
  };

  // ---------- Математика, логика, текст ----------
  g.forBlock.math_number = (block) => {
    const num = Number(block.getFieldValue('NUM') ?? 0);
    return [String(num), num < 0 ? Order.UNARY : Order.ATOMIC];
  };

  g.forBlock.math_arithmetic = (block) => {
    const opMap: Record<string, [string, number]> = {
      ADD: [' + ', Order.ADDITIVE],
      MINUS: [' - ', Order.ADDITIVE],
      MULTIPLY: [' * ', Order.MULTIPLICATIVE],
      DIVIDE: [' / ', Order.MULTIPLICATIVE],
      POWER: [' * ', Order.MULTIPLICATIVE],
    };
    const [op, prec] = opMap[block.getFieldValue('OP')] ?? [' + ', Order.ADDITIVE];
    const left = g.valueToCode(block, 'A', prec) || '0';
    const right = g.valueToCode(block, 'B', prec) || '0';
    return [`${left}${op}${right}`, prec];
  };

  g.forBlock.logic_compare = (block) => {
    const opMap: Record<string, string> = {
      EQ: '==',
      NEQ: '!=',
      LT: '<',
      LTE: '<=',
      GT: '>',
      GTE: '>=',
    };
    const op = opMap[block.getFieldValue('OP')] ?? '==';
    const prec = op === '==' || op === '!=' ? Order.EQUALITY : Order.RELATIONAL;
    const left = g.valueToCode(block, 'A', prec) || '0';
    const right = g.valueToCode(block, 'B', prec) || '0';
    return [`${left} ${op} ${right}`, prec];
  };

  g.forBlock.logic_operation = (block) => {
    const isAnd = block.getFieldValue('OP') === 'AND';
    const op = isAnd ? ' && ' : ' || ';
    const prec = isAnd ? Order.LOGICAL_AND : Order.LOGICAL_OR;
    const left = g.valueToCode(block, 'A', prec) || 'false';
    const right = g.valueToCode(block, 'B', prec) || 'false';
    return [`${left}${op}${right}`, prec];
  };

  g.forBlock.logic_negate = (block) => {
    const arg = g.valueToCode(block, 'BOOL', Order.UNARY) || 'true';
    return [`!(${arg})`, Order.UNARY];
  };

  g.forBlock.logic_boolean = (block) => {
    const val = block.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false';
    return [val, Order.ATOMIC];
  };

  g.forBlock.arduino_map = (block) => {
    const v = g.valueToCode(block, 'VALUE', Order.NONE) || '0';
    const inMin = g.valueToCode(block, 'IN_MIN', Order.NONE) || '0';
    const inMax = g.valueToCode(block, 'IN_MAX', Order.NONE) || '1023';
    const outMin = g.valueToCode(block, 'OUT_MIN', Order.NONE) || '0';
    const outMax = g.valueToCode(block, 'OUT_MAX', Order.NONE) || '255';
    return [`map(${v}, ${inMin}, ${inMax}, ${outMin}, ${outMax})`, Order.ATOMIC];
  };

  g.forBlock.text = (block) => {
    const txt = String(block.getFieldValue('TEXT') ?? '');
    return [`"${escapeCppString(txt)}"`, Order.ATOMIC];
  };

  // ---------- Переменные ----------
  g.forBlock.variables_get = (block) => {
    return [g.resolveVarName(block), Order.ATOMIC];
  };

  g.forBlock.variables_set = (block) => {
    const name = g.resolveVarName(block);
    const val = g.valueToCode(block, 'VALUE', Order.NONE) || '0';
    return `${name} = ${val};\n`;
  };

  g.forBlock.math_change = (block) => {
    const name = g.resolveVarName(block);
    const delta = g.valueToCode(block, 'DELTA', Order.ADDITIVE) || '1';
    return `${name} += ${delta};\n`;
  };
}

registerArduinoBlocks();
registerGeneratorHandlers();

function indentLines(code: string, spaces = '  '): string {
  const trimmed = code.replace(/^\n+|\n+$/g, '');
  if (!trimmed) return '';
  return trimmed
    .split('\n')
    .map((line) => (line.trim() ? (line.startsWith('  ') ? line : `${spaces}${line}`) : ''))
    .join('\n');
}

export function generateArduinoCode(workspace: Blockly.Workspace): string {
  registerArduinoBlocks();
  arduinoGenerator.init(workspace);

  let setupBody = '';
  let loopBody = '';

  const topBlocks = workspace.getTopBlocks(true);
  for (const block of topBlocks) {
    if (block.type === 'arduino_setup_loop') {
      setupBody += arduinoGenerator.statementToCode(block, 'SETUP');
      loopBody += arduinoGenerator.statementToCode(block, 'LOOP');
    } else if (!block.outputConnection && block.previousConnection) {
      // Top-level statement stacks outside setup/loop go into loop() (Tinkercad style)
      const snippet = arduinoGenerator.blockToCode(block);
      if (typeof snippet === 'string') {
        loopBody += indentLines(snippet, '  ') + '\n';
      }
    }
  }

  const sections: string[] = [];

  if (arduinoGenerator.includes.size > 0) {
    sections.push(Array.from(arduinoGenerator.includes).join('\n'));
  }

  if (arduinoGenerator.globals.size > 0) {
    sections.push(Array.from(arduinoGenerator.globals.values()).join('\n'));
  }

  if (arduinoGenerator.helpers.size > 0) {
    sections.push(Array.from(arduinoGenerator.helpers.values()).join('\n\n'));
  }

  const autoSetup: string[] = [];
  const sortedPins = Array.from(arduinoGenerator.pinModes.keys()).sort((a, b) => a - b);
  for (const pin of sortedPins) {
    const mode = arduinoGenerator.pinModes.get(pin)!;
    autoSetup.push(`  pinMode(${pin}, ${mode});`);
  }
  for (const line of arduinoGenerator.setupLines) {
    autoSetup.push(`  ${line}`);
  }
  if (setupBody.trim()) {
    autoSetup.push(setupBody.replace(/\s+$/, ''));
  }

  sections.push(
    autoSetup.length > 0
      ? `void setup() {\n${autoSetup.join('\n')}\n}`
      : 'void setup() {\n}',
  );

  const loopTrimmed = loopBody.replace(/\s+$/, '');
  sections.push(
    loopTrimmed
      ? `void loop() {\n${loopTrimmed}\n}`
      : 'void loop() {\n}',
  );

  return `${sections.join('\n\n')}\n`;
}
