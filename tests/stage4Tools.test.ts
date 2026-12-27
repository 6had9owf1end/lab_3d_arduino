import assert from 'node:assert/strict';
import { parseLaunchOptions } from '../src/bridge/PlatformBridge';
import { lookupPinVoltage, solveCircuit } from '../src/physics/MnaSolver';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

test('lookupPinVoltage resolves direct pins, breadboard half-columns, and power rails', () => {
  const map: Record<string, number> = {
    pin_5V: 5.0,
    pin_GND_1: 0,
    hole_A7: 2.13,
    hole_F12: 3.3,
    rail_TP_1: 5.0,
    rail_BN_1: 0.0,
  };
  assert.equal(lookupPinVoltage(map, 'pin_5V'), 5.0);
  assert.equal(lookupPinVoltage(map, 'hole_E7'), 2.13);
  assert.equal(lookupPinVoltage(map, 'hole_B7'), 2.13);
  assert.equal(lookupPinVoltage(map, 'hole_J12'), 3.3);
  assert.equal(lookupPinVoltage(map, 'rail_TP_24'), 5.0);
  assert.equal(lookupPinVoltage(map, 'rail_BN_12'), 0.0);
  assert.equal(lookupPinVoltage(map, 'unknown_pin'), 0);
});

test('MnaSolver populates breadboard/rail voltages, wireCurrentsMa, and resistor powerMw', () => {
  const result = solveCircuit({
    powered: true,
    d13High: false,
    components: [
      { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' }, resistanceOhms: 220 },
      { id: 'led1', kind: 'led', pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'rail_TP_1' },
      { id: 'w2', fromPinId: 'rail_TP_5', toPinId: 'hole_E1' },
      { id: 'w3', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
    ],
    burnedIds: new Set(),
  });

  assert.equal(result.shortCircuit, false);
  const expectedMa = ((5.0 - 2.0) / 230) * 1000; // ~13.04 mA
  assert.ok(Math.abs(result.leds.led1.currentMa - expectedMa) < 0.2);

  // Node voltages accessible through lookupPinVoltage for any hole on the same bus
  assert.ok(Math.abs(lookupPinVoltage(result.pinVoltages, 'pin_5V') - 5.0) < 0.01);
  assert.ok(Math.abs(lookupPinVoltage(result.pinVoltages, 'rail_TP_18') - 5.0) < 0.01);
  assert.ok(Math.abs(lookupPinVoltage(result.pinVoltages, 'hole_C1') - 5.0) < 0.01);
  const ledAnodeV = lookupPinVoltage(result.pinVoltages, 'hole_D5');
  assert.ok(ledAnodeV > 2.0 && ledAnodeV < 2.25, `Unexpected LED anode voltage: ${ledAnodeV}`);
  assert.ok(Math.abs(lookupPinVoltage(result.pinVoltages, 'hole_D6')) < 0.01);

  // Resistor power dissipation in mW: P = I^2 * R
  const expectedMw = (expectedMa / 1000) * (expectedMa / 1000) * 220 * 1000;
  assert.ok(Math.abs(result.resistors.r1.powerMw - expectedMw) < 1.5);

  // All three wires in the single series loop carry ~13.04 mA
  assert.ok(Math.abs(result.wireCurrentsMa.w1 - expectedMa) < 0.3);
  assert.ok(Math.abs(result.wireCurrentsMa.w2 - expectedMa) < 0.3);
  assert.ok(Math.abs(result.wireCurrentsMa.w3 - expectedMa) < 0.3);
});

test('MnaSolver clears pinVoltages and wireCurrentsMa when unpowered or short-circuited', () => {
  const unpowered = solveCircuit({
    powered: false,
    d13High: false,
    components: [],
    wires: [{ id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_A1' }],
    burnedIds: new Set(),
  });
  assert.deepEqual(unpowered.pinVoltages, {});
  assert.deepEqual(unpowered.wireCurrentsMa, {});

  const shorted = solveCircuit({
    powered: true,
    d13High: false,
    components: [],
    wires: [{ id: 'w1', fromPinId: 'pin_5V', toPinId: 'pin_GND_1' }],
    burnedIds: new Set(),
  });
  assert.equal(shorted.shortCircuit, true);
  assert.deepEqual(shorted.pinVoltages, {});
  assert.deepEqual(shorted.wireCurrentsMa, {});
});

test('parseLaunchOptions recognizes ?presenter=1 and ?presenter=true', () => {
  assert.equal(parseLaunchOptions('').presenter, false);
  assert.equal(parseLaunchOptions('?presenter=1').presenter, true);
  assert.equal(parseLaunchOptions('?presenter=true').presenter, true);
  assert.equal(parseLaunchOptions('?presenter=0').presenter, false);
});

console.log(`\nALL ${passed} STAGE 4 TOOLS TESTS PASSED.`);
