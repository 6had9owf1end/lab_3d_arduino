import assert from 'node:assert/strict';
import { MissionManager, evaluateMission } from '../src/missions/MissionManager';
import type { MissionConfig } from '../src/missions/types';
import { solveCircuit } from '../src/physics/MnaSolver';
import type { PhysicsComponent, PhysicsWire, SimulationState } from '../src/physics/types';

function makeSimState(
  running: boolean,
  d13High: boolean,
  components: readonly PhysicsComponent[],
  wires: readonly PhysicsWire[],
  burnedIds = new Set<string>(),
  extra?: {
    lcdState?: { backlight: boolean; lines: [string, string] };
    neoPixelBuffers?: Record<string, Array<[number, number, number]>>;
  },
): SimulationState {
  const res = solveCircuit({
    powered: running,
    d13High,
    components,
    wires,
    burnedIds,
    lcdState: extra?.lcdState,
    neoPixelBuffers: extra?.neoPixelBuffers,
  });
  return {
    running,
    d13High,
    pinModes: {},
    digitalStates: {},
    pinVoltages: res.pinVoltages,
    wireCurrentsMa: res.wireCurrentsMa,
    shortCircuit: res.shortCircuit,
    shortCircuitMessage: res.shortCircuitMessage,
    arduinoLedOn: running && !res.shortCircuit,
    arduinoLedL: running && !res.shortCircuit && d13High,
    leds: res.leds,
    resistors: res.resistors,
    buttons: res.buttons,
    buzzers: res.buzzers,
    potentiometers: res.potentiometers,
    ldrs: res.ldrs,
    rgbLeds: res.rgbLeds,
    servos: res.servos,
    hcsr04s: res.hcsr04s,
    irReceivers: res.irReceivers,
    irObstacles: res.irObstacles,
    lcds: res.lcds,
    batteries: res.batteries,
    slideSwitches: res.slideSwitches,
    dcMotors: res.dcMotors,
    transistors: res.transistors,
    neoPixels: res.neoPixels,
    hasBurnedComponents: burnedIds.size > 0,
  };
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

const manager = new MissionManager();
const missions = manager.getAllMissions();

test('4 missions loaded from missions.json', () => {
  assert.equal(missions.length, 4);
  assert.equal(missions[0].objectiveType, 'beacon_5v');
  assert.equal(missions[1].objectiveType, 'd13_signal');
  assert.equal(missions[2].objectiveType, 'doctor_fix');
  assert.equal(missions[3].objectiveType, 'two_lights');
  assert.ok(missions[2].preset && missions[2].preset.components.length >= 1);
});

test('Mission 1 passes for 5V -> 220Ω -> LED -> GND and fails reversed', () => {
  const m1 = missions[0];
  const goodComps: PhysicsComponent[] = [
    { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
    { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
  ];
  const goodWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
    { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
  ];
  const ok = evaluateMission(m1, makeSimState(true, false, goodComps, goodWires), {
    components: goodComps,
    wires: goodWires,
    burnedIds: new Set(),
  });
  assert.equal(ok.passed, true);

  const revComps: PhysicsComponent[] = [
    goodComps[0],
    { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_B6', leg_cathode: 'hole_B5' } },
  ];
  const fail = evaluateMission(m1, makeSimState(true, false, revComps, goodWires), {
    components: revComps,
    wires: goodWires,
    burnedIds: new Set(),
  });
  assert.equal(fail.passed, false);
});

test('Mission 2 passes on D13 and fails if wired to 5V', () => {
  const m2 = missions[1];
  const comps: PhysicsComponent[] = [
    { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
    { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
  ];
  const d13Wires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'pin_D13', toPinId: 'hole_E1' },
    { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(m2, makeSimState(true, true, comps, d13Wires), {
      components: comps,
      wires: d13Wires,
      burnedIds: new Set(),
    }).passed,
    true,
  );

  const fiveVWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
    { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(m2, makeSimState(true, true, comps, fiveVWires), {
      components: comps,
      wires: fiveVWires,
      burnedIds: new Set(),
    }).passed,
    false,
  );
});

test('Mission 3 broken preset overheats (>40mA) and passes after adding 220Ω resistor', () => {
  const m3 = missions[2];
  const preset = m3.preset!;
  const brokenComps: PhysicsComponent[] = preset.components.map((c, i) => ({
    id: `c_${i}`,
    kind: c.kind,
    pins: { leg_anode: c.pinA, leg_cathode: c.pinB },
  }));
  const brokenWires: PhysicsWire[] = preset.wires.map((w, i) => ({
    id: `w_${i}`,
    fromPinId: w.fromPinId,
    toPinId: w.toPinId,
  }));

  const brokenState = makeSimState(true, true, brokenComps, brokenWires);
  assert.ok(brokenState.leds.c_0.currentMa > 40, 'Broken preset should exceed 40mA');
  assert.equal(
    evaluateMission(m3, brokenState, {
      components: brokenComps,
      wires: brokenWires,
      burnedIds: new Set(),
    }).passed,
    false,
  );

  // Fix: replace direct D13 -> A10 wire with D13 -> A6 and resistor D6 -> D10
  const fixedComps: PhysicsComponent[] = [
    ...brokenComps,
    { id: 'r_fix', kind: 'resistor', pins: { leg_1: 'hole_D6', leg_2: 'hole_D10' } },
  ];
  const fixedWires: PhysicsWire[] = [
    { id: 'w_0', fromPinId: 'pin_D13', toPinId: 'hole_A6' },
    { id: 'w_1', fromPinId: 'hole_A11', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(m3, makeSimState(true, true, fixedComps, fixedWires), {
      components: fixedComps,
      wires: fixedWires,
      burnedIds: new Set(),
    }).passed,
    true,
  );
});

test('Mission 4 requires 2 LEDs and 2 active resistors', () => {
  const m4 = missions[3];
  const goodComps: PhysicsComponent[] = [
    { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
    { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
    { id: 'r2', kind: 'resistor', pins: { leg_1: 'hole_A10', leg_2: 'hole_A14' } },
    { id: 'l2', kind: 'led', pins: { leg_anode: 'hole_B14', leg_cathode: 'hole_B15' } },
  ];
  const goodWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'pin_5V', toPinId: 'rail_TP_1' },
    { id: 'w2', fromPinId: 'rail_TP_2', toPinId: 'hole_E1' },
    { id: 'w3', fromPinId: 'rail_TP_5', toPinId: 'hole_E10' },
    { id: 'w4', fromPinId: 'pin_GND_1', toPinId: 'rail_TN_1' },
    { id: 'w5', fromPinId: 'hole_E6', toPinId: 'rail_TN_2' },
    { id: 'w6', fromPinId: 'hole_E15', toPinId: 'rail_TN_5' },
  ];
  assert.equal(
    evaluateMission(m4, makeSimState(true, false, goodComps, goodWires), {
      components: goodComps,
      wires: goodWires,
      burnedIds: new Set(),
    }).passed,
    true,
  );

  // Only 1 shared resistor for 2 LEDs should fail
  const oneResComps: PhysicsComponent[] = [
    goodComps[0],
    goodComps[1],
    { id: 'l2', kind: 'led', pins: { leg_anode: 'hole_C5', leg_cathode: 'hole_C6' } },
  ];
  assert.equal(
    evaluateMission(m4, makeSimState(true, false, oneResComps, goodWires.slice(0, 5)), {
      components: oneResComps,
      wires: goodWires.slice(0, 5),
      burnedIds: new Set(),
    }).passed,
    false,
  );
});

test('3-level hint progression returns text, diagnostic, and 3D highlight pins', () => {
  manager.selectMission(0);
  const emptySnap = { components: [], wires: [], burnedIds: new Set<string>() };
  const emptyState = makeSimState(false, false, [], []);

  const h1 = manager.advanceHint(emptyState, emptySnap);
  assert.equal(h1.level, 1);
  assert.ok(h1.text.length > 10);
  assert.equal(h1.highlightPinIds.length, 0);

  const h2 = manager.advanceHint(emptyState, emptySnap);
  assert.equal(h2.level, 2);
  assert.ok(h2.text.includes('Диагностика:'));

  const h3 = manager.advanceHint(emptyState, emptySnap);
  assert.equal(h3.level, 3);
  assert.ok(h3.highlightPinIds.length > 0);
});

function makeExternalMission(
  id: string,
  objectiveType: MissionConfig['objectiveType'],
  allowedComponents: MissionConfig['allowedComponents'],
  requirements?: MissionConfig['requirements'],
): MissionConfig {
  return {
    id,
    index: 5,
    title: id,
    description: id,
    objectiveType,
    allowedComponents,
    hintLevel1: 'Подсказка уровня 1',
    hintHighlightPins: ['pin_5V', 'pin_GND_1'],
    requirements,
    victoryText: 'Победа',
  };
}

test('traffic_light passes on D11-D13 and fails if wired to constant 5V', () => {
  const m = makeExternalMission('m_traffic', 'traffic_light', ['led', 'resistor']);
  const comps: PhysicsComponent[] = [
    { id: 'r1', kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
    { id: 'l1', kind: 'led', ledColor: 'red', pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
    { id: 'r2', kind: 'resistor', pins: { leg_1: 'hole_A10', leg_2: 'hole_A14' } },
    { id: 'l2', kind: 'led', ledColor: 'yellow', pins: { leg_anode: 'hole_B14', leg_cathode: 'hole_B15' } },
    { id: 'r3', kind: 'resistor', pins: { leg_1: 'hole_A20', leg_2: 'hole_A24' } },
    { id: 'l3', kind: 'led', ledColor: 'green', pins: { leg_anode: 'hole_B24', leg_cathode: 'hole_B25' } },
  ];
  const goodWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'pin_D11', toPinId: 'hole_E1' },
    { id: 'w2', fromPinId: 'pin_D12', toPinId: 'hole_E10' },
    { id: 'w3', fromPinId: 'pin_D13', toPinId: 'hole_E20' },
    { id: 'w4', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
    { id: 'w5', fromPinId: 'hole_E15', toPinId: 'pin_GND_1' },
    { id: 'w6', fromPinId: 'hole_E25', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(m, makeSimState(true, false, comps, goodWires), {
      components: comps,
      wires: goodWires,
      burnedIds: new Set(),
    }).passed,
    true,
  );

  // One branch wired to constant 5V instead of digital pin should fail
  const badWires = goodWires.map((w) =>
    w.id === 'w1' ? { ...w, fromPinId: 'pin_5V' } : w,
  );
  assert.equal(
    evaluateMission(m, makeSimState(true, false, comps, badWires), {
      components: comps,
      wires: badWires,
      burnedIds: new Set(),
    }).passed,
    false,
  );
});

test('ldr_nightlight passes with LDR divider on A0 and LED on D13', () => {
  const m = makeExternalMission('m_ldr', 'ldr_nightlight', ['ldr', 'led', 'resistor']);
  const comps: PhysicsComponent[] = [
    { id: 'ldr1', kind: 'ldr', lightLevel: 0.5, pins: { leg_1: 'hole_A1', leg_2: 'hole_A3' } },
    { id: 'r_div', kind: 'resistor', resistanceOhms: 10000, pins: { leg_1: 'hole_B3', leg_2: 'hole_B7' } },
    { id: 'r_led', kind: 'resistor', resistanceOhms: 220, pins: { leg_1: 'hole_A15', leg_2: 'hole_A19' } },
    { id: 'l1', kind: 'led', pins: { leg_anode: 'hole_B19', leg_cathode: 'hole_B20' } },
  ];
  const wires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
    { id: 'w2', fromPinId: 'hole_E3', toPinId: 'pin_A0' },
    { id: 'w3', fromPinId: 'hole_E7', toPinId: 'pin_GND_1' },
    { id: 'w4', fromPinId: 'pin_D13', toPinId: 'hole_E15' },
    { id: 'w5', fromPinId: 'hole_E20', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(m, makeSimState(true, true, comps, wires), {
      components: comps,
      wires,
      burnedIds: new Set(),
    }).passed,
    true,
  );

  // Without A0 wire should fail
  const noA0 = wires.filter((w) => w.id !== 'w2');
  assert.equal(
    evaluateMission(m, makeSimState(true, true, comps, noA0), {
      components: comps,
      wires: noA0,
      burnedIds: new Set(),
    }).passed,
    false,
  );
});

test('servo_barrier, hcsr04_parktronic, lcd_display, neopixel_strip, and custom_circuit evaluate cleanly', () => {
  // 1. servo_barrier
  const mServo = makeExternalMission('m_servo', 'servo_barrier', ['servo']);
  const sComps: PhysicsComponent[] = [
    { id: 's1', kind: 'servo', pins: { leg_gnd: 'hole_A1', leg_vcc: 'hole_A2', leg_sig: 'hole_A3' } },
  ];
  const sWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'hole_B1', toPinId: 'pin_GND_1' },
    { id: 'w2', fromPinId: 'hole_B2', toPinId: 'pin_5V' },
    { id: 'w3', fromPinId: 'hole_B3', toPinId: 'pin_D9' },
  ];
  assert.equal(
    evaluateMission(mServo, makeSimState(true, false, sComps, sWires), {
      components: sComps,
      wires: sWires,
      burnedIds: new Set(),
    }).passed,
    true,
  );
  assert.equal(
    evaluateMission(mServo, makeSimState(true, false, sComps, sWires.slice(0, 2)), {
      components: sComps,
      wires: sWires.slice(0, 2),
      burnedIds: new Set(),
    }).passed,
    false,
  );

  // 2. hcsr04_parktronic
  const mPark = makeExternalMission('m_park', 'hcsr04_parktronic', ['hcsr04', 'buzzer']);
  const pComps: PhysicsComponent[] = [
    {
      id: 'h1',
      kind: 'hcsr04',
      pins: { leg_vcc: 'hole_A1', leg_trig: 'hole_A2', leg_echo: 'hole_A3', leg_gnd: 'hole_A4' },
    },
    { id: 'bz1', kind: 'buzzer', pins: { leg_pos: 'hole_A10', leg_neg: 'hole_A13' } },
  ];
  const pWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'hole_B1', toPinId: 'pin_5V' },
    { id: 'w2', fromPinId: 'hole_B2', toPinId: 'pin_D9' },
    { id: 'w3', fromPinId: 'hole_B3', toPinId: 'pin_D10' },
    { id: 'w4', fromPinId: 'hole_B4', toPinId: 'pin_GND_1' },
    { id: 'w5', fromPinId: 'hole_B10', toPinId: 'pin_D8' },
    { id: 'w6', fromPinId: 'hole_B13', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(mPark, makeSimState(true, false, pComps, pWires), {
      components: pComps,
      wires: pWires,
      burnedIds: new Set(),
    }).passed,
    true,
  );

  // 3. lcd_display
  const mLcd = makeExternalMission('m_lcd', 'lcd_display', ['lcd1602']);
  const lcdComps: PhysicsComponent[] = [
    {
      id: 'lcd1',
      kind: 'lcd1602',
      pins: { leg_gnd: 'hole_A1', leg_vcc: 'hole_A2', leg_sda: 'hole_A3', leg_scl: 'hole_A4' },
    },
  ];
  const lcdWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'hole_B1', toPinId: 'pin_GND_1' },
    { id: 'w2', fromPinId: 'hole_B2', toPinId: 'pin_5V' },
    { id: 'w3', fromPinId: 'hole_B3', toPinId: 'pin_A4' },
    { id: 'w4', fromPinId: 'hole_B4', toPinId: 'pin_A5' },
  ];
  assert.equal(
    evaluateMission(mLcd, makeSimState(true, false, lcdComps, lcdWires), {
      components: lcdComps,
      wires: lcdWires,
      burnedIds: new Set(),
    }).passed,
    false,
  );
  assert.equal(
    evaluateMission(
      mLcd,
      makeSimState(true, false, lcdComps, lcdWires, new Set(), {
        lcdState: { backlight: true, lines: ['Hello', ''] },
      }),
      { components: lcdComps, wires: lcdWires, burnedIds: new Set() },
    ).passed,
    true,
  );

  // 4. neopixel_strip
  const mNp = makeExternalMission('m_np', 'neopixel_strip', ['neopixel_8']);
  const npComps: PhysicsComponent[] = [
    { id: 'np1', kind: 'neopixel_8', pins: { leg_vcc: 'hole_A1', leg_din: 'hole_A2', leg_gnd: 'hole_A3' } },
  ];
  const npWires: PhysicsWire[] = [
    { id: 'w1', fromPinId: 'hole_B1', toPinId: 'pin_5V' },
    { id: 'w2', fromPinId: 'hole_B2', toPinId: 'pin_D6' },
    { id: 'w3', fromPinId: 'hole_B3', toPinId: 'pin_GND_1' },
  ];
  assert.equal(
    evaluateMission(mNp, makeSimState(true, false, npComps, npWires), {
      components: npComps,
      wires: npWires,
      burnedIds: new Set(),
    }).passed,
    false,
  );
  const litPixels: Array<[number, number, number]> = Array.from({ length: 8 }, (_, i) =>
    i === 0 ? [255, 0, 128] : [0, 0, 0],
  );
  assert.equal(
    evaluateMission(
      mNp,
      makeSimState(true, false, npComps, npWires, new Set(), {
        neoPixelBuffers: { pin_D6: litPixels },
      }),
      { components: npComps, wires: npWires, burnedIds: new Set() },
    ).passed,
    true,
  );

  // 5. custom_circuit
  const mCustom = makeExternalMission(
    'm_custom',
    'custom_circuit',
    ['servo'],
    { requiredComponents: { servo: 1 }, requirePowered: ['servo'] },
  );
  assert.equal(
    evaluateMission(mCustom, makeSimState(true, false, sComps, sWires), {
      components: sComps,
      wires: sWires,
      burnedIds: new Set(),
    }).passed,
    true,
  );
});

console.log(`\nALL ${passed} MISSION TESTS PASSED.`);
