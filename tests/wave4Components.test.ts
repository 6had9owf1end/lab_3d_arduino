import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
import { parseProjectJson, serializeProject } from '../src/core/ProjectSerializer';
import { ArduinoRunner } from '../src/physics/ArduinoRunner';
import { solveCircuit } from '../src/physics/MnaSolver';
import { SimulationEngine } from '../src/physics/SimulationEngine';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

async function main(): Promise<void> {
  await test('Autonomous 9V battery powers resistor + LED without Arduino wires', () => {
    const res = solveCircuit({
      powered: true,
      d13High: false,
      components: [
        { id: 'bat1', kind: 'battery_9v', pins: { leg_pos: 'hole_A1', leg_neg: 'hole_A2' } },
        { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_B1', leg_2: 'hole_B5' }, resistanceOhms: 330 },
        { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_C5', leg_cathode: 'hole_C6' } },
      ],
      wires: [{ id: 'w1', fromPinId: 'hole_D6', toPinId: 'hole_D2' }],
      burnedIds: new Set(),
    });
    assert.equal(res.shortCircuit, false);
    const expectedMa = ((9.0 - 2.0) / 340) * 1000; // ~20.59 mA
    assert.ok(Math.abs(res.leds.l1.currentMa - expectedMa) < 0.3, `Got ${res.leds.l1.currentMa}`);
    assert.ok(Math.abs(res.batteries.bat1.currentMa - expectedMa) < 0.3);

    // Direct short across 9V battery triggers SHORT_CIRCUIT
    const shorted = solveCircuit({
      powered: true,
      d13High: false,
      components: [
        { id: 'bat1', kind: 'battery_9v', pins: { leg_pos: 'hole_A1', leg_neg: 'hole_A2' } },
      ],
      wires: [{ id: 'w1', fromPinId: 'hole_B1', toPinId: 'hole_B2' }],
      burnedIds: new Set(),
    });
    assert.equal(shorted.shortCircuit, true);
  });

  await test('SPDT slide switch routes 9V power between leg_1 and leg_2', () => {
    const run = (pos: 0 | 1) =>
      solveCircuit({
        powered: true,
        d13High: false,
        components: [
          { id: 'bat1', kind: 'battery_9v', pins: { leg_pos: 'hole_A1', leg_neg: 'hole_A20' } },
          {
            id: 'sw1',
            kind: 'slide_switch',
            pins: { leg_1: 'hole_B2', leg_common: 'hole_B1', leg_2: 'hole_B3' },
            switchPosition: pos,
          },
          { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_C2', leg_2: 'hole_C6' }, resistanceOhms: 330 },
          { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_D6', leg_cathode: 'hole_D20' } },
          { id: 'r2', kind: 'resistor', pins: { leg_1: 'hole_C3', leg_2: 'hole_C10' }, resistanceOhms: 330 },
          { id: 'l2', kind: 'led', pins: { leg_anode: 'hole_D10', leg_cathode: 'hole_E20' } },
        ],
        wires: [],
        burnedIds: new Set(),
      });

    const p0 = run(0);
    assert.equal(p0.shortCircuit, false);
    assert.ok(p0.leds.l1.currentMa > 18, `Expected LED1 ON at pos 0, got ${p0.leds.l1.currentMa}`);
    assert.ok(p0.leds.l2.currentMa < 0.1, `Expected LED2 OFF at pos 0, got ${p0.leds.l2.currentMa}`);

    const p1 = run(1);
    assert.equal(p1.shortCircuit, false);
    assert.ok(p1.leds.l1.currentMa < 0.1, `Expected LED1 OFF at pos 1, got ${p1.leds.l1.currentMa}`);
    assert.ok(p1.leds.l2.currentMa > 18, `Expected LED2 ON at pos 1, got ${p1.leds.l2.currentMa}`);
  });

  await test('NPN transistor switches 9V DC motor from Arduino D9 pin and reverses direction on swap', () => {
    const build = (d9High: boolean, swapMotor = false) =>
      solveCircuit({
        powered: true,
        d13High: false,
        pinModes: { pin_D9: 'OUTPUT' },
        digitalStates: { pin_D9: d9High },
        components: [
          { id: 'bat1', kind: 'battery_9v', pins: { leg_pos: 'hole_A1', leg_neg: 'pin_GND_1' } },
          {
            id: 'mot1',
            kind: 'dc_motor',
            pins: swapMotor
              ? { leg_1: 'hole_B5', leg_2: 'hole_B1' }
              : { leg_1: 'hole_B1', leg_2: 'hole_B5' },
          },
          {
            id: 'q1',
            kind: 'transistor_npn',
            pins: { leg_c: 'hole_C5', leg_b: 'hole_C8', leg_e: 'pin_GND_1' },
          },
          { id: 'rb', kind: 'resistor', pins: { leg_1: 'pin_D9', leg_2: 'hole_D8' }, resistanceOhms: 1000 },
        ],
        wires: [],
        burnedIds: new Set(),
      });

    const off = build(false);
    assert.equal(off.shortCircuit, false);
    assert.equal(off.transistors.q1.conducting, false);
    assert.equal(off.dcMotors.mot1.spinning, false);
    assert.ok(Math.abs(off.dcMotors.mot1.currentMa) < 1);

    const on = build(true, false);
    assert.equal(on.shortCircuit, false);
    assert.equal(on.transistors.q1.conducting, true);
    assert.equal(on.dcMotors.mot1.spinning, true);
    assert.ok(on.dcMotors.mot1.currentMa > 150, `Expected ~178 mA, got ${on.dcMotors.mot1.currentMa}`);
    assert.ok(on.dcMotors.mot1.speedNorm > 0.8);

    const rev = build(true, true);
    assert.equal(rev.dcMotors.mot1.spinning, true);
    assert.ok(rev.dcMotors.mot1.currentMa < -150);
    assert.ok(rev.dcMotors.mot1.speedNorm < -0.8);
  });

  await test('NeoPixel 8 strip updates pixels from ArduinoRunner only when powered', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });
    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'neo1',
        kind: 'neopixel_8',
        pins: { leg_vcc: 'pin_5V', leg_din: 'pin_D6', leg_gnd: 'pin_GND_1' },
        rotationDeg: 0,
      });

      const sketch = `
        #include <Adafruit_NeoPixel.h>
        Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
        void setup() {
          strip.begin();
          strip.setPixelColor(0, 255, 0, 0);
          strip.setPixelColor(7, strip.Color(0, 128, 255));
          strip.show();
        }
        void loop() {}
      `;
      const start = runner.start(sketch);
      assert.equal(start.ok, true, start.error);
      await wait(30);

      const neo = engine.getState().neoPixels.neo1;
      assert.equal(neo.powered, true);
      assert.deepEqual(neo.pixels[0], [255, 0, 0]);
      assert.deepEqual(neo.pixels[7], [0, 128, 255]);
      assert.deepEqual(neo.pixels[3], [0, 0, 0]);

      // Clear turns all pixels off
      runner.start(`
        #include <Adafruit_NeoPixel.h>
        Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
        void setup() {
          strip.begin();
          strip.clear();
          strip.show();
        }
        void loop() {}
      `);
      await wait(30);
      assert.deepEqual(engine.getState().neoPixels.neo1.pixels[0], [0, 0, 0]);
      assert.deepEqual(engine.getState().neoPixels.neo1.pixels[7], [0, 0, 0]);

      // Unpowered strip stays dark even after show()
      bus.emitComponentUpdated({
        id: 'neo1',
        kind: 'neopixel_8',
        pins: { leg_vcc: 'hole_A30', leg_din: 'pin_D6', leg_gnd: 'pin_GND_1' },
      });
      runner.start(sketch);
      await wait(30);
      assert.equal(engine.getState().neoPixels.neo1.powered, false);
      assert.deepEqual(engine.getState().neoPixels.neo1.pixels[0], [0, 0, 0]);
    } finally {
      runner.dispose();
      engine.dispose();
    }
  });

  await test('ProjectSerializer preserves Wave 4 kinds and switchPosition', () => {
    const raw = serializeProject(
      {
        components: [
          {
            kind: 'slide_switch',
            pins: { leg_1: 'hole_A1', leg_common: 'hole_A2', leg_2: 'hole_A3' },
            rotationDeg: 0,
            switchPosition: 1,
          },
          { kind: 'battery_9v', pins: { leg_pos: 'hole_B1', leg_neg: 'hole_B2' }, rotationDeg: 0 },
          { kind: 'dc_motor', pins: { leg_1: 'hole_C1', leg_2: 'hole_C2' }, rotationDeg: 0 },
          {
            kind: 'transistor_npn',
            pins: { leg_e: 'hole_D1', leg_b: 'hole_D2', leg_c: 'hole_D3' },
            rotationDeg: 0,
          },
          {
            kind: 'neopixel_8',
            pins: { leg_vcc: 'hole_E1', leg_din: 'hole_E2', leg_gnd: 'hole_E3' },
            rotationDeg: 0,
          },
        ],
        wires: [],
      },
      '',
    );
    const parsed = parseProjectJson(raw);
    assert.equal(parsed.components.length, 5);
    assert.equal(parsed.components[0].switchPosition, 1);
  });

  console.log(`\nALL ${passed} WAVE 4 COMPONENT TESTS PASSED.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
