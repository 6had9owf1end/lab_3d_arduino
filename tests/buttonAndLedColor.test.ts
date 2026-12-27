import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
import { LED_R_ON, LED_VF_BY_COLOR, solveCircuit } from '../src/physics/MnaSolver';
import { SimulationEngine } from '../src/physics/SimulationEngine';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

function approx(actual: number, expected: number, tol: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ~${expected.toFixed(3)} (±${tol}), got ${actual.toFixed(3)}`,
  );
}

test('Colored LED Vf: red (2.0V) > yellow (2.1V) > green (2.2V) currents with 220Ω', () => {
  const solveFor = (ledColor: 'red' | 'yellow' | 'green') =>
    solveCircuit({
      powered: true,
      d13High: false,
      burnedIds: new Set(),
      components: [
        { id: 'r1', kind: 'resistor', resistanceOhms: 220, pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
        { id: 'l1', kind: 'led', ledColor, pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
      ],
      wires: [
        { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
        { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
      ],
    }).leds.l1.currentMa;

  const iRed = solveFor('red');
  const iYellow = solveFor('yellow');
  const iGreen = solveFor('green');

  approx(iRed, ((5.0 - LED_VF_BY_COLOR.red) / (220 + LED_R_ON)) * 1000, 0.05, 'Red LED');
  approx(iYellow, ((5.0 - LED_VF_BY_COLOR.yellow) / (220 + LED_R_ON)) * 1000, 0.05, 'Yellow LED');
  approx(iGreen, ((5.0 - LED_VF_BY_COLOR.green) / (220 + LED_R_ON)) * 1000, 0.05, 'Green LED');
  assert.ok(iRed > iYellow && iYellow > iGreen, `Expected red > yellow > green, got ${iRed}, ${iYellow}, ${iGreen}`);
});

test('Button internal pairs (1a-1b, 2a-2b) are always shorted even when released', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      {
        id: 'btn_1',
        kind: 'button',
        pressed: false,
        pins: { leg_1a: 'hole_E10', leg_1b: 'hole_F10', leg_2a: 'hole_E12', leg_2b: 'hole_F12' },
      },
      { id: 'r1', kind: 'resistor', resistanceOhms: 220, pins: { leg_1: 'hole_G10', leg_2: 'hole_G14' } },
      { id: 'l1', kind: 'led', ledColor: 'green', pins: { leg_anode: 'hole_H14', leg_cathode: 'hole_H15' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_A10' }, // connects to leg_1a -> leg_1b -> r1
      { id: 'w2', fromPinId: 'hole_J15', toPinId: 'pin_GND_1' },
    ],
  });

  assert.equal(res.shortCircuit, false);
  assert.equal(res.leds.l1.status, 'NORMAL');
  approx(res.leds.l1.currentMa, ((5.0 - 2.2) / 230) * 1000, 0.05, 'Current through bridged 1a-1b');
});

test('Tactile button open (10 MΩ) blocks LED, pressed (0.05 Ω) turns LED on live', () => {
  const bus = new EventBus();
  const engine = new SimulationEngine(bus);

  bus.emitComponentPlaced({
    id: 'btn_1',
    kind: 'button',
    pressed: false,
    pins: { leg_1a: 'hole_E10', leg_1b: 'hole_F10', leg_2a: 'hole_E12', leg_2b: 'hole_F12' },
    rotationDeg: 0,
  });
  bus.emitComponentPlaced({
    id: 'r1',
    kind: 'resistor',
    resistanceOhms: 220,
    pins: { leg_1: 'hole_G12', leg_2: 'hole_G16' },
    rotationDeg: 0,
  });
  bus.emitComponentPlaced({
    id: 'l1',
    kind: 'led',
    ledColor: 'yellow',
    pins: { leg_anode: 'hole_H16', leg_cathode: 'hole_H17' },
    rotationDeg: 0,
  });
  bus.emitWireConnected({ id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_A10', color: 'red' });
  bus.emitWireConnected({ id: 'w2', fromPinId: 'hole_J17', toPinId: 'pin_GND_1', color: 'black' });
  engine.setRunning(true);

  const openSt = engine.getState();
  assert.equal(openSt.shortCircuit, false);
  assert.equal(openSt.leds.l1.status, 'OFF');
  assert.ok(openSt.leds.l1.currentMa < 0.01);

  // Press button
  bus.emitComponentUpdated({ id: 'btn_1', kind: 'button', pressed: true });
  const closedSt = engine.getState();
  assert.equal(closedSt.shortCircuit, false);
  assert.equal(closedSt.leds.l1.status, 'NORMAL');
  approx(closedSt.leds.l1.currentMa, ((5.0 - 2.1) / 230.05) * 1000, 0.05, 'Pressed button LED current');

  // Release button
  bus.emitComponentUpdated({ id: 'btn_1', kind: 'button', pressed: false });
  const releasedSt = engine.getState();
  assert.equal(releasedSt.leds.l1.status, 'OFF');
  assert.ok(releasedSt.leds.l1.currentMa < 0.01);

  engine.dispose();
});

test('Button shorting 5V to GND triggers SHORT_CIRCUIT only while pressed', () => {
  const base = {
    powered: true,
    d13High: false,
    burnedIds: new Set<string>(),
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_A10' },
      { id: 'w2', fromPinId: 'hole_A12', toPinId: 'pin_GND_1' },
    ],
  };

  const openRes = solveCircuit({
    ...base,
    components: [
      {
        id: 'btn_1',
        kind: 'button',
        pressed: false,
        pins: { leg_1a: 'hole_E10', leg_1b: 'hole_F10', leg_2a: 'hole_E12', leg_2b: 'hole_F12' },
      },
    ],
  });
  assert.equal(openRes.shortCircuit, false);

  const pressedRes = solveCircuit({
    ...base,
    components: [
      {
        id: 'btn_1',
        kind: 'button',
        pressed: true,
        pins: { leg_1a: 'hole_E10', leg_1b: 'hole_F10', leg_2a: 'hole_E12', leg_2b: 'hole_F12' },
      },
    ],
  });
  assert.equal(pressedRes.shortCircuit, true);
});

console.log(`\nALL ${passed} BUTTON & COLORED LED TESTS PASSED.`);
