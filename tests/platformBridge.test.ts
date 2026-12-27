import assert from 'node:assert/strict';
import {
  BRIDGE_SOURCE,
  PlatformBridge,
  parseLaunchOptions,
  sanitizeBranding,
  type BrandingConfig,
  type MessageEventSourceLike,
} from '../src/bridge/PlatformBridge';
import type { ArduinoProjectFile } from '../src/core/types';
import { MissionManager } from '../src/missions/MissionManager';
import type { MissionConfig } from '../src/missions/types';
import { solveCircuit } from '../src/physics/MnaSolver';
import type { SimulationState } from '../src/physics/types';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class FakeWindow implements MessageEventSourceLike {
  private listeners = new Set<(ev: { data: unknown }) => void>();
  addEventListener(_type: 'message', listener: (ev: { data: unknown }) => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'message', listener: (ev: { data: unknown }) => void): void {
    this.listeners.delete(listener);
  }
  dispatch(data: unknown): void {
    for (const cb of this.listeners) cb({ data });
  }
  listenerCount(): number {
    return this.listeners.size;
  }
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

const sampleProject: ArduinoProjectFile = {
  version: 1,
  components: [
    { kind: 'resistor', pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' }, rotationDeg: 0, resistanceOhms: 220 },
  ],
  wires: [{ fromPinId: 'pin_5V', toPinId: 'hole_E1', color: 'red' }],
  code: 'void setup() {}\nvoid loop() {}\n',
};

const sampleMission: MissionConfig = {
  id: 'ext_mission_1',
  index: 1,
  title: 'Внешний маяк 5V',
  description: 'Собери LED + 220Ω на 5V.',
  objectiveType: 'beacon_5v',
  allowedComponents: ['led', 'resistor'],
  hintLevel1: 'Проверь цепь.',
  hintHighlightPins: ['pin_5V'],
  victoryText: 'Ура!',
};

async function main(): Promise<void> {
  await test('parseLaunchOptions parses embed, readonly, presenter, and theme accurately', () => {
    assert.deepEqual(parseLaunchOptions(''), {
      embed: false,
      readonly: false,
      presenter: false,
      theme: null,
    });
    assert.deepEqual(parseLaunchOptions('?embed=1'), {
      embed: true,
      readonly: false,
      presenter: false,
      theme: null,
    });
    assert.deepEqual(parseLaunchOptions('?readonly=1&theme=dark'), {
      embed: false,
      readonly: true,
      presenter: false,
      theme: 'dark',
    });
    assert.deepEqual(parseLaunchOptions('?embed=true&readonly=true&presenter=1&theme=light'), {
      embed: true,
      readonly: true,
      presenter: true,
      theme: 'light',
    });
    assert.deepEqual(parseLaunchOptions('?theme=purple&presenter=true'), {
      embed: false,
      readonly: false,
      presenter: true,
      theme: null,
    });
  });

  await test('PlatformBridge sends SIM_READY, PROJECT_SNAPSHOT, MISSION_PASSED and handles commands', () => {
    const win = new FakeWindow();
    const posted: Array<{ msg: unknown; origin: string }> = [];
    const loadedMissions: MissionConfig[] = [];
    const loadedProjects: ArduinoProjectFile[] = [];
    const themes: string[] = [];

    const bridge = new PlatformBridge(
      {
        onLoadMission: (m) => loadedMissions.push(m),
        onLoadProject: (p) => loadedProjects.push(p),
        onSetTheme: (t) => themes.push(t),
        getProjectSnapshot: () => sampleProject,
      },
      {
        parentWindow: { postMessage: (msg, origin) => posted.push({ msg, origin }) },
        listenWindow: win,
        stateDebounceMs: 30,
      },
    );

    try {
      bridge.notifyReady();
      win.dispatch({ type: 'REQUEST_PROJECT' });
      win.dispatch({ type: 'LOAD_MISSION', mission: sampleMission });
      win.dispatch({ type: 'LOAD_PROJECT', project: sampleProject });
      win.dispatch({ type: 'LOAD_PROJECT', project: JSON.stringify(sampleProject) });
      win.dispatch({ type: 'SET_THEME', theme: 'dark' });
      win.dispatch({ type: 'SET_THEME', theme: 'invalid' });
      // Ignore self-echo & garbage
      win.dispatch({ source: BRIDGE_SOURCE, type: 'SET_THEME', theme: 'light' });
      win.dispatch('not-an-object');
      win.dispatch({ type: 'LOAD_PROJECT', project: '{broken' });

      bridge.notifyMissionPassed('ext_mission_1');

      assert.equal(loadedMissions.length, 1);
      assert.equal(loadedMissions[0].id, 'ext_mission_1');
      assert.equal(loadedProjects.length, 2);
      assert.deepEqual(themes, ['dark']);

      assert.equal(posted.length, 3);
      assert.deepEqual(posted[0].msg, { source: BRIDGE_SOURCE, type: 'SIM_READY' });
      assert.deepEqual(posted[1].msg, {
        source: BRIDGE_SOURCE,
        type: 'PROJECT_SNAPSHOT',
        project: sampleProject,
      });
      assert.deepEqual(posted[2].msg, {
        source: BRIDGE_SOURCE,
        type: 'MISSION_PASSED',
        missionId: 'ext_mission_1',
        project: sampleProject,
      });
    } finally {
      bridge.dispose();
    }
    assert.equal(win.listenerCount(), 0);
  });

  await test('PlatformBridge debounces STATE_CHANGED and cancels pending timer on dispose', async () => {
    const win = new FakeWindow();
    const posted: unknown[] = [];
    const bridge = new PlatformBridge(
      {
        onLoadMission: () => {},
        onLoadProject: () => {},
        onSetTheme: () => {},
        getProjectSnapshot: () => sampleProject,
      },
      {
        parentWindow: { postMessage: (msg) => posted.push(msg) },
        listenWindow: win,
        stateDebounceMs: 35,
      },
    );

    bridge.notifyStateChanged();
    bridge.notifyStateChanged();
    bridge.notifyStateChanged();
    assert.equal(posted.length, 0);

    await wait(60);
    assert.equal(posted.length, 1);
    assert.equal((posted[0] as { type: string }).type, 'STATE_CHANGED');

    // Dispose cancels queued emit
    bridge.notifyStateChanged();
    bridge.dispose();
    await wait(60);
    assert.equal(posted.length, 1);
  });

  await test('MissionManager.loadExternalMission loads and evaluates external mission config', () => {
    const mm = new MissionManager();
    mm.loadExternalMission(sampleMission);
    assert.equal(mm.getMode(), 'mission');
    assert.equal(mm.getAllMissions().length, 1);
    assert.equal(mm.getCurrentMission().id, 'ext_mission_1');
    assert.equal(mm.hasNextMission(), false);

    const comps = [
      { id: 'r1', kind: 'resistor' as const, pins: { leg_1: 'hole_A1', leg_2: 'hole_A5' } },
      { id: 'l1', kind: 'led' as const, pins: { leg_anode: 'hole_B5', leg_cathode: 'hole_B6' } },
    ];
    const wires = [
      { id: 'w1', fromPinId: 'pin_5V', toPinId: 'hole_E1' },
      { id: 'w2', fromPinId: 'hole_E6', toPinId: 'pin_GND_1' },
    ];
    const solved = solveCircuit({ powered: true, d13High: false, components: comps, wires, burnedIds: new Set() });
    const simState: SimulationState = {
      running: true,
      d13High: false,
      pinModes: {},
      digitalStates: {},
      pinVoltages: solved.pinVoltages,
      wireCurrentsMa: solved.wireCurrentsMa,
      shortCircuit: solved.shortCircuit,
      arduinoLedOn: true,
      arduinoLedL: false,
      leds: solved.leds,
      resistors: solved.resistors,
      buttons: solved.buttons,
      buzzers: solved.buzzers,
      potentiometers: solved.potentiometers,
      ldrs: solved.ldrs,
      rgbLeds: solved.rgbLeds,
      servos: solved.servos,
      hcsr04s: solved.hcsr04s,
      irReceivers: solved.irReceivers,
      irObstacles: solved.irObstacles,
      lcds: solved.lcds,
      batteries: solved.batteries,
      slideSwitches: solved.slideSwitches,
      dcMotors: solved.dcMotors,
      transistors: solved.transistors,
      neoPixels: solved.neoPixels,
      hasBurnedComponents: false,
    };
    const evalRes = mm.evaluateCurrent(simState, { components: comps, wires, burnedIds: new Set() }, true);
    assert.equal(evalRes.passed, true);
    assert.equal(mm.isCompleted('ext_mission_1'), true);
  });

  await test('SET_BRANDING sanitizes colors, schoolName, and logoUrl and rejects unsafe values', () => {
    assert.deepEqual(
      sanitizeBranding({
        primaryColor: '#833AE0',
        accentColor: '#FFD600',
        schoolName: '  Algonova Lab  ',
        logoUrl: 'https://example.com/logo.svg',
      }),
      {
        primaryColor: '#833AE0',
        accentColor: '#FFD600',
        schoolName: 'Algonova Lab',
        logoUrl: 'https://example.com/logo.svg',
      },
    );
    assert.equal(
      sanitizeBranding({
        primaryColor: 'red; background:url(x)',
        accentColor: 'not-a-color',
        logoUrl: 'javascript:alert(1)',
        schoolName: '   ',
      }),
      null,
    );

    const win = new FakeWindow();
    const received: BrandingConfig[] = [];
    const bridge = new PlatformBridge(
      {
        onLoadMission: () => {},
        onLoadProject: () => {},
        onSetTheme: () => {},
        onSetBranding: (b) => received.push(b),
        getProjectSnapshot: () => sampleProject,
      },
      { parentWindow: null, listenWindow: win },
    );
    try {
      win.dispatch({
        type: 'SET_BRANDING',
        primaryColor: '#123456',
        schoolName: 'RoboCamp',
        logoUrl: 'javascript:evil()',
      });
      win.dispatch({
        type: 'SET_BRANDING',
        branding: { accentColor: '#00FF88' },
      });
      win.dispatch({ type: 'SET_BRANDING', primaryColor: 'invalid' });
    } finally {
      bridge.dispose();
    }
    assert.equal(received.length, 2);
    assert.deepEqual(received[0], { primaryColor: '#123456', schoolName: 'RoboCamp' });
    assert.deepEqual(received[1], { accentColor: '#00FF88' });
  });

  console.log(`\nALL ${passed} PLATFORM BRIDGE TESTS PASSED.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
