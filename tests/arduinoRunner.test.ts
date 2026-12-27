import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
import { ArduinoRunner, SKETCH_TEMPLATES } from '../src/physics/ArduinoRunner';
import { SimulationEngine } from '../src/physics/SimulationEngine';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

async function main(): Promise<void> {
  // 1. Multi-pin MNA (D0..D13): OUTPUT drives LED, INPUT floats, LED_L mirrors D13
  await test('Multi-pin MNA supports D11 OUTPUT HIGH/LOW, INPUT float, and LED_L mirrors D13', () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    try {
      engine.setRunning(true);
      // Wire LED on D11 through 220Ω resistor to GND
      bus.emitComponentPlaced({
        id: 'res_g',
        kind: 'resistor',
        pins: { leg_1: 'pin_D11', leg_2: 'hole_A1' },
        rotationDeg: 0,
        resistanceOhms: 220,
      });
      bus.emitComponentPlaced({
        id: 'led_g',
        kind: 'led',
        pins: { leg_anode: 'hole_B1', leg_cathode: 'pin_GND_1' },
        rotationDeg: 0,
      });

      // Initially D11 is INPUT -> LED OFF even if digitalWrite sets state true
      bus.emitDigitalWrite({ pin: 11, pinId: 'pin_D11', high: true });
      assert.equal(engine.getState().pinModes.pin_D11, 'INPUT');
      assert.equal(engine.getState().leds.led_g.status, 'OFF');
      assert.equal(engine.getState().arduinoLedL, false);

      // Switching D11 to OUTPUT powers LED
      bus.emitDigitalPinMode({ pin: 11, pinId: 'pin_D11', mode: 'OUTPUT' });
      assert.equal(engine.getState().pinModes.pin_D11, 'OUTPUT');
      assert.equal(engine.getState().leds.led_g.status, 'NORMAL');
      assert.ok(engine.getState().leds.led_g.currentMa > 10);
      assert.equal(engine.getState().arduinoLedL, false);

      // D13 mirrors to onboard LED_L
      bus.emitDigitalPinMode({ pin: 13, pinId: 'pin_D13', mode: 'OUTPUT' });
      bus.emitDigitalWrite({ pin: 13, pinId: 'pin_D13', high: true });
      assert.equal(engine.getState().arduinoLedL, true);

      // D11 LOW turns LED OFF
      bus.emitDigitalWrite({ pin: 11, pinId: 'pin_D11', high: false });
      assert.equal(engine.getState().leds.led_g.status, 'OFF');
      assert.equal(engine.getState().leds.led_g.currentMa, 0);
    } finally {
      engine.dispose();
    }
  });

  // 2. Traffic light sketch transitions D13/D12/D11 properly
  await test('Traffic light template toggles D13, D12, D11 and drives SimulationEngine LEDs', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 5 });
    const traffic = SKETCH_TEMPLATES.find((t) => t.id === 'traffic')!;

    const states: string[] = [];
    const record = () => {
      const s = engine.getState();
      const key = `${s.digitalStates.pin_D13 ? 1 : 0}${s.digitalStates.pin_D12 ? 1 : 0}${s.digitalStates.pin_D11 ? 1 : 0}`;
      if (states[states.length - 1] !== key) states.push(key);
    };
    const unsub = bus.onSimulationStateChanged(record);

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({ id: 'res_r', kind: 'resistor', pins: { leg_1: 'pin_D13', leg_2: 'hole_A1' }, rotationDeg: 0, resistanceOhms: 220 });
      bus.emitComponentPlaced({ id: 'led_r', kind: 'led', pins: { leg_anode: 'hole_B1', leg_cathode: 'pin_GND_1' }, rotationDeg: 0 });
      const res = runner.start(traffic.code);
      assert.equal(res.ok, true);

      // Verify initial RED phase activates led_r cleanly in SimulationEngine
      await wait(10);
      assert.equal(engine.getState().digitalStates.pin_D13, true);
      assert.equal(engine.getState().leds.led_r.status, 'NORMAL');

      // Wait enough for a full cycle even with ~15ms Windows timer granularity (10 delays * ~15ms)
      await wait(320);
      runner.stop();

      // Verify phases in order: Red (100) -> Red+Yellow (110) -> Green (001) -> 3x blinking Green -> Yellow (010)
      const iRed = states.indexOf('100');
      const iRY = states.indexOf('110', iRed);
      const iGreen = states.indexOf('001', iRY);
      const iYellow = states.indexOf('010', iGreen);
      assert.ok(iRed >= 0, `Missing RED (100) in ${states.join(',')}`);
      assert.ok(iRY > iRed, `Missing RED+YELLOW (110) after RED in ${states.join(',')}`);
      assert.ok(iGreen > iRY, `Missing GREEN (001) after RED+YELLOW in ${states.join(',')}`);
      assert.ok(iYellow > iGreen, `Missing YELLOW (010) after GREEN in ${states.join(',')}`);
      const greenCount = states.slice(iGreen, iYellow).filter((s) => s === '001').length;
      assert.ok(greenCount >= 4, `Expected >=4 GREEN pulses (initial + 3 blinks), got ${greenCount} in ${states.join(',')}`);
      assert.equal(runner.isRunning(), false);
    } finally {
      unsub();
      runner.stop();
      engine.dispose();
    }
  });

  // 3. for loop and if/else execution
  await test('Runner executes for loops and if/else conditions in exact order', async () => {
    const bus = new EventBus();
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 40 });
    const writes: string[] = [];
    const unsub = bus.onDigitalWrite((e) => writes.push(`D${e.pin}:${e.high ? 1 : 0}`));

    const sketch = `
      void setup() {
        pinMode(10, OUTPUT);
        pinMode(9, OUTPUT);
        for (int i = 0; i < 4; i++) {
          if (i % 2 == 0) {
            digitalWrite(10, HIGH);
          } else {
            digitalWrite(9, HIGH);
          }
          delay(200);
        }
      }
      void loop() {}
    `;

    try {
      const res = runner.start(sketch);
      assert.equal(res.ok, true);
      await wait(45);
      runner.stop();
      assert.deepEqual(writes, ['D10:1', 'D9:1', 'D10:1', 'D9:1']);
    } finally {
      unsub();
      runner.stop();
    }
  });

  // 4. stop() halts immediately and emits zero pin events afterwards
  await test('stop() immediately cancels pending delay() and stops pin changes', async () => {
    const bus = new EventBus();
    const runner = new ArduinoRunner(bus, { timeScale: 1.0, resetPinsOnStop: false });
    let writesAfterStop = 0;
    let stopped = false;
    const unsub = bus.onDigitalWrite(() => {
      if (stopped) writesAfterStop++;
    });

    const blink = `
      void setup() { pinMode(13, OUTPUT); }
      void loop() {
        digitalWrite(13, HIGH);
        delay(30);
        digitalWrite(13, LOW);
        delay(30);
      }
    `;

    try {
      assert.equal(runner.start(blink).ok, true);
      await wait(10);
      runner.stop(false);
      stopped = true;
      assert.equal(runner.isRunning(), false);

      await wait(90);
      assert.equal(writesAfterStop, 0, 'No digitalWrite events should fire after stop()');
    } finally {
      unsub();
      runner.stop();
    }
  });

  // 5. Syntax error returns clear message with exact 1-based line number
  await test('Syntax error reports Russian message with accurate line number', () => {
    const bus = new EventBus();
    const runner = new ArduinoRunner(bus);
    const bad = `const int LED = 13;

void setup() {
  pinMode(LED, OUTPUT)
}

void loop() {}
`;
    const res = runner.start(bad);
    assert.equal(res.ok, false);
    assert.equal(res.line, 5); // Missing ';' caught at closing '}' on line 5
    assert.ok(res.error?.includes('Строка'), `Expected line prefix in error: ${res.error}`);
    assert.equal(runner.isRunning(), false);
  });

  console.log(`\nALL ${passed} ARDUINO RUNNER TESTS PASSED.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
