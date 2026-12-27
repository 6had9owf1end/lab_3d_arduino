import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
import { SimulationEngine } from '../src/physics/SimulationEngine';
import {
  formatResistance,
  getResistorBands,
} from '../src/utils/resistorColorCode';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

const BLACK = '#18181b';
const BROWN = '#78350f';
const RED = '#dc2626';
const ORANGE = '#ea580c';
const YELLOW = '#eab308';
const GREEN = '#16a34a';
const BLUE = '#2563eb';
const VIOLET = '#7c3aed';
const GOLD = '#d4af37';

test('getResistorBands returns exact IEC 60062 colors (10 Ω – 10 MΩ)', () => {
  assert.deepEqual(getResistorBands(10), [BROWN, BLACK, BLACK, GOLD]);
  assert.deepEqual(getResistorBands(220), [RED, RED, BROWN, GOLD]);
  assert.deepEqual(getResistorBands(330), [ORANGE, ORANGE, BROWN, GOLD]);
  assert.deepEqual(getResistorBands(1000), [BROWN, BLACK, RED, GOLD]);
  assert.deepEqual(getResistorBands(4700), [YELLOW, VIOLET, RED, GOLD]);
  assert.deepEqual(getResistorBands(10000), [BROWN, BLACK, ORANGE, GOLD]);
  assert.deepEqual(getResistorBands(1_000_000), [BROWN, BLACK, GREEN, GOLD]);
  assert.deepEqual(getResistorBands(10_000_000), [BROWN, BLACK, BLUE, GOLD]);
  // Clamping out-of-range values
  assert.deepEqual(getResistorBands(1), [BROWN, BLACK, BLACK, GOLD]);
  assert.deepEqual(getResistorBands(50_000_000), [BROWN, BLACK, BLUE, GOLD]);
});

test('formatResistance formats Ω, кОм, МОм cleanly', () => {
  assert.equal(formatResistance(220), '220 Ω');
  assert.equal(formatResistance(330), '330 Ω');
  assert.equal(formatResistance(1000), '1 кОм');
  assert.equal(formatResistance(4700), '4.7 кОм');
  assert.equal(formatResistance(10000), '10 кОм');
  assert.equal(formatResistance(1_000_000), '1 МОм');
  assert.equal(formatResistance(10_000_000), '10 МОм');
});

test('SimulationEngine recalculates LED current live on onComponentUpdated', () => {
  const bus = new EventBus();
  const engine = new SimulationEngine(bus);

  bus.emitComponentPlaced({
    id: 'res_1',
    kind: 'resistor',
    pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' },
    rotationDeg: 0,
    resistanceOhms: 220,
  });
  bus.emitComponentPlaced({
    id: 'led_1',
    kind: 'led',
    pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' },
    rotationDeg: 0,
  });
  bus.emitWireConnected({ id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1', color: 'red' });
  bus.emitWireConnected({ id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1', color: 'black' });
  engine.setRunning(true);

  const st220 = engine.getState();
  assert.equal(st220.leds.led_1.status, 'NORMAL');
  assert.ok(Math.abs(st220.leds.led_1.currentMa - ((5.0 - 2.0) / 230) * 1000) < 0.05);

  // Switch to 10 kΩ -> LED becomes dim/OFF (< 1 mA)
  bus.emitComponentUpdated({ id: 'res_1', kind: 'resistor', resistanceOhms: 10000 });
  const st10k = engine.getState();
  assert.equal(st10k.leds.led_1.status, 'OFF');
  assert.ok(st10k.leds.led_1.currentMa < 1.0);

  // Switch to 100 Ω -> LED enters OVERHEAT (> 25 mA)
  bus.emitComponentUpdated({ id: 'res_1', kind: 'resistor', resistanceOhms: 100 });
  const st100 = engine.getState();
  assert.equal(st100.leds.led_1.status, 'OVERHEAT');
  assert.ok(st100.leds.led_1.currentMa >= 25 && st100.leds.led_1.currentMa <= 40);

  engine.dispose();
});

console.log(`\nALL ${passed} RESISTOR COLOR CODE TESTS PASSED.`);
