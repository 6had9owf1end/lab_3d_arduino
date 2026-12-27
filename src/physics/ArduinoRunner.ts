import type { EventBus } from '../core/EventBus';
import type { DigitalPinMode } from './types';

/**
 * Lightweight headless Arduino C++ sketch parser and non-blocking async runner.
 * Pure TypeScript — zero Three.js imports.
 */

export interface SketchTemplate {
  id: string;
  label: string;
  code: string;
}

export const SKETCH_TEMPLATES: readonly SketchTemplate[] = [
  {
    id: 'blink',
    label: 'Blink (D13)',
    code: `const int LED_PIN = 13;

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(800);
  digitalWrite(LED_PIN, LOW);
  delay(800);
}
`,
  },
  {
    id: 'traffic',
    label: 'Светофор (D11–D13)',
    code: `const int RED_PIN = 13;
const int YELLOW_PIN = 12;
const int GREEN_PIN = 11;

void setup() {
  pinMode(RED_PIN, OUTPUT);
  pinMode(YELLOW_PIN, OUTPUT);
  pinMode(GREEN_PIN, OUTPUT);
}

void loop() {
  // Красный
  digitalWrite(RED_PIN, HIGH);
  digitalWrite(YELLOW_PIN, LOW);
  digitalWrite(GREEN_PIN, LOW);
  delay(2000);

  // Красный + жёлтый
  digitalWrite(YELLOW_PIN, HIGH);
  delay(800);

  // Зелёный
  digitalWrite(RED_PIN, LOW);
  digitalWrite(YELLOW_PIN, LOW);
  digitalWrite(GREEN_PIN, HIGH);
  delay(2000);

  // Мигающий зелёный
  for (int i = 0; i < 3; i++) {
    digitalWrite(GREEN_PIN, LOW);
    delay(300);
    digitalWrite(GREEN_PIN, HIGH);
    delay(300);
  }

  // Жёлтый
  digitalWrite(GREEN_PIN, LOW);
  digitalWrite(YELLOW_PIN, HIGH);
  delay(1000);
}
`,
  },
  {
    id: 'nightlight',
    label: 'Ночник (LDR + Serial)',
    code: `const int LDR_PIN = A0;
const int LED_PIN = 13;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(LDR_PIN);
  Serial.print("Свет (A0): ");
  Serial.println(light);

  if (light < 400) {
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
  delay(500);
}
`,
  },
  {
    id: 'dimmer',
    label: 'Диммер (Потенциометр + PWM)',
    code: `const int POT_PIN = A0;
const int LED_PIN = 9;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(POT_PIN);
  int brightness = map(raw, 0, 1023, 0, 255);
  analogWrite(LED_PIN, brightness);

  Serial.print("A0=");
  Serial.print(raw);
  Serial.print(" -> PWM=");
  Serial.println(brightness);
  delay(250);
}
`,
  },
  {
    id: 'empty',
    label: 'Пустой скетч',
    code: `void setup() {
  // Инициализация пинов
}

void loop() {
  // Основной цикл
}
`,
  },
];

export interface ArduinoRunnerError {
  message: string;
  line?: number;
}

export interface ArduinoRunnerStatus {
  running: boolean;
  error: ArduinoRunnerError | null;
}

export interface ArduinoStartResult {
  ok: boolean;
  error?: string;
  line?: number;
}

export interface ArduinoRunnerOptions {
  /** Multiplier for delay(ms) — e.g. 0.01 for fast unit tests. Defaults to 1.0. */
  timeScale?: number;
  /** Minimum async yield (ms) when loop() runs without any delay(). Defaults to 25. */
  minLoopYieldMs?: number;
  /** Whether stop() resets digital pins back to manual D13 OUTPUT LOW mode. Defaults to true. */
  resetPinsOnStop?: boolean;
}

export class ArduinoError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(`Строка ${line}: ${message}`);
    this.name = 'ArduinoError';
  }
}

// ---------- Lexer ----------

type TokenKind = 'number' | 'string' | 'ident' | 'op' | 'punct' | 'eof';

interface Token {
  kind: TokenKind;
  value: string;
  line: number;
}

const TWO_CHAR_OPS = new Set([
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
]);

const SINGLE_CHAR_OPS = new Set(['+', '-', '*', '/', '%', '!', '<', '>', '=']);
const PUNCT_CHARS = new Set(['(', ')', '{', '}', ',', ';', '.']);

function tokenize(source: string): { tokens: Token[]; defines: Array<{ name: string; value: number; line: number }> } {
  const tokens: Token[] = [];
  const defines: Array<{ name: string; value: number; line: number }> = [];
  let i = 0;
  let line = 1;
  const len = source.length;

  while (i < len) {
    const ch = source[i];

    if (ch === '\r') {
      i++;
      continue;
    }
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }

    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      i += 2;
      let closed = false;
      while (i < len) {
        if (source[i] === '\n') line++;
        if (source[i] === '*' && source[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new ArduinoError('незакрытый блочный комментарий /* ... */', startLine);
      }
      continue;
    }

    // Optional #define NAME VALUE directive
    if (ch === '#') {
      const startLine = line;
      let directive = '';
      i++;
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        directive += source[i++];
      }
      const m = /^\s*define\s+([A-Za-z_][A-Za-z0-9_]*)\s+([^\s/]+)/.exec(directive);
      if (m) {
        const [, name, rawVal] = m;
        const num = Number(rawVal);
        if (!Number.isFinite(num)) {
          throw new ArduinoError(`неподдерживаемое значение в #define ${name}`, startLine);
        }
        defines.push({ name, value: num, line: startLine });
      }
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < len && /[0-9.]/.test(source[i])) i++;
      // Optional integer suffix like 1000UL
      while (i < len && /[uUlL]/.test(source[i])) i++;
      const raw = source.slice(start, i).replace(/[uUlL]+$/, '');
      if (Number.isNaN(Number(raw))) {
        throw new ArduinoError(`некорректное число «${raw}»`, line);
      }
      tokens.push({ kind: 'number', value: raw, line });
      continue;
    }

    // Double-quoted string literal
    if (ch === '"') {
      const startLine = line;
      i++;
      let str = '';
      let closed = false;
      while (i < len) {
        const c = source[i++];
        if (c === '\n') {
          line++;
          throw new ArduinoError('незакрытая строковая константа', startLine);
        }
        if (c === '\\') {
          if (i >= len) break;
          const esc = source[i++];
          if (esc === 'n') str += '\n';
          else if (esc === 't') str += '\t';
          else if (esc === '"') str += '"';
          else if (esc === '\\') str += '\\';
          else str += esc;
          continue;
        }
        if (c === '"') {
          closed = true;
          break;
        }
        str += c;
      }
      if (!closed) {
        throw new ArduinoError('незакрытая строковая константа', startLine);
      }
      tokens.push({ kind: 'string', value: str, line: startLine });
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_]/.test(source[i])) i++;
      tokens.push({ kind: 'ident', value: source.slice(start, i), line });
      continue;
    }

    // Two-character operators
    const two = source.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ kind: 'op', value: two, line });
      i += 2;
      continue;
    }

    // Single-character operators
    if (SINGLE_CHAR_OPS.has(ch)) {
      tokens.push({ kind: 'op', value: ch, line });
      i++;
      continue;
    }

    // Punctuation
    if (PUNCT_CHARS.has(ch)) {
      tokens.push({ kind: 'punct', value: ch, line });
      i++;
      continue;
    }

    throw new ArduinoError(`неожиданный символ «${ch}»`, line);
  }

  tokens.push({ kind: 'eof', value: '', line });
  return { tokens, defines };
}

// ---------- AST ----------

type Expr =
  | { kind: 'num'; value: number; line: number }
  | { kind: 'str'; value: string; line: number }
  | { kind: 'ident'; name: string; line: number }
  | { kind: 'unary'; op: string; expr: Expr; line: number }
  | { kind: 'binary'; op: string; left: Expr; right: Expr; line: number }
  | { kind: 'call'; name: string; args: Expr[]; line: number }
  | { kind: 'memberCall'; object: string; method: string; args: Expr[]; line: number };

type Stmt =
  | { kind: 'varDecl'; name: string; isConst: boolean; init?: Expr; line: number }
  | { kind: 'assign'; name: string; op: string; value: Expr; line: number }
  | { kind: 'incDec'; name: string; op: '++' | '--'; line: number }
  | { kind: 'expr'; expr: Expr; line: number }
  | { kind: 'block'; body: Stmt[]; line: number }
  | { kind: 'if'; cond: Expr; thenBranch: Stmt; elseBranch?: Stmt; line: number }
  | { kind: 'for'; init?: Stmt; cond?: Expr; update?: Stmt; body: Stmt; line: number }
  | { kind: 'while'; cond: Expr; body: Stmt; line: number }
  | { kind: 'break'; line: number }
  | { kind: 'continue'; line: number }
  | { kind: 'return'; line: number }
  | { kind: 'empty'; line: number };

interface FuncDecl {
  name: string;
  params: string[];
  body: Stmt[];
  line: number;
}

export interface ParsedSketch {
  globals: Array<{ name: string; isConst: boolean; init?: Expr; line: number }>;
  defines: Array<{ name: string; value: number; line: number }>;
  functions: Map<string, FuncDecl>;
}

const TYPE_KEYWORDS = new Set(['int', 'long', 'byte', 'bool', 'boolean', 'short', 'float', 'double', 'char', 'unsigned']);

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private advance(): Token {
    return this.tokens[this.pos++];
  }

  private match(kind: TokenKind, value?: string): Token | null {
    const t = this.peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      this.pos++;
      return t;
    }
    return null;
  }

  private expect(kind: TokenKind, value?: string, msg?: string): Token {
    const t = this.peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      this.pos++;
      return t;
    }
    const expected = msg ?? (value ? `ожидалась «${value}»` : `ожидался ${kind}`);
    throw new ArduinoError(expected, t.line);
  }

  private isTypeStart(offset = 0): boolean {
    const t = this.peek(offset);
    if (t.kind !== 'ident') return false;
    if (t.value === 'const') {
      const next = this.peek(offset + 1);
      return next.kind === 'ident' && TYPE_KEYWORDS.has(next.value);
    }
    return TYPE_KEYWORDS.has(t.value);
  }

  private consumeType(): { isConst: boolean; line: number } {
    const first = this.peek();
    let isConst = false;
    if (this.match('ident', 'const')) {
      isConst = true;
    }
    if (this.match('ident', 'unsigned')) {
      // Optional "long" / "int" / "char" / "short"
      const next = this.peek();
      if (next.kind === 'ident' && TYPE_KEYWORDS.has(next.value) && next.value !== 'unsigned') {
        this.advance();
      }
      return { isConst, line: first.line };
    }
    const ty = this.peek();
    if (ty.kind === 'ident' && TYPE_KEYWORDS.has(ty.value)) {
      this.advance();
      return { isConst, line: first.line };
    }
    throw new ArduinoError('ожидался тип переменной (int, bool, long, byte)', ty.line);
  }

  parseProgram(): Omit<ParsedSketch, 'defines'> {
    const globals: ParsedSketch['globals'] = [];
    const functions = new Map<string, FuncDecl>();

    while (this.peek().kind !== 'eof') {
      if (this.match('ident', 'void')) {
        const fn = this.parseFunction(this.peek(-1).line);
        functions.set(fn.name, fn);
        continue;
      }
      if (this.isTypeStart()) {
        const decl = this.parseVarDecl(true);
        globals.push({
          name: decl.name,
          isConst: decl.isConst,
          init: decl.init,
          line: decl.line,
        });
        continue;
      }
      const t = this.peek();
      throw new ArduinoError(
        `неожиданный токен «${t.value}» на верхнем уровне (ожидалось объявление переменной или void setup/loop)`,
        t.line,
      );
    }

    if (!functions.has('setup') && !functions.has('loop')) {
      throw new ArduinoError('в скетче должна быть функция void setup() или void loop()', 1);
    }

    return { globals, functions };
  }

  private parseFunction(line: number): FuncDecl {
    const nameTok = this.expect('ident', undefined, 'ожидалось имя функции');
    this.expect('punct', '(', 'ожидалась «(» после имени функции');
    const params: string[] = [];
    if (!this.match('punct', ')')) {
      while (true) {
        this.consumeType();
        const pTok = this.expect('ident', undefined, 'ожидалось имя параметра');
        params.push(pTok.value);
        if (this.match('punct', ',')) continue;
        this.expect('punct', ')', 'ожидалась «)» после параметров функции');
        break;
      }
    }
    const body = this.parseBlock();
    return { name: nameTok.value, params, body, line };
  }

  private parseBlock(): Stmt[] {
    this.expect('punct', '{', 'ожидалась «{»');
    const stmts: Stmt[] = [];
    while (!this.match('punct', '}')) {
      if (this.peek().kind === 'eof') {
        throw new ArduinoError('не найдена закрывающая скобка «}»', this.peek().line);
      }
      stmts.push(this.parseStmt());
    }
    return stmts;
  }

  private parseStmt(): Stmt {
    const t = this.peek();

    if (this.match('punct', ';')) {
      return { kind: 'empty', line: t.line };
    }
    if (t.kind === 'punct' && t.value === '{') {
      const body = this.parseBlock();
      return { kind: 'block', body, line: t.line };
    }
    if (this.isTypeStart()) {
      return this.parseVarDecl(true);
    }
    if (this.match('ident', 'if')) {
      return this.parseIf(t.line);
    }
    if (this.match('ident', 'for')) {
      return this.parseFor(t.line);
    }
    if (this.match('ident', 'while')) {
      return this.parseWhile(t.line);
    }
    if (this.match('ident', 'break')) {
      this.expect('punct', ';', 'ожидалась «;» после break');
      return { kind: 'break', line: t.line };
    }
    if (this.match('ident', 'continue')) {
      this.expect('punct', ';', 'ожидалась «;» после continue');
      return { kind: 'continue', line: t.line };
    }
    if (this.match('ident', 'return')) {
      this.expect('punct', ';', 'ожидалась «;» после return');
      return { kind: 'return', line: t.line };
    }

    const simple = this.parseSimpleStmt();
    this.expect('punct', ';', 'ожидалась «;» в конце инструкции');
    return simple;
  }

  private parseVarDecl(requireSemi: boolean): Extract<Stmt, { kind: 'varDecl' }> {
    const { isConst, line } = this.consumeType();
    const nameTok = this.expect('ident', undefined, 'ожидалось имя переменной');
    let init: Expr | undefined;
    if (this.match('op', '=')) {
      init = this.parseExpr();
    }
    if (requireSemi) {
      this.expect('punct', ';', 'ожидалась «;» после объявления переменной');
    }
    return { kind: 'varDecl', name: nameTok.value, isConst, init, line };
  }

  private parseSimpleStmt(): Stmt {
    const t = this.peek();
    // Prefix ++i / --i
    if (t.kind === 'op' && (t.value === '++' || t.value === '--')) {
      const op = this.advance().value as '++' | '--';
      const nameTok = this.expect('ident', undefined, 'ожидалось имя переменной');
      return { kind: 'incDec', name: nameTok.value, op, line: t.line };
    }
    // Assignment or postfix ++/--
    if (t.kind === 'ident') {
      const next = this.peek(1);
      if (next.kind === 'op' && (next.value === '++' || next.value === '--')) {
        this.advance();
        this.advance();
        return { kind: 'incDec', name: t.value, op: next.value, line: t.line };
      }
      if (
        next.kind === 'op' &&
        (next.value === '=' ||
          next.value === '+=' ||
          next.value === '-=' ||
          next.value === '*=' ||
          next.value === '/=')
      ) {
        this.advance();
        const op = this.advance().value;
        const value = this.parseExpr();
        return { kind: 'assign', name: t.value, op, value, line: t.line };
      }
    }
    const expr = this.parseExpr();
    return { kind: 'expr', expr, line: t.line };
  }

  private parseIf(line: number): Stmt {
    this.expect('punct', '(', 'ожидалась «(» после if');
    const cond = this.parseExpr();
    this.expect('punct', ')', 'ожидалась «)» после условия if');
    const thenBranch = this.parseStmt();
    let elseBranch: Stmt | undefined;
    if (this.match('ident', 'else')) {
      elseBranch = this.parseStmt();
    }
    return { kind: 'if', cond, thenBranch, elseBranch, line };
  }

  private parseFor(line: number): Stmt {
    this.expect('punct', '(', 'ожидалась «(» после for');
    let init: Stmt | undefined;
    if (!this.match('punct', ';')) {
      init = this.isTypeStart() ? this.parseVarDecl(false) : this.parseSimpleStmt();
      this.expect('punct', ';', 'ожидалась «;» после инициализации for');
    }
    let cond: Expr | undefined;
    if (!this.match('punct', ';')) {
      cond = this.parseExpr();
      this.expect('punct', ';', 'ожидалась «;» после условия for');
    }
    let update: Stmt | undefined;
    if (!this.match('punct', ')')) {
      update = this.parseSimpleStmt();
      this.expect('punct', ')', 'ожидалась «)» после заголовка for');
    }
    const body = this.parseStmt();
    return { kind: 'for', init, cond, update, body, line };
  }

  private parseWhile(line: number): Stmt {
    this.expect('punct', '(', 'ожидалась «(» после while');
    const cond = this.parseExpr();
    this.expect('punct', ')', 'ожидалась «)» после условия while');
    const body = this.parseStmt();
    return { kind: 'while', cond, body, line };
  }

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let expr = this.parseAnd();
    while (this.match('op', '||')) {
      const opTok = this.peek(-1);
      expr = { kind: 'binary', op: '||', left: expr, right: this.parseAnd(), line: opTok.line };
    }
    return expr;
  }

  private parseAnd(): Expr {
    let expr = this.parseEquality();
    while (this.match('op', '&&')) {
      const opTok = this.peek(-1);
      expr = {
        kind: 'binary',
        op: '&&',
        left: expr,
        right: this.parseEquality(),
        line: opTok.line,
      };
    }
    return expr;
  }

  private parseEquality(): Expr {
    let expr = this.parseComparison();
    while (true) {
      const op = this.match('op', '==') ?? this.match('op', '!=');
      if (!op) break;
      expr = {
        kind: 'binary',
        op: op.value,
        left: expr,
        right: this.parseComparison(),
        line: op.line,
      };
    }
    return expr;
  }

  private parseComparison(): Expr {
    let expr = this.parseAdditive();
    while (true) {
      const op =
        this.match('op', '<') ??
        this.match('op', '<=') ??
        this.match('op', '>') ??
        this.match('op', '>=');
      if (!op) break;
      expr = {
        kind: 'binary',
        op: op.value,
        left: expr,
        right: this.parseAdditive(),
        line: op.line,
      };
    }
    return expr;
  }

  private parseAdditive(): Expr {
    let expr = this.parseMultiplicative();
    while (true) {
      const op = this.match('op', '+') ?? this.match('op', '-');
      if (!op) break;
      expr = {
        kind: 'binary',
        op: op.value,
        left: expr,
        right: this.parseMultiplicative(),
        line: op.line,
      };
    }
    return expr;
  }

  private parseMultiplicative(): Expr {
    let expr = this.parseUnary();
    while (true) {
      const op = this.match('op', '*') ?? this.match('op', '/') ?? this.match('op', '%');
      if (!op) break;
      expr = {
        kind: 'binary',
        op: op.value,
        left: expr,
        right: this.parseUnary(),
        line: op.line,
      };
    }
    return expr;
  }

  private parseUnary(): Expr {
    const op = this.match('op', '!') ?? this.match('op', '-') ?? this.match('op', '+');
    if (op) {
      return { kind: 'unary', op: op.value, expr: this.parseUnary(), line: op.line };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Expr {
    const t = this.peek();
    if (this.match('number')) {
      return { kind: 'num', value: Number(t.value), line: t.line };
    }
    if (this.match('string')) {
      return { kind: 'str', value: t.value, line: t.line };
    }
    if (this.match('ident')) {
      if (this.match('punct', '.')) {
        const methodTok = this.expect('ident', undefined, 'ожидалось имя метода после «.»');
        this.expect('punct', '(', 'ожидалась «(» после имени метода');
        const args: Expr[] = [];
        if (!this.match('punct', ')')) {
          while (true) {
            args.push(this.parseExpr());
            if (this.match('punct', ',')) continue;
            this.expect('punct', ')', 'ожидалась «)» после аргументов метода');
            break;
          }
        }
        return { kind: 'memberCall', object: t.value, method: methodTok.value, args, line: t.line };
      }
      if (this.match('punct', '(')) {
        const args: Expr[] = [];
        if (!this.match('punct', ')')) {
          while (true) {
            args.push(this.parseExpr());
            if (this.match('punct', ',')) continue;
            this.expect('punct', ')', 'ожидалась «)» после аргументов функции');
            break;
          }
        }
        return { kind: 'call', name: t.value, args, line: t.line };
      }
      return { kind: 'ident', name: t.value, line: t.line };
    }
    if (this.match('punct', '(')) {
      const expr = this.parseExpr();
      this.expect('punct', ')', 'ожидалась закрывающая «)»');
      return expr;
    }
    throw new ArduinoError(`неожиданный токен «${t.value || 'конец файла'}»`, t.line);
  }
}

export function parseArduinoSketch(source: string): ParsedSketch {
  const { tokens, defines } = tokenize(source);
  const parser = new Parser(tokens);
  const program = parser.parseProgram();
  return { ...program, defines };
}

// ---------- Runtime ----------

interface Scope {
  vars: Map<string, { value: number; isConst: boolean }>;
  parent: Scope | null;
}

type FlowSignal = 'none' | 'break' | 'continue' | 'return';

const BUILTIN_CONSTANTS: Record<string, number> = {
  HIGH: 1,
  LOW: 0,
  INPUT: 0,
  OUTPUT: 1,
  INPUT_PULLUP: 2,
  LED_BUILTIN: 13,
  true: 1,
  false: 0,
};
for (let i = 0; i <= 13; i++) {
  BUILTIN_CONSTANTS[`D${i}`] = i;
}
for (let i = 0; i <= 5; i++) {
  BUILTIN_CONSTANTS[`A${i}`] = 14 + i;
}

const PWM_PINS = new Set([3, 5, 6, 9, 10, 11]);
const MAX_STEPS_WITHOUT_DELAY = 10_000;

export class ArduinoRunner {
  private readonly timeScale: number;
  private readonly minLoopYieldMs: number;
  private readonly resetPinsOnStop: boolean;

  private running = false;
  private lastError: ArduinoRunnerError | null = null;
  private runToken = 0;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private activeDelayResolve: (() => void) | null = null;
  private readonly toneTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly pinStates = new Array<number>(20).fill(0);
  private latestPinVoltages: Record<string, number> = {};
  private hasSimVoltages = false;
  private readonly simUnsub: () => void;
  private readonly statusListeners = new Set<(status: ArduinoRunnerStatus) => void>();

  constructor(
    private readonly eventBus: EventBus,
    options?: ArduinoRunnerOptions,
  ) {
    this.timeScale = options?.timeScale ?? 1.0;
    this.minLoopYieldMs = options?.minLoopYieldMs ?? 25;
    this.resetPinsOnStop = options?.resetPinsOnStop ?? true;
    this.simUnsub = eventBus.onSimulationStateChanged((st) => {
      this.latestPinVoltages = st.pinVoltages;
      this.hasSimVoltages = true;
    });
  }

  dispose(): void {
    this.stop(false);
    this.simUnsub();
    this.statusListeners.clear();
  }

  isRunning(): boolean {
    return this.running;
  }

  getStatus(): ArduinoRunnerStatus {
    return {
      running: this.running,
      error: this.lastError ? { ...this.lastError } : null,
    };
  }

  onStatusChange(cb: (status: ArduinoRunnerStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  private emitStatus(): void {
    const snapshot = this.getStatus();
    for (const cb of this.statusListeners) {
      cb(snapshot);
    }
  }

  start(source: string): ArduinoStartResult {
    this.stop(false);
    this.lastError = null;

    let sketch: ParsedSketch;
    try {
      sketch = parseArduinoSketch(source);
    } catch (err) {
      const aErr = err instanceof ArduinoError ? err : new ArduinoError(String(err), 1);
      this.lastError = { message: aErr.message, line: aErr.line };
      this.running = false;
      this.emitStatus();
      return { ok: false, error: aErr.message, line: aErr.line };
    }

    const token = ++this.runToken;
    this.running = true;
    this.pinStates.fill(0);
    this.emitStatus();

    // Reset all digital pins to INPUT/LOW before running setup()
    this.eventBus.emitDigitalPinsReset({ allInput: true });

    void this.runSketchLoop(sketch, token);
    return { ok: true };
  }

  stop(resetPins = this.resetPinsOnStop): void {
    const wasRunning = this.running;
    this.runToken++;
    if (this.activeTimer !== null) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.activeDelayResolve) {
      const resolve = this.activeDelayResolve;
      this.activeDelayResolve = null;
      resolve();
    }
    for (const timer of this.toneTimers.values()) {
      clearTimeout(timer);
    }
    this.toneTimers.clear();
    this.running = false;
    if (wasRunning && resetPins) {
      this.pinStates.fill(0);
      this.eventBus.emitDigitalPinsReset({ allInput: false });
    }
    if (wasRunning) {
      this.emitStatus();
    }
  }

  private sleepCancelable(ms: number, token: number): Promise<boolean> {
    if (token !== this.runToken) return Promise.resolve(false);
    const delayMs = Math.max(0, ms);
    return new Promise((resolve) => {
      const done = () => {
        this.activeTimer = null;
        this.activeDelayResolve = null;
        resolve(token === this.runToken);
      };
      this.activeDelayResolve = done;
      this.activeTimer = setTimeout(done, delayMs);
    });
  }

  private async runSketchLoop(sketch: ParsedSketch, token: number): Promise<void> {
    const globalScope: Scope = { vars: new Map(), parent: null };
    for (const [k, v] of Object.entries(BUILTIN_CONSTANTS)) {
      globalScope.vars.set(k, { value: v, isConst: true });
    }
    for (const d of sketch.defines) {
      globalScope.vars.set(d.name, { value: d.value, isConst: true });
    }

    let stepsSinceYield = 0;
    let delayCalledInSlice = false;

    const assertPin = (raw: number, line: number): number => {
      const pin = Math.trunc(raw);
      if (!Number.isInteger(raw) || pin < 0 || pin > 13) {
        throw new ArduinoError(`неверный номер пина ${raw} (доступны D0..D13)`, line);
      }
      return pin;
    };

    const assertAnalogPinId = (raw: number, line: number): string => {
      const p = Math.trunc(raw);
      if (Number.isInteger(raw) && p >= 14 && p <= 19) return `pin_A${p - 14}`;
      if (Number.isInteger(raw) && p >= 0 && p <= 5) return `pin_A${p}`;
      throw new ArduinoError(`неверный аналоговый пин ${raw} (доступны A0..A5)`, line);
    };

    const asNum = (v: number | string, line: number): number => {
      if (typeof v !== 'number') {
        throw new ArduinoError('ожидалось числовое значение, получена строка', line);
      }
      return v;
    };

    const clearToneTimer = (pin: number) => {
      const t = this.toneTimers.get(pin);
      if (t !== undefined) {
        clearTimeout(t);
        this.toneTimers.delete(pin);
      }
    };

    const lookupVar = (scope: Scope, name: string, line: number) => {
      let curr: Scope | null = scope;
      while (curr) {
        const entry = curr.vars.get(name);
        if (entry) return entry;
        curr = curr.parent;
      }
      throw new ArduinoError(`неизвестная переменная или константа «${name}»`, line);
    };

    const evalValue = async (expr: Expr, scope: Scope): Promise<number | string> => {
      if (token !== this.runToken) return 0;
      if (expr.kind === 'str') return expr.value;
      if (expr.kind === 'memberCall') {
        const vals: Array<number | string> = [];
        for (const arg of expr.args) {
          vals.push(await evalValue(arg, scope));
          if (token !== this.runToken) return 0;
        }
        if (expr.object === 'Serial') {
          if (expr.method === 'begin') {
            return 0;
          }
          if (expr.method === 'print' || expr.method === 'println') {
            const text = vals.length > 0 ? String(vals[0]) : '';
            this.eventBus.emitSerialOutput({
              text,
              newline: expr.method === 'println',
            });
            return 0;
          }
        }
        throw new ArduinoError(`неизвестный вызов «${expr.object}.${expr.method}()»`, expr.line);
      }
      return evalExpr(expr, scope);
    };

    const evalExpr = async (expr: Expr, scope: Scope): Promise<number> => {
      if (token !== this.runToken) return 0;
      switch (expr.kind) {
        case 'num':
          return expr.value;
        case 'str':
        case 'memberCall':
          return asNum(await evalValue(expr, scope), expr.line);
        case 'ident':
          return lookupVar(scope, expr.name, expr.line).value;
        case 'unary': {
          const val = await evalExpr(expr.expr, scope);
          if (expr.op === '!') return val ? 0 : 1;
          if (expr.op === '-') return -val;
          return +val;
        }
        case 'binary': {
          if (expr.op === '&&') {
            const l = await evalExpr(expr.left, scope);
            if (!l) return 0;
            return (await evalExpr(expr.right, scope)) ? 1 : 0;
          }
          if (expr.op === '||') {
            const l = await evalExpr(expr.left, scope);
            if (l) return 1;
            return (await evalExpr(expr.right, scope)) ? 1 : 0;
          }
          const l = await evalExpr(expr.left, scope);
          const r = await evalExpr(expr.right, scope);
          switch (expr.op) {
            case '+': return l + r;
            case '-': return l - r;
            case '*': return l * r;
            case '/':
              if (r === 0) throw new ArduinoError('деление на ноль', expr.line);
              return l / r;
            case '%':
              if (r === 0) throw new ArduinoError('деление на ноль (%)', expr.line);
              return l % r;
            case '==': return l === r ? 1 : 0;
            case '!=': return l !== r ? 1 : 0;
            case '<': return l < r ? 1 : 0;
            case '<=': return l <= r ? 1 : 0;
            case '>': return l > r ? 1 : 0;
            case '>=': return l >= r ? 1 : 0;
            default:
              throw new ArduinoError(`неизвестный оператор «${expr.op}»`, expr.line);
          }
        }
        case 'call': {
          const args: number[] = [];
          for (const arg of expr.args) {
            args.push(await evalExpr(arg, scope));
            if (token !== this.runToken) return 0;
          }
          if (expr.name === 'pinMode') {
            if (args.length !== 2) {
              throw new ArduinoError('pinMode ожидает 2 аргумента (pin, mode)', expr.line);
            }
            const pin = assertPin(args[0], expr.line);
            const mode: DigitalPinMode =
              args[1] === 1 ? 'OUTPUT' : args[1] === 2 ? 'INPUT_PULLUP' : 'INPUT';
            this.eventBus.emitDigitalPinMode({ pin, pinId: `pin_D${pin}`, mode });
            return 0;
          }
          if (expr.name === 'digitalWrite') {
            if (args.length !== 2) {
              throw new ArduinoError('digitalWrite ожидает 2 аргумента (pin, value)', expr.line);
            }
            const pin = assertPin(args[0], expr.line);
            const high = args[1] !== 0;
            this.pinStates[pin] = high ? 1 : 0;
            this.eventBus.emitDigitalWrite({ pin, pinId: `pin_D${pin}`, high });
            return 0;
          }
          if (expr.name === 'digitalRead') {
            if (args.length !== 1) {
              throw new ArduinoError('digitalRead ожидает 1 аргумент (pin)', expr.line);
            }
            const raw = Math.trunc(args[0]);
            if (Number.isInteger(args[0]) && raw >= 14 && raw <= 19) {
              const pinId = `pin_A${raw - 14}`;
              if (this.hasSimVoltages && pinId in this.latestPinVoltages) {
                return this.latestPinVoltages[pinId] >= 2.5 ? 1 : 0;
              }
              return this.pinStates[raw] ?? 0;
            }
            const pin = assertPin(args[0], expr.line);
            const pinId = `pin_D${pin}`;
            if (this.hasSimVoltages && pinId in this.latestPinVoltages) {
              return this.latestPinVoltages[pinId] >= 2.5 ? 1 : 0;
            }
            return this.pinStates[pin] ?? 0;
          }
          if (expr.name === 'analogRead') {
            if (args.length !== 1) {
              throw new ArduinoError('analogRead ожидает 1 аргумент (A0..A5)', expr.line);
            }
            const pinId = assertAnalogPinId(args[0], expr.line);
            const v = this.latestPinVoltages[pinId] ?? 0;
            const clampedV = Math.min(Math.max(v, 0), 5.0);
            return Math.round((clampedV / 5.0) * 1023);
          }
          if (expr.name === 'analogWrite') {
            if (args.length !== 2) {
              throw new ArduinoError('analogWrite ожидает 2 аргумента (pin, value 0..255)', expr.line);
            }
            const pin = assertPin(args[0], expr.line);
            const value = Math.round(Math.min(Math.max(args[1], 0), 255));
            const pinId = `pin_D${pin}`;
            if (PWM_PINS.has(pin)) {
              const voltage = (5.0 * value) / 255;
              this.pinStates[pin] = value > 0 ? 1 : 0;
              this.eventBus.emitAnalogWrite({ pin, pinId, value, voltage });
            } else {
              const high = value >= 128;
              this.pinStates[pin] = high ? 1 : 0;
              this.eventBus.emitDigitalPinMode({ pin, pinId, mode: 'OUTPUT' });
              this.eventBus.emitDigitalWrite({ pin, pinId, high });
            }
            return 0;
          }
          if (expr.name === 'tone') {
            if (args.length < 2 || args.length > 3) {
              throw new ArduinoError('tone ожидает 2 или 3 аргумента (pin, freq[, duration])', expr.line);
            }
            const pin = assertPin(args[0], expr.line);
            const freq = Math.min(Math.max(args[1], 31), 10000);
            const pinId = `pin_D${pin}`;
            clearToneTimer(pin);
            this.pinStates[pin] = 1;
            this.eventBus.emitDigitalPinMode({ pin, pinId, mode: 'OUTPUT' });
            this.eventBus.emitDigitalWrite({ pin, pinId, high: true });
            this.eventBus.emitToneChange({ pin, pinId, frequency: freq });
            if (args.length === 3 && args[2] > 0) {
              const durMs = args[2] * this.timeScale;
              const timer = setTimeout(() => {
                this.toneTimers.delete(pin);
                if (token !== this.runToken) return;
                this.pinStates[pin] = 0;
                this.eventBus.emitToneChange({ pin, pinId, frequency: null });
                this.eventBus.emitDigitalWrite({ pin, pinId, high: false });
              }, durMs);
              this.toneTimers.set(pin, timer);
            }
            return 0;
          }
          if (expr.name === 'noTone') {
            if (args.length !== 1) {
              throw new ArduinoError('noTone ожидает 1 аргумент (pin)', expr.line);
            }
            const pin = assertPin(args[0], expr.line);
            const pinId = `pin_D${pin}`;
            clearToneTimer(pin);
            this.pinStates[pin] = 0;
            this.eventBus.emitToneChange({ pin, pinId, frequency: null });
            this.eventBus.emitDigitalWrite({ pin, pinId, high: false });
            return 0;
          }
          if (expr.name === 'map') {
            if (args.length !== 5) {
              throw new ArduinoError('map ожидает 5 аргументов (val, inMin, inMax, outMin, outMax)', expr.line);
            }
            const [val, inMin, inMax, outMin, outMax] = args;
            if (inMax === inMin) return outMin;
            return Math.trunc(((val - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin);
          }
          if (expr.name === 'constrain') {
            if (args.length !== 3) {
              throw new ArduinoError('constrain ожидает 3 аргумента (val, min, max)', expr.line);
            }
            return Math.min(Math.max(args[0], args[1]), args[2]);
          }
          if (expr.name === 'delay') {
            if (args.length !== 1) {
              throw new ArduinoError('delay ожидает 1 аргумент (ms)', expr.line);
            }
            const ms = Math.max(0, args[0]) * this.timeScale;
            delayCalledInSlice = true;
            stepsSinceYield = 0;
            await this.sleepCancelable(ms, token);
            return 0;
          }
          const fn = sketch.functions.get(expr.name);
          if (!fn) {
            throw new ArduinoError(`неизвестная функция «${expr.name}()»`, expr.line);
          }
          if (args.length !== fn.params.length) {
            throw new ArduinoError(
              `функция ${fn.name}() ожидает ${fn.params.length} арг., получено ${args.length}`,
              expr.line,
            );
          }
          const fnScope: Scope = { vars: new Map(), parent: globalScope };
          fn.params.forEach((p, idx) => {
            fnScope.vars.set(p, { value: args[idx], isConst: false });
          });
          await execBlock(fn.body, fnScope);
          return 0;
        }
      }
    };

    const tickStep = (line: number) => {
      stepsSinceYield++;
      if (stepsSinceYield > MAX_STEPS_WITHOUT_DELAY) {
        throw new ArduinoError(
          'превышен лимит шагов без delay() — проверьте условия циклов',
          line,
        );
      }
    };

    const execBlock = async (stmts: Stmt[], scope: Scope): Promise<FlowSignal> => {
      for (const s of stmts) {
        if (token !== this.runToken) return 'return';
        const sig = await execStmt(s, scope);
        if (sig !== 'none') return sig;
      }
      return 'none';
    };

    const execStmt = async (stmt: Stmt, scope: Scope): Promise<FlowSignal> => {
      if (token !== this.runToken) return 'return';
      tickStep(stmt.line);

      switch (stmt.kind) {
        case 'empty':
          return 'none';
        case 'varDecl': {
          const val = stmt.init ? await evalExpr(stmt.init, scope) : 0;
          scope.vars.set(stmt.name, { value: val, isConst: stmt.isConst });
          return 'none';
        }
        case 'assign': {
          const entry = lookupVar(scope, stmt.name, stmt.line);
          if (entry.isConst) {
            throw new ArduinoError(`нельзя изменять константу «${stmt.name}»`, stmt.line);
          }
          const val = await evalExpr(stmt.value, scope);
          if (stmt.op === '=') entry.value = val;
          else if (stmt.op === '+=') entry.value += val;
          else if (stmt.op === '-=') entry.value -= val;
          else if (stmt.op === '*=') entry.value *= val;
          else if (stmt.op === '/=') {
            if (val === 0) throw new ArduinoError('деление на ноль', stmt.line);
            entry.value /= val;
          }
          return 'none';
        }
        case 'incDec': {
          const entry = lookupVar(scope, stmt.name, stmt.line);
          if (entry.isConst) {
            throw new ArduinoError(`нельзя изменять константу «${stmt.name}»`, stmt.line);
          }
          entry.value += stmt.op === '++' ? 1 : -1;
          return 'none';
        }
        case 'expr':
          await evalValue(stmt.expr, scope);
          return 'none';
        case 'block': {
          const child: Scope = { vars: new Map(), parent: scope };
          return execBlock(stmt.body, child);
        }
        case 'if': {
          const cond = await evalExpr(stmt.cond, scope);
          if (cond) return execStmt(stmt.thenBranch, scope);
          if (stmt.elseBranch) return execStmt(stmt.elseBranch, scope);
          return 'none';
        }
        case 'for': {
          const loopScope: Scope = { vars: new Map(), parent: scope };
          if (stmt.init) await execStmt(stmt.init, loopScope);
          while (token === this.runToken) {
            if (stmt.cond) {
              const condVal = await evalExpr(stmt.cond, loopScope);
              if (!condVal) break;
            }
            const sig = await execStmt(stmt.body, loopScope);
            if (sig === 'break') break;
            if (sig === 'return') return 'return';
            if (stmt.update) await execStmt(stmt.update, loopScope);
          }
          return 'none';
        }
        case 'while': {
          while (token === this.runToken) {
            const condVal = await evalExpr(stmt.cond, scope);
            if (!condVal) break;
            const sig = await execStmt(stmt.body, scope);
            if (sig === 'break') break;
            if (sig === 'return') return 'return';
          }
          return 'none';
        }
        case 'break':
          return 'break';
        case 'continue':
          return 'continue';
        case 'return':
          return 'return';
      }
    };

    try {
      for (const g of sketch.globals) {
        if (token !== this.runToken) return;
        const val = g.init ? await evalExpr(g.init, globalScope) : 0;
        globalScope.vars.set(g.name, { value: val, isConst: g.isConst });
      }

      const setupFn = sketch.functions.get('setup');
      if (setupFn && token === this.runToken) {
        await execBlock(setupFn.body, { vars: new Map(), parent: globalScope });
      }

      const loopFn = sketch.functions.get('loop');
      if (!loopFn) {
        if (token === this.runToken) {
          this.running = false;
          this.emitStatus();
        }
        return;
      }

      while (token === this.runToken) {
        delayCalledInSlice = false;
        stepsSinceYield = 0;
        await execBlock(loopFn.body, { vars: new Map(), parent: globalScope });
        if (token !== this.runToken) return;
        if (!delayCalledInSlice) {
          const ok = await this.sleepCancelable(this.minLoopYieldMs, token);
          if (!ok) return;
        }
      }
    } catch (err) {
      if (token !== this.runToken) return;
      const aErr = err instanceof ArduinoError ? err : new ArduinoError(String(err), 1);
      this.lastError = { message: aErr.message, line: aErr.line };
      this.running = false;
      this.emitStatus();
    }
  }
}
