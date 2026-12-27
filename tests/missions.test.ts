import assert from 'node:assert/strict';
import { MissionManager, evaluateMission } from '../src/missions/MissionManager';
import { solveCircuit } from '../src/physics/MnaSolver';
import type { PhysicsComponent, PhysicsWire, SimulationState } from '../src/physics/types';

function makeSimState(
  running: boolean,
  d13High: boolean,
  components: readonly PhysicsComponent[],
  wires: readonly PhysicsWire[],
  burnedIds = new Set<string>(),
): SimulationState {
  const res = solveCircuit({
    powered: running,
    d13High,
    components,
    wires,
    burnedIds,
  });
  return {
    running,
    d13High,
    shortCircuit: res.shortCircuit,
    shortCircuitMessage: res.shortCircuitMessage,
    arduinoLedOn: running && !res.shortCircuit,
    arduinoLedL: running && !res.shortCircuit && d13High,
    leds: res.leds,
    resistors: res.resistors,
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

console.log(`\nALL ${passed} MISSION TESTS PASSED.`);
