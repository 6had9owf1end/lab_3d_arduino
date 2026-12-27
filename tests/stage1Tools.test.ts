import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
import { HistoryManager } from '../src/core/HistoryManager';
import { parseProjectJson, serializeProject } from '../src/core/ProjectSerializer';
import type { WorkbenchSnapshot } from '../src/core/types';
import { ArduinoRunner } from '../src/physics/ArduinoRunner';
import { SimulationEngine } from '../src/physics/SimulationEngine';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

async function main(): Promise<void> {
  // 1. analogRead(A0) reads real MNA voltage from potentiometer (0%, 50%, 100%)
  await test('analogRead(A0) converts potentiometer divider voltage to 0..1023', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });
    const serialLines: string[] = [];
    const unsub = bus.onSerialOutput((e) => {
      if (e.newline) serialLines.push(e.text);
    });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'pot_1',
        kind: 'potentiometer',
        pins: { leg_left: 'pin_5V', leg_wiper: 'pin_A0', leg_right: 'pin_GND_1' },
        rotationDeg: 0,
        potPosition: 0.5,
      });

      const sketch = `
        void setup() {
          Serial.begin(9600);
          Serial.println(analogRead(A0));
        }
        void loop() {}
      `;

      // 50% -> ~2.5 V -> ~512
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      const mid = Number(serialLines[serialLines.length - 1]);
      assert.ok(mid >= 505 && mid <= 518, `Expected ~512 at 50%, got ${mid}`);

      // Move pot to 0% -> leg_left (5V) is close to wiper -> ~1023
      bus.emitComponentUpdated({ id: 'pot_1', kind: 'potentiometer', potPosition: 0.0 });
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      const lowR = Number(serialLines[serialLines.length - 1]);
      assert.ok(lowR >= 1020, `Expected ~1023 at potPosition=0, got ${lowR}`);

      // Move pot to 100% -> leg_right (GND) is close to wiper -> ~0
      bus.emitComponentUpdated({ id: 'pot_1', kind: 'potentiometer', potPosition: 1.0 });
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      const highR = Number(serialLines[serialLines.length - 1]);
      assert.ok(highR <= 3, `Expected ~0 at potPosition=1, got ${highR}`);
    } finally {
      unsub();
      runner.dispose();
      engine.dispose();
    }
  });

  // 2. digitalRead(2) reads tactile button with INPUT_PULLUP and external pull-down
  await test('digitalRead(2) detects tactile button press with INPUT_PULLUP and pull-down', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });
    const readings: number[] = [];
    const unsub = bus.onSerialOutput((e) => {
      if (e.newline) readings.push(Number(e.text));
    });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'btn_1',
        kind: 'button',
        pins: { leg_1a: 'pin_D2', leg_1b: 'hole_A1', leg_2a: 'pin_GND_1', leg_2b: 'hole_A2' },
        rotationDeg: 0,
        pressed: false,
      });

      const pullupSketch = `
        void setup() {
          pinMode(2, INPUT_PULLUP);
          delay(200);
          Serial.println(digitalRead(2));
        }
        void loop() {}
      `;

      // Released with INPUT_PULLUP -> HIGH (1)
      assert.equal(runner.start(pullupSketch).ok, true);
      await wait(35);
      assert.equal(readings[readings.length - 1], 1);

      // Pressed -> shorted to GND -> LOW (0)
      bus.emitComponentUpdated({ id: 'btn_1', kind: 'button', pressed: true });
      assert.equal(runner.start(pullupSketch).ok, true);
      await wait(35);
      assert.equal(readings[readings.length - 1], 0);
    } finally {
      unsub();
      runner.dispose();
      engine.dispose();
    }
  });

  // 3. analogWrite(9, value) + map() smoothly dims LED
  await test('analogWrite(9, value) and map() adjust LED current on PWM pin', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'res_1',
        kind: 'resistor',
        pins: { leg_1: 'pin_D9', leg_2: 'hole_A5' },
        rotationDeg: 0,
        resistanceOhms: 220,
      });
      bus.emitComponentPlaced({
        id: 'led_1',
        kind: 'led',
        pins: { leg_anode: 'hole_B5', leg_cathode: 'pin_GND_1' },
        rotationDeg: 0,
      });

      assert.equal(
        runner.start(`
          void setup() {
            pinMode(9, OUTPUT);
            int half = map(512, 0, 1024, 0, 255);
            analogWrite(9, half);
          }
          void loop() {}
        `).ok,
        true,
      );
      await wait(25);
      const halfMa = engine.getState().leds.led_1.currentMa;
      assert.ok(halfMa > 1.5 && halfMa < 4.0, `Expected dim LED (~2.1 mA), got ${halfMa}`);

      assert.equal(
        runner.start(`
          void setup() {
            pinMode(9, OUTPUT);
            analogWrite(9, 255);
          }
          void loop() {}
        `).ok,
        true,
      );
      await wait(25);
      const fullMa = engine.getState().leds.led_1.currentMa;
      assert.ok(fullMa > 12.5 && fullMa < 14.0, `Expected full LED (~13.0 mA), got ${fullMa}`);
      assert.ok(fullMa > halfMa * 3, 'Full PWM current should be much higher than half PWM');
    } finally {
      runner.dispose();
      engine.dispose();
    }
  });

  // 4. tone(8, 440) / noTone(8) propagates frequency through resistor to buzzer
  await test('tone(8, 440) and noTone(8) control buzzer frequency and active state', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'res_b',
        kind: 'resistor',
        pins: { leg_1: 'pin_D8', leg_2: 'hole_A10' },
        rotationDeg: 0,
        resistanceOhms: 100,
      });
      bus.emitComponentPlaced({
        id: 'bz_1',
        kind: 'buzzer',
        pins: { leg_pos: 'hole_B10', leg_neg: 'pin_GND_1' },
        rotationDeg: 0,
      });

      assert.equal(
        runner.start(`
          void setup() {
            tone(8, 440);
          }
          void loop() {}
        `).ok,
        true,
      );
      await wait(25);
      assert.equal(engine.getState().buzzers.bz_1.active, true);
      assert.equal(engine.getState().buzzers.bz_1.frequencyHz, 440);

      // noTone silences buzzer
      assert.equal(
        runner.start(`
          void setup() {
            tone(8, 440);
            delay(200);
            noTone(8);
          }
          void loop() {}
        `).ok,
        true,
      );
      await wait(45);
      assert.equal(engine.getState().buzzers.bz_1.active, false);
      assert.equal(engine.getState().buzzers.bz_1.frequencyHz, undefined);
    } finally {
      runner.dispose();
      engine.dispose();
    }
  });

  // 5. Serial.begin / Serial.print / Serial.println
  await test('Serial.begin, Serial.print, and Serial.println emit ordered events', async () => {
    const bus = new EventBus();
    const runner = new ArduinoRunner(bus, { timeScale: 0.01 });
    const chunks: string[] = [];
    const unsub = bus.onSerialOutput((e) => chunks.push(e.newline ? `${e.text}\n` : e.text));

    try {
      const res = runner.start(`
        void setup() {
          Serial.begin(9600);
          Serial.print("A0=");
          Serial.println(512);
          Serial.println("OK");
        }
        void loop() {}
      `);
      assert.equal(res.ok, true);
      await wait(25);
      assert.equal(chunks.join(''), 'A0=512\nOK\n');
    } finally {
      unsub();
      runner.dispose();
    }
  });

  // 6. HistoryManager Undo / Redo, dedup, redo clear, and maxSteps cap
  await test('HistoryManager supports undo/redo, dedup, redo clear, and maxSteps cap', () => {
    const hm = new HistoryManager(3);
    const snap = (n: number): WorkbenchSnapshot => ({
      components:
        n === 0
          ? []
          : [
              {
                kind: 'resistor',
                pins: { leg_1: `hole_A${n}`, leg_2: `hole_A${n + 4}` },
                rotationDeg: 0,
                resistanceOhms: 220,
              },
            ],
      wires: [],
    });

    hm.reset(snap(0));
    assert.equal(hm.canUndo(), false);
    assert.equal(hm.canRedo(), false);

    // Duplicate push ignored
    assert.equal(hm.push(snap(0)), false);

    hm.push(snap(1));
    hm.push(snap(2));
    hm.push(snap(3));
    hm.push(snap(4)); // Trims snap(0) because maxSteps = 3
    assert.equal(hm.canUndo(), true);

    assert.equal(hm.undo()?.components[0].pins.leg_1, 'hole_A3');
    assert.equal(hm.undo()?.components[0].pins.leg_1, 'hole_A2');
    assert.equal(hm.undo()?.components[0].pins.leg_1, 'hole_A1');
    assert.equal(hm.undo(), null); // snap(0) was evicted

    assert.equal(hm.redo()?.components[0].pins.leg_1, 'hole_A2');
    // New push clears redo branch
    hm.push(snap(9));
    assert.equal(hm.canRedo(), false);
    assert.equal(hm.getPresent().components[0].pins.leg_1, 'hole_A9');
  });

  // 7. ProjectSerializer round-trip and validation
  await test('ProjectSerializer round-trips full project and rejects invalid JSON', () => {
    const snap: WorkbenchSnapshot = {
      components: [
        {
          kind: 'led',
          pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' },
          rotationDeg: 90,
          ledColor: 'green',
        },
        {
          kind: 'ldr',
          pins: { leg_1: 'hole_A1', leg_2: 'hole_A3' },
          rotationDeg: 0,
          lightLevel: 0.25,
        },
      ],
      wires: [{ fromPinId: 'pin_D9', toPinId: 'hole_A5', color: 'blue' }],
    };
    const code = 'void setup() {}\nvoid loop() {}\n';
    const raw = serializeProject(snap, code);
    const parsed = parseProjectJson(raw);

    assert.equal(parsed.version, 1);
    assert.deepEqual(parsed.components, snap.components);
    assert.deepEqual(parsed.wires, snap.wires);
    assert.equal(parsed.code, code);

    assert.throws(() => parseProjectJson('{bad json'));
    assert.throws(() => parseProjectJson(JSON.stringify({ components: [{ kind: 'banana', pins: {} }], wires: [] })));
  });

  console.log(`\nALL ${passed} STAGE 1 TOOLS TESTS PASSED.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
