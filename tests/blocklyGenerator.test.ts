import assert from 'node:assert/strict';
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as RuLocale from 'blockly/msg/ru';
import { registerArduinoBlocks } from '../src/blocks/arduinoBlocks';
import { generateArduinoCode, sanitizeCppIdentifier } from '../src/blocks/arduinoGenerator';
import { BLOCKLY_PRESETS } from '../src/blocks/blocklyPresets';
import { EventBus } from '../src/core/EventBus';
import { parseProjectJson, serializeProject } from '../src/core/ProjectSerializer';
import { ArduinoRunner, parseArduinoSketch } from '../src/physics/ArduinoRunner';
import { SimulationEngine } from '../src/physics/SimulationEngine';

Blockly.setLocale(RuLocale as unknown as Record<string, string>);
registerArduinoBlocks();

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

function generateFromState(state: Record<string, unknown>): string {
  const ws = new Blockly.Workspace();
  try {
    Blockly.serialization.workspaces.load(state, ws);
    return generateArduinoCode(ws);
  } finally {
    ws.dispose();
  }
}

async function main(): Promise<void> {
  await test('Blink preset generates valid C++ and toggles D13 in ArduinoRunner', async () => {
    const code = generateFromState(BLOCKLY_PRESETS.blink);
    assert.ok(code.includes('pinMode(13, OUTPUT);'), code);
    assert.ok(code.includes('digitalWrite(13, HIGH);'), code);
    assert.ok(code.includes('digitalWrite(13, LOW);'), code);
    assert.ok(code.includes('delay(800);'), code);

    const bus = new EventBus();
    const runner = new ArduinoRunner(bus, { timeScale: 0.015, minLoopYieldMs: 10 });
    const d13Events: boolean[] = [];
    const unsub = bus.onDigitalWrite((e) => {
      if (e.pin === 13) d13Events.push(e.high);
    });

    try {
      const res = runner.start(code);
      assert.equal(res.ok, true, res.error);
      await wait(120);
      assert.ok(d13Events.includes(true), 'Expected D13 HIGH event');
      assert.ok(d13Events.includes(false), 'Expected D13 LOW event');
    } finally {
      unsub();
      runner.dispose();
    }
  });

  await test('Traffic light preset generates D11-D13 outputs and repeat loop', async () => {
    const code = generateFromState(BLOCKLY_PRESETS.traffic);
    assert.ok(code.includes('pinMode(11, OUTPUT);'), code);
    assert.ok(code.includes('pinMode(12, OUTPUT);'), code);
    assert.ok(code.includes('pinMode(13, OUTPUT);'), code);
    assert.ok(code.includes('for (int i = 0; i < 3; i++)'), code);
    assert.ok(code.includes('delay(2000);'), code);

    parseArduinoSketch(code);

    const bus = new EventBus();
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });
    const pinsHigh = new Set<number>();
    const unsub = bus.onDigitalWrite((e) => {
      if (e.high) pinsHigh.add(e.pin);
    });
    try {
      const res = runner.start(code);
      assert.equal(res.ok, true, res.error);
      await wait(240);
      assert.ok(pinsHigh.has(13), 'Expected D13 red HIGH');
      assert.ok(pinsHigh.has(12), 'Expected D12 yellow HIGH');
      assert.ok(pinsHigh.has(11), 'Expected D11 green HIGH');
    } finally {
      unsub();
      runner.dispose();
    }
  });

  await test('Nightlight preset reads A0, logs Serial, and drives LED in SimulationEngine', async () => {
    const code = generateFromState(BLOCKLY_PRESETS.nightlight);
    assert.ok(code.includes('int svet = 0;'), code);
    assert.ok(code.includes('Serial.begin(9600);'), code);
    assert.ok(code.includes('analogRead(A0)'), code);
    assert.ok(code.includes('Serial.println(svet);'), code);
    assert.ok(code.includes('if (svet < 400)'), code);
    assert.ok(code.includes('} else {'), code);

    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.02, minLoopYieldMs: 10 });
    const serialLines: string[] = [];
    const unsub = bus.onSerialOutput((e) => {
      if (e.newline) serialLines.push(e.text);
    });

    try {
      engine.setRunning(true);
      // Voltage divider: 5V -> LDR -> A0 -> 10kΩ -> GND
      bus.emitComponentPlaced({
        id: 'ldr_1',
        kind: 'ldr',
        pins: { leg_1: 'pin_5V', leg_2: 'pin_A0' },
        rotationDeg: 0,
        lightLevel: 0.0, // dark -> 100kΩ -> A0 ≈ 0.45 V -> ~93 < 400
      });
      bus.emitComponentPlaced({
        id: 'r_div',
        kind: 'resistor',
        pins: { leg_1: 'pin_A0', leg_2: 'pin_GND_1' },
        rotationDeg: 0,
        resistanceOhms: 10_000,
      });

      assert.equal(runner.start(code).ok, true);
      await wait(60);
      assert.equal(engine.getState().d13High, true, 'LED should be ON in darkness');
      assert.ok(serialLines.length >= 1, 'Expected Serial.println output');

      // Bright day -> LDR = 500Ω -> A0 ≈ 4.76 V -> ~974 >= 400
      bus.emitComponentUpdated({ id: 'ldr_1', kind: 'ldr', lightLevel: 1.0 });
      await wait(60);
      assert.equal(engine.getState().d13High, false, 'LED should turn OFF in bright light');
    } finally {
      unsub();
      runner.dispose();
      engine.dispose();
    }
  });

  await test('Barrier preset uses HC-SR04 helper function with return value and Servo', async () => {
    const code = generateFromState(BLOCKLY_PRESETS.barrier);
    assert.ok(code.includes('#include <Servo.h>'), code);
    assert.ok(code.includes('Servo servo_9;'), code);
    assert.ok(code.includes('servo_9.attach(9);'), code);
    assert.ok(code.includes('long readUltrasonicDistance(int triggerPin, int echoPin)'), code);
    assert.ok(code.includes('return pulseIn(echoPin, HIGH) / 58;'), code);

    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.02, minLoopYieldMs: 10 });
    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'hc_1',
        kind: 'hcsr04',
        pins: { leg_vcc: 'pin_5V', leg_gnd: 'pin_GND_1', leg_trig: 'pin_D7', leg_echo: 'pin_D6' },
        rotationDeg: 0,
        distanceCm: 15,
      });
      bus.emitComponentPlaced({
        id: 'srv_1',
        kind: 'servo',
        pins: { leg_vcc: 'pin_5V', leg_gnd: 'pin_GND_1', leg_sig: 'pin_D9' },
        rotationDeg: 0,
      });

      const res = runner.start(code);
      assert.equal(res.ok, true, res.error);
      await wait(80);
      assert.equal(engine.getState().servos.srv_1.angle, 90, 'Servo should open to 90° at 15 cm');

      bus.emitComponentUpdated({ id: 'hc_1', kind: 'hcsr04', distanceCm: 120 });
      await wait(80);
      assert.equal(engine.getState().servos.srv_1.angle, 0, 'Servo should close to 0° at 120 cm');
    } finally {
      runner.dispose();
      engine.dispose();
    }
  });

  await test('Additional blocks generate valid C++ (LCD, dimmer/map, tone, irRead, while, Cyrillic vars)', () => {
    const lcdCode = generateFromState(BLOCKLY_PRESETS.lcd_smart);
    assert.ok(lcdCode.includes('#include <LiquidCrystal_I2C.h>'), lcdCode);
    assert.ok(lcdCode.includes('lcd.init();'), lcdCode);
    assert.ok(lcdCode.includes('lcd.backlight();'), lcdCode);
    assert.ok(lcdCode.includes('lcd.setCursor(0, 0);'), lcdCode);
    assert.ok(lcdCode.includes('lcd.print("Arduino 3D Lab");'), lcdCode);
    assert.ok(lcdCode.includes('counter += 1;'), lcdCode);
    parseArduinoSketch(lcdCode);

    const dimmerCode = generateFromState(BLOCKLY_PRESETS.dimmer);
    assert.ok(dimmerCode.includes('map(raw, 0, 1023, 0, 255)'), dimmerCode);
    assert.ok(dimmerCode.includes('analogWrite(9, brightness);'), dimmerCode);
    parseArduinoSketch(dimmerCode);

    assert.equal(sanitizeCppIdentifier('яркость'), 'yarkost');
    assert.equal(sanitizeCppIdentifier('свет'), 'svet');
    assert.equal(sanitizeCppIdentifier('123 пин'), 'v_123_pin');

    const extraCode = generateFromState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup_loop',
            inputs: {
              LOOP: {
                block: {
                  type: 'controls_whileUntil',
                  fields: { MODE: 'WHILE' },
                  inputs: {
                    BOOL: {
                      block: {
                        type: 'logic_compare',
                        fields: { OP: 'GT' },
                        inputs: {
                          A: { block: { type: 'arduino_ir_read', fields: { PIN: '2' } } },
                          B: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
                        },
                      },
                    },
                    DO: {
                      block: {
                        type: 'arduino_tone',
                        fields: { PIN: '8' },
                        inputs: {
                          FREQ: { shadow: { type: 'math_number', fields: { NUM: 440 } } },
                          DURATION: { shadow: { type: 'math_number', fields: { NUM: 200 } } },
                        },
                        next: {
                          block: {
                            type: 'arduino_no_tone',
                            fields: { PIN: '8' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    });
    assert.ok(extraCode.includes('while (irRead(2) > 0)'), extraCode);
    assert.ok(extraCode.includes('tone(8, 440, 200);'), extraCode);
    assert.ok(extraCode.includes('noTone(8);'), extraCode);
    parseArduinoSketch(extraCode);
  });

  await test('ProjectSerializer preserves codeMode and blocklyState round-trip', () => {
    const raw = serializeProject(
      { components: [], wires: [] },
      generateFromState(BLOCKLY_PRESETS.blink),
      { codeMode: 'blocks_text', blocklyState: BLOCKLY_PRESETS.blink },
    );
    const parsed = parseProjectJson(raw);
    assert.equal(parsed.codeMode, 'blocks_text');
    assert.deepEqual(parsed.blocklyState, BLOCKLY_PRESETS.blink);
  });

  console.log(`\nALL ${passed} BLOCKLY GENERATOR TESTS PASSED.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
