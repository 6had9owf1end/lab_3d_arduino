import assert from 'node:assert/strict';
import { HistoryManager } from '../src/core/HistoryManager';
import { parseProjectJson, serializeProject } from '../src/core/ProjectSerializer';
import {
  SerialPlotBuffer,
  parseSerialPlotNumber,
  snapToGridCm,
} from '../src/utils/serialPlotter';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

test('snapToGridCm snaps coordinates to 0.254 cm breadboard pitch', () => {
  assert.equal(snapToGridCm(0), 0);
  assert.ok(Math.abs(snapToGridCm(0.25) - 0.254) < 1e-6);
  assert.ok(Math.abs(snapToGridCm(0.6) - 0.508) < 1e-6);
  assert.ok(Math.abs(snapToGridCm(-0.5) - -0.508) < 1e-6);
});

test('parseSerialPlotNumber parses raw numbers and labeled Arduino Serial lines', () => {
  assert.equal(parseSerialPlotNumber('512'), 512);
  assert.equal(parseSerialPlotNumber('  -3.5  '), -3.5);
  assert.equal(parseSerialPlotNumber('Свет (A0): 342'), 342);
  assert.equal(parseSerialPlotNumber('Дистанция: 24'), 24);
  assert.equal(parseSerialPlotNumber('A0=512 -> PWM=128'), 128);
  assert.equal(parseSerialPlotNumber('Проект загружен успешно.'), null);
  assert.equal(parseSerialPlotNumber('   '), null);
});

test('SerialPlotBuffer maintains rolling 100-point window and auto-Y range', () => {
  const buf = new SerialPlotBuffer(100);
  assert.deepEqual(buf.getRange(), { min: 0, max: 1, last: null });

  assert.equal(buf.pushLine('не число'), null);
  assert.equal(buf.getSamples().length, 0);

  // Constant value still yields non-zero Y span
  buf.pushLine('100');
  const constRange = buf.getRange();
  assert.equal(constRange.last, 100);
  assert.ok(constRange.max > constRange.min);

  for (let i = 0; i < 120; i++) {
    buf.pushLine(`val: ${i}`);
  }
  const samples = buf.getSamples();
  assert.equal(samples.length, 100);
  assert.equal(samples[0], 20);
  assert.equal(samples[99], 119);
  const r = buf.getRange();
  assert.equal(r.last, 119);
  assert.ok(r.min < 20 && r.max > 119);

  buf.clear();
  assert.equal(buf.getSamples().length, 0);
  assert.equal(buf.getRange().last, null);
});

test('ProjectSerializer and HistoryManager preserve wire waypoints and reject malformed ones', () => {
  const waypoints = [
    { x: 0.254, y: 1.24, z: 0.508 },
    { x: 2.54, y: 1.24, z: 0.508 },
  ];
  const snap = {
    components: [],
    wires: [{ fromPinId: 'pin_D13', toPinId: 'hole_A1', color: 'red' as const, waypoints }],
  };

  const raw = serializeProject(snap, '');
  const parsed = parseProjectJson(raw);
  assert.deepEqual(parsed.wires[0].waypoints, waypoints);

  const hm = new HistoryManager(10);
  hm.reset({ components: [], wires: [] });
  hm.push(snap);
  assert.deepEqual(hm.getPresent().wires[0].waypoints, waypoints);
  assert.equal(hm.undo()?.wires.length, 0);
  assert.deepEqual(hm.redo()?.wires[0].waypoints, waypoints);

  assert.throws(() =>
    parseProjectJson(
      JSON.stringify({
        components: [],
        wires: [{ fromPinId: 'a', toPinId: 'b', color: 'red', waypoints: [{ x: 'bad', y: 1, z: 2 }] }],
      }),
    ),
  );
});

console.log(`\nALL ${passed} UX FEATURES TESTS PASSED.`);
