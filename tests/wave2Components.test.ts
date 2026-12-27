import assert from 'node:assert/strict';
import {
  BUZZER_R_ON,
  LDR_BRIGHT_OHMS,
  LDR_DARK_OHMS,
  ldrResistanceFromLight,
  solveCircuit,
} from '../src/physics/MnaSolver';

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

test('Potentiometer 10 kΩ voltage divider (0%, 25%, 50%, 100%)', () => {
  const solveAt = (pos: number) =>
    solveCircuit({
      powered: true,
      d13High: false,
      burnedIds: new Set(),
      components: [
        {
          id: 'pot_1',
          kind: 'potentiometer',
          potPosition: pos,
          pins: { leg_left: 'hole_A1', leg_wiper: 'hole_A2', leg_right: 'hole_A3' },
        },
      ],
      wires: [
        { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
        { id: 'w2', fromPinId: 'hole_E3', toPinId: 'pin_GND_1' },
      ],
    }).potentiometers.pot_1;

  const pMid = solveAt(0.5);
  approx(pMid.wiperVoltage, 2.5, 0.02, 'Pot 50%');

  const p25 = solveAt(0.25);
  approx(p25.wiperVoltage, 3.75, 0.02, 'Pot 25%');

  const p0 = solveAt(0.0);
  approx(p0.wiperVoltage, 5.0, 0.02, 'Pot 0%');
  assert.ok(p0.r1Ohms >= 1);

  const p1 = solveAt(1.0);
  approx(p1.wiperVoltage, 0.0, 0.02, 'Pot 100%');
  assert.ok(p1.r2Ohms >= 1);
});

test('LDR resistance curve (500 Ω bright – 100 kΩ dark) and voltage divider', () => {
  approx(ldrResistanceFromLight(0.0), LDR_DARK_OHMS, 1, 'LDR night');
  approx(ldrResistanceFromLight(1.0), LDR_BRIGHT_OHMS, 1, 'LDR day');

  const solveAt = (lightLevel: number) =>
    solveCircuit({
      powered: true,
      d13High: false,
      burnedIds: new Set(),
      components: [
        { id: 'r1', kind: 'resistor', resistanceOhms: 10000, pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
        { id: 'ldr_1', kind: 'ldr', lightLevel, pins: { leg_1: 'hole_B5', leg_2: 'hole_B7' } },
      ],
      wires: [
        { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
        { id: 'w2', fromPinId: 'hole_E7', toPinId: 'pin_GND_1' },
      ],
    });

  const night = solveAt(0.0);
  const vNight = night.ldrs.ldr_1.voltageDrop;
  approx(vNight, (5.0 * 100_000) / 110_000, 0.05, 'Night divider voltage');

  const day = solveAt(1.0);
  const vDay = day.ldrs.ldr_1.voltageDrop;
  approx(vDay, (5.0 * 500) / 10_500, 0.05, 'Day divider voltage');
});

test('Piezo buzzer conducts at ~100 Ω forward and blocks when reversed', () => {
  const fwd = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'bz_1', kind: 'buzzer', pins: { leg_pos: 'hole_A1', leg_neg: 'hole_A4' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E4', toPinId: 'pin_GND_1' },
    ],
  }).buzzers.bz_1;
  assert.equal(fwd.active, true);
  assert.equal(fwd.reversedPolarity, false);
  approx(fwd.currentMa, (5.0 / BUZZER_R_ON) * 1000, 0.2, 'Forward buzzer mA');

  const rev = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(),
    components: [
      { id: 'bz_1', kind: 'buzzer', pins: { leg_pos: 'hole_A4', leg_neg: 'hole_A1' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E4', toPinId: 'pin_GND_1' },
    ],
  }).buzzers.bz_1;
  assert.equal(rev.active, false);
  assert.equal(rev.reversedPolarity, true);
  assert.equal(rev.currentMa, 0);
});

test('RGB LED has 3 independent channels sharing common cathode', () => {
  const res = solveCircuit({
    powered: true,
    d13High: false,
    burnedIds: new Set(['rgb_1:r']), // burn ONLY red channel
    components: [
      {
        id: 'rgb_1',
        kind: 'rgb_led',
        pins: { leg_r: 'hole_A10', leg_cathode: 'hole_A11', leg_g: 'hole_A12', leg_b: 'hole_A13' },
      },
      { id: 'rr', kind: 'resistor', resistanceOhms: 220, pins: { leg_1: 'hole_B6', leg_2: 'hole_B10' } },
      { id: 'rg', kind: 'resistor', resistanceOhms: 220, pins: { leg_1: 'hole_C12', leg_2: 'hole_C16' } },
      { id: 'rb', kind: 'resistor', resistanceOhms: 220, pins: { leg_1: 'hole_D13', leg_2: 'hole_D17' } },
    ],
    wires: [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E6' },
      { id: 'w2', fromPinId: 'pin_5V', toPinId: 'hole_E16' },
      { id: 'w3', fromPinId: 'pin_5V', toPinId: 'hole_E17' },
      { id: 'w4', fromPinId: 'hole_E11', toPinId: 'pin_GND_1' },
    ],
  });

  const ch = res.rgbLeds.rgb_1.channels;
  assert.equal(ch.r.status, 'BURNED');
  assert.equal(ch.r.currentMa, 0);
  assert.equal(ch.g.status, 'NORMAL');
  assert.equal(ch.b.status, 'NORMAL');
  assert.ok(ch.g.currentMa > ch.b.currentMa); // Green Vf 2.2V < Blue Vf 3.0V
});

console.log(`\nALL ${passed} WAVE 2 TESTS PASSED.`);
