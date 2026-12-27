import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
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
  // 1. Servo SG90 power check + Servo.attach/write
  await test('Servo SG90 requires 5V+GND power and responds to Servo.write(angle)', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01 });

    try {
      engine.setRunning(true);
      // Unpowered servo (no 5V)
      bus.emitComponentPlaced({
        id: 'servo_1',
        kind: 'servo',
        pins: { leg_gnd: 'pin_GND_1', leg_vcc: 'hole_A1', leg_sig: 'pin_D9' },
        rotationDeg: 0,
      });

      const sketch = `
        #include <Servo.h>
        Servo s;
        void setup() {
          s.attach(9);
          s.write(135);
        }
        void loop() {}
      `;
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      assert.equal(engine.getState().servos.servo_1.powered, false);
      assert.equal(engine.getState().servos.servo_1.angle, 0);

      // Connect VCC to 5V -> immediately powers up and moves to 135°
      bus.emitWireConnected({ id: 'w_vcc', fromPinId: 'pin_5V', toPinId: 'hole_A1', color: 'red' });
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      assert.equal(engine.getState().servos.servo_1.powered, true);
      assert.equal(engine.getState().servos.servo_1.angle, 135);
    } finally {
      runner.dispose();
      engine.dispose();
    }
  });

  // 2. HC-SR04 pulseIn returns distanceCm * 58 after trig pulse
  await test('HC-SR04 pulseIn(echoPin, HIGH) returns distanceCm * 58 when powered and triggered', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01 });
    const lines: string[] = [];
    const unsub = bus.onSerialOutput((e) => { if (e.newline) lines.push(e.text); });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'hc_1',
        kind: 'hcsr04',
        pins: { leg_vcc: 'pin_5V', leg_trig: 'pin_D7', leg_echo: 'pin_D6', leg_gnd: 'pin_GND_1' },
        rotationDeg: 0,
        distanceCm: 25,
      });

      const sketch = `
        void setup() {
          pinMode(7, OUTPUT);
          pinMode(6, INPUT);
          digitalWrite(7, HIGH);
          delayMicroseconds(10);
          digitalWrite(7, LOW);
          long dur = pulseIn(6, HIGH);
          Serial.begin(9600);
          Serial.println(dur);
        }
        void loop() {}
      `;
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      assert.equal(Number(lines[0]), 25 * 58);

      // Update distance to 120 cm
      bus.emitComponentUpdated({ id: 'hc_1', kind: 'hcsr04', distanceCm: 120 });
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      assert.equal(Number(lines[1]), 120 * 58);
    } finally {
      unsub();
      runner.dispose();
      engine.dispose();
    }
  });

  // 3. IR Obstacle sensor outputs LOW (0 V) when detected and HIGH (5 V) when clear
  await test('IR obstacle sensor drives OUT LOW on obstacle and HIGH when clear', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01 });
    const out: number[] = [];
    const unsub = bus.onSerialOutput((e) => { if (e.newline) out.push(Number(e.text)); });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'obs_1',
        kind: 'ir_obstacle',
        pins: { leg_out: 'pin_D2', leg_gnd: 'pin_GND_1', leg_vcc: 'pin_5V' },
        rotationDeg: 0,
        obstacleDetected: false,
      });

      const readSketch = `
        void setup() {
          pinMode(2, INPUT);
          Serial.println(digitalRead(2));
        }
        void loop() {}
      `;
      assert.equal(engine.getState().irObstacles.obs_1.outputHigh, true);
      assert.equal(runner.start(readSketch).ok, true);
      await wait(25);
      assert.equal(out[0], 1);

      bus.emitComponentUpdated({ id: 'obs_1', kind: 'ir_obstacle', obstacleDetected: true });
      assert.equal(engine.getState().irObstacles.obs_1.outputHigh, false);
      assert.equal(runner.start(readSketch).ok, true);
      await wait(25);
      assert.equal(out[1], 0);
    } finally {
      unsub();
      runner.dispose();
      engine.dispose();
    }
  });

  // 4. IR Receiver decodes virtual remote button command
  await test('IR Receiver decodes IrReceiver.decode()/decodedIRData.command and irRead(pin)', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01, minLoopYieldMs: 10 });
    const codes: number[] = [];
    const unsub = bus.onSerialOutput((e) => { if (e.newline) codes.push(Number(e.text)); });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'ir_1',
        kind: 'ir_receiver',
        pins: { leg_out: 'pin_D11', leg_gnd: 'pin_GND_1', leg_vcc: 'pin_5V' },
        rotationDeg: 0,
      });

      const sketch = `
        void setup() {
          IrReceiver.begin(11);
          Serial.begin(9600);
        }
        void loop() {
          if (IrReceiver.decode()) {
            Serial.println(IrReceiver.decodedIRData.command);
            IrReceiver.resume();
          }
          delay(200);
        }
      `;
      assert.equal(runner.start(sketch).ok, true);
      await wait(15);
      bus.emitIrCode({ code: 0x45, label: '⏻' });
      await wait(35);
      assert.equal(codes[0], 0x45);
      runner.stop();

      // irRead(11) helper
      assert.equal(
        runner.start(`
          void setup() { Serial.begin(9600); }
          void loop() {
            int c = irRead(11);
            if (c != 0) Serial.println(c);
            delay(200);
          }
        `).ok,
        true,
      );
      await wait(15);
      bus.emitIrCode({ code: 0x40, label: 'OK' });
      await wait(35);
      assert.equal(codes[1], 0x40);
    } finally {
      unsub();
      runner.dispose();
      engine.dispose();
    }
  });

  // 5. LCD 1602 I2C validates power + A4/A5 and updates 2x16 text lines
  await test('LCD 1602 I2C updates backlight and 2x16 lines when wired to 5V/GND/A4/A5', async () => {
    const bus = new EventBus();
    const engine = new SimulationEngine(bus);
    const runner = new ArduinoRunner(bus, { timeScale: 0.01 });

    try {
      engine.setRunning(true);
      bus.emitComponentPlaced({
        id: 'lcd_1',
        kind: 'lcd1602',
        pins: { leg_gnd: 'pin_GND_1', leg_vcc: 'pin_5V', leg_sda: 'pin_A4', leg_scl: 'pin_A5' },
        rotationDeg: 0,
      });

      const sketch = `
        #include <LiquidCrystal_I2C.h>
        LiquidCrystal_I2C lcd(0x27, 16, 2);
        void setup() {
          lcd.init();
          lcd.backlight();
          lcd.setCursor(0, 0);
          lcd.print("Hello Arduino");
          lcd.setCursor(2, 1);
          lcd.print(42);
        }
        void loop() {}
      `;
      assert.equal(runner.start(sketch).ok, true);
      await wait(25);
      const lcd = engine.getState().lcds.lcd_1;
      assert.equal(lcd.powered, true);
      assert.equal(lcd.i2cConnected, true);
      assert.equal(lcd.backlight, true);
      assert.equal(lcd.lines[0].trimEnd(), 'Hello Arduino');
      assert.equal(lcd.lines[1].trimEnd(), '  42');

      // Clear command resets both lines
      bus.emitLcdCommand({ type: 'clear' });
      assert.equal(engine.getState().lcds.lcd_1.lines[0], '                ');
      assert.equal(engine.getState().lcds.lcd_1.lines[1], '                ');
    } finally {
      runner.dispose();
      engine.dispose();
    }
  });

  console.log(`\nALL ${passed} WAVE 3 COMPONENT TESTS PASSED.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
