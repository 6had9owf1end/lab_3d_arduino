import assert from 'node:assert/strict';
import { solveCircuit } from '../src/physics/MnaSolver';

function approx(actual: number, expected: number, tol: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ~${expected} (±${tol}), got ${actual.toFixed(4)}`,
  );
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

// 1. Normal circuit: 5V -> 220Ω -> LED -> GND (~13.33 mA)
test('Normal circuit 5V -> 220Ω -> LED -> GND ≈ 13–14 mA', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'res_1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
      { id: 'led_1', kind: 'led', pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_2' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  const led = res.leds.led_1;
  assert.equal(led.status, 'NORMAL');
  assert.equal(led.reversedPolarity, false);
  assert.equal(led.selfShorted, false);
  assert.ok(led.currentMa >= 13 && led.currentMa <= 14, `Expected 13–14 mA, got ${led.currentMa}`);
  approx(led.currentMa, ((5.0 - 2.0) / (220 + 10)) * 1000, 0.05, 'LED current');
  approx(res.resistors.res_1.currentMa, led.currentMa, 0.05, 'Resistor current matches LED');
});

// 2. LED without resistor: 5V -> LED -> GND (> 40 mA)
test('LED without resistor 5V -> LED -> GND > 40 mA', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'led_1', kind: 'led', pins: { leg_anode: 'hole_A1', leg_cathode: 'hole_A2' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E2', toPinId: 'pin_GND_1' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  const led = res.leds.led_1;
  assert.equal(led.status, 'OVERHEAT');
  assert.ok(led.currentMa > 40, `Expected >40 mA, got ${led.currentMa}`);
  approx(led.currentMa, ((5.0 - 2.0) / 10) * 1000, 0.1, 'Unresisted LED current');
});

// 3. Overheat circuit: 5V -> 100Ω -> LED -> GND (25–40 mA)
test('Overheat circuit 5V -> 100Ω -> LED -> GND is OVERHEAT (25–40 mA)', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'res_1', kind: 'resistor', resistanceOhms: 100, pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
      { id: 'led_1', kind: 'led', pins: { leg_anode: 'hole_C5', leg_cathode: 'hole_C6' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_3' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  const led = res.leds.led_1;
  assert.equal(led.status, 'OVERHEAT');
  assert.ok(led.currentMa >= 25 && led.currentMa <= 40, `Expected 25–40 mA, got ${led.currentMa}`);
});

// 4. Reverse polarity: 5V -> 220Ω -> LED(reversed) -> GND (0 mA)
test('Reverse polarity LED -> OFF, 0 mA, reversedPolarity = true', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'res_1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
      { id: 'led_1', kind: 'led', pins: { leg_anode: 'hole_B6', leg_cathode: 'hole_B5' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  const led = res.leds.led_1;
  assert.equal(led.status, 'OFF');
  assert.equal(led.currentMa, 0);
  assert.equal(led.reversedPolarity, true);
});

// 5. Short circuit: 5V -> GND directly via breadboard power rail
test('Short circuit 5V -> rail_TP -> GND triggers SHORT_CIRCUIT', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'rail_TP_1' },
      { id: 'w2', fromPinId: 'rail_TP_25', toPinId: 'pin_GND_1' },
    ],
  });

  assert.equal(res.shortCircuit, true);
  assert.ok(res.shortCircuitMessage?.includes('Короткое замыкание'));
});

// 6. Self-shorted LED on same half-column (hole_A10 & hole_E10)
test('Self-shorted LED in same breadboard half-column has 0 mA', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'led_1', kind: 'led', pins: { leg_anode: 'hole_A10', leg_cathode: 'hole_E10' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_B10' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  assert.equal(res.leds.led_1.selfShorted, true);
  assert.equal(res.leds.led_1.currentMa, 0);
  assert.equal(res.leds.led_1.status, 'OFF');
});

// 7. D13 HIGH vs LOW
test('D13 HIGH powers LED (~13.33 mA), D13 LOW turns it OFF (0 mA)', () => {
  const base = {
    powered: true,
    burnedIds: new Set<string>(),
    components: [
      { id: 'res_1', kind: 'resistor' as const, pins: { leg_1: 'hole_F1', leg_2: 'hole_F5' } },
      { id: 'led_1', kind: 'led' as const, pins: { leg_anode: 'hole_G5', leg_cathode: 'hole_G6' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_D13', toPinId: 'hole_J1' },
      { id: 'w2', fromPinId: 'hole_J6', toPinId: 'pin_GND_1' },
    ],
  };

  const high = solveCircuit({ ...base, d13High: true });
  assert.equal(high.shortCircuit, false);
  assert.equal(high.leds.led_1.status, 'NORMAL');
  approx(high.leds.led_1.currentMa, ((5.0 - 2.0) / (220 + 10)) * 1000, 0.05, 'D13 HIGH current');

  const low = solveCircuit({ ...base, d13High: false });
  assert.equal(low.shortCircuit, false);
  assert.equal(low.leds.led_1.status, 'OFF');
  assert.equal(low.leds.led_1.currentMa, 0);
});

// 8. Burned LED acts as open circuit (0 mA)
test('Burned LED opens circuit (status BURNED, 0 mA)', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(['led_1']),
    components: [
      { id: 'led_1', kind: 'led', pins: { leg_anode: 'hole_A1', leg_cathode: 'hole_A2' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E2', toPinId: 'pin_GND_1' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  assert.equal(res.leds.led_1.status, 'BURNED');
  assert.equal(res.leds.led_1.currentMa, 0);
});

console.log(`\nALL ${passed} MNA SOLVER TESTS PASSED.`);
