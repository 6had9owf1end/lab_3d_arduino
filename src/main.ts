import { BuzzerAudio } from './audio/BuzzerAudio';
import { PlatformBridge, parseLaunchOptions } from './bridge/PlatformBridge';
import { EventBus } from './core/EventBus';
import { parseProjectJson, serializeProject } from './core/ProjectSerializer';
import type { ArduinoProjectFile, ComponentKind } from './core/types';
import { MissionManager } from './missions/MissionManager';
import type { AppMode } from './missions/types';
import { ArduinoRunner } from './physics/ArduinoRunner';
import { SimulationEngine } from './physics/SimulationEngine';
import { SimulatorApp } from './scene/SimulatorApp';
import { HudController } from './ui/HudController';
import { RESISTOR_PRESETS } from './utils/resistorColorCode';
import './styles/theme.css';
import './styles.css';

const ECO_STORAGE_KEY = 'arduino3d_eco_mode';
const THEME_STORAGE_KEY = 'arduino3d_theme';
const PRESENTER_STORAGE_KEY = 'arduino3d_presenter_mode';

function readSavedPresenterMode(): boolean {
  try {
    return window.localStorage.getItem(PRESENTER_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function savePresenterMode(enabled: boolean): void {
  try {
    window.localStorage.setItem(PRESENTER_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function readSavedEcoMode(): boolean {
  try {
    return window.localStorage.getItem(ECO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveEcoMode(enabled: boolean): void {
  try {
    window.localStorage.setItem(ECO_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function readSavedDarkTheme(): boolean {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}

function saveDarkTheme(enabled: boolean): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, enabled ? 'dark' : 'light');
  } catch {
    // Ignore storage errors
  }
}

const launchOptions = parseLaunchOptions(window.location.search);
const eventBus = new EventBus();
const simulationEngine = new SimulationEngine(eventBus);
const arduinoRunner = new ArduinoRunner(eventBus);
const missionManager = new MissionManager();
const buzzerAudio = new BuzzerAudio();

const viewport = document.getElementById('viewport')!;
let app: SimulatorApp;
let sceneReady = false;
let currentSelectionType: 'none' | 'component' | 'wire' = 'none';
let currentSelectedKind: ComponentKind | null = null;

const refreshMissionUi = (showFeedback = false) => {
  const mode = missionManager.getMode();
  hud.setMode(mode);
  if (mode !== 'mission') {
    hud.setAllowedResistors(RESISTOR_PRESETS, true);
    app.clearHintPins();
    return;
  }
  const mission = missionManager.getCurrentMission();
  hud.setAllowedComponents(mission.allowedComponents);
  const allowedRes = mission.allowedResistors ?? RESISTOR_PRESETS;
  hud.setAllowedResistors(allowedRes, false);
  if (sceneReady && !allowedRes.includes(app.getNextResistorOhms())) {
    app.setNextResistorOhms(allowedRes[0]);
    hud.setActiveResistorOhms(allowedRes[0]);
  }
  app.cancelPlacementIfDisallowed(mission.allowedComponents);

  const simState = simulationEngine.getState();
  const snapshot = simulationEngine.getCircuitSnapshot();
  const evaluation = missionManager.evaluateCurrent(simState, snapshot, false);
  const hintState = missionManager.getHintState(simState, snapshot);
  hud.renderMission(
    missionManager.getAllMissions(),
    missionManager.getCurrentIndex(),
    missionManager.getCompletedIds(),
    evaluation,
    hintState,
    showFeedback,
  );
  if (hintState.highlightPinIds.length > 0) {
    app.setHintPins(hintState.highlightPinIds);
  } else {
    app.clearHintPins();
  }
};

const loadCurrentMission = () => {
  if (!sceneReady) return;
  arduinoRunner.stop();
  const mission = missionManager.getCurrentMission();
  missionManager.resetHint();
  hud.hideVictory();
  app.loadMissionPreset(mission.preset);
  simulationEngine.setD13High(Boolean(mission.preset?.initialD13High));
  simulationEngine.setRunning(Boolean(mission.preset));
  refreshMissionUi(false);
};

const switchMode = (mode: AppMode, keepBoard = false) => {
  missionManager.setMode(mode);
  if (mode === 'free') {
    hud.setMode('free');
    hud.setAllowedComponents([
      'led',
      'resistor',
      'button',
      'buzzer',
      'potentiometer',
      'ldr',
      'rgb_led',
      'servo',
      'hcsr04',
      'ir_receiver',
      'ir_obstacle',
      'lcd1602',
      'battery_9v',
      'slide_switch',
      'dc_motor',
      'transistor_npn',
      'neopixel_8',
    ]);
    hud.setAllowedResistors(RESISTOR_PRESETS, true);
    app.clearHintPins();
    if (!keepBoard) {
      refreshMissionUi(false);
    }
    return;
  }
  loadCurrentMission();
};

const applyEcoMode = (enabled: boolean) => {
  app.setEcoMode(enabled);
  hud.setEcoMode(enabled);
  saveEcoMode(enabled);
};

const applyDarkTheme = (enabled: boolean) => {
  app.setDarkTheme(enabled);
  hud.setDarkTheme(enabled);
  saveDarkTheme(enabled);
};

let presenterMode = false;
const applyPresenterMode = (enabled: boolean, persist = true) => {
  presenterMode = enabled;
  hud.setPresenterMode(enabled);
  if (persist) {
    savePresenterMode(enabled);
  }
};

const hud = new HudController({
  onCameraPreset: (preset) => app.setCameraPreset(preset),
  onXRayToggle: (enabled) => app.setXRay(enabled),
  onToggleComponent: (kind) => app.togglePlacementMode(kind),
  onWireColorSelect: (color) => app.setSelectedWireColor(color),
  onMoveSelected: () => app.startMoveSelected(),
  onDeleteSelected: () => app.deleteSelection(),
  onToggleSimulation: () => {
    if (simulationEngine.getState().running) {
      arduinoRunner.stop();
    }
    simulationEngine.toggleRunning();
  },
  onToggleD13: () => {
    if (arduinoRunner.isRunning()) return;
    simulationEngine.toggleD13();
  },
  onRepairBurned: () => simulationEngine.repairBurnedComponents(),
  onToggleEcoMode: () => applyEcoMode(!app.isEcoMode()),
  onEnableEcoMode: () => applyEcoMode(true),
  onToggleTheme: () => applyDarkTheme(!app.isDarkTheme()),
  onTogglePresenter: () => applyPresenterMode(!presenterMode, true),
  onToggleProbe: () => app.toggleProbeMode(),
  onSetMode: (mode) => switchMode(mode, false),
  onSelectMission: (idx) => {
    missionManager.selectMission(idx);
    loadCurrentMission();
  },
  onResetMission: () => loadCurrentMission(),
  onRequestHint: () => {
    const hint = missionManager.advanceHint(
      simulationEngine.getState(),
      simulationEngine.getCircuitSnapshot(),
    );
    hud.setMissionHint(hint);
    if (hint.highlightPinIds.length > 0) {
      app.setHintPins(hint.highlightPinIds);
    } else {
      app.clearHintPins();
    }
  },
  onCheckMission: () => {
    if (!simulationEngine.getState().running) {
      simulationEngine.setRunning(true);
    }
    const evalRes = missionManager.evaluateCurrent(
      simulationEngine.getState(),
      simulationEngine.getCircuitSnapshot(),
      true,
    );
    refreshMissionUi(true);
    if (evalRes.passed) {
      const mission = missionManager.getCurrentMission();
      hud.showVictory(mission, missionManager.hasNextMission());
      platformBridge.notifyMissionPassed(mission.id);
    }
  },
  onNextMission: () => {
    if (missionManager.nextMission()) {
      loadCurrentMission();
    }
  },
  onOpenInFreeLab: () => {
    // Keep the exact assembled board without clearing or resetting!
    switchMode('free', true);
  },
  onClearBoard: () => {
    arduinoRunner.stop();
    app.clearWorkbenchWithHistory();
    simulationEngine.setRunning(false);
    simulationEngine.repairBurnedComponents();
    refreshMissionUi(false);
  },
  onUndo: () => {
    arduinoRunner.stop();
    app.undo();
  },
  onRedo: () => {
    arduinoRunner.stop();
    app.redo();
  },
  onSaveProject: () => {
    const json = serializeProject(app.exportWorkbenchSnapshot(), hud.getCode(), {
      codeMode: hud.getCodeMode(),
      blocklyState: hud.getBlocklyState(),
    });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'project.arduino.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  onLoadProject: (rawText) => {
    try {
      const project = parseProjectJson(rawText);
      arduinoRunner.stop();
      if (missionManager.getMode() !== 'free') {
        switchMode('free', true);
      }
      simulationEngine.setRunning(false);
      simulationEngine.repairBurnedComponents();
      app.applyWorkbenchSnapshot(
        { components: project.components, wires: project.wires },
        true,
      );
      hud.setProjectCodeState(project.code, project.codeMode, project.blocklyState);
      hud.clearSerial();
      hud.appendSerial('Проект загружен успешно.', true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      window.alert(`Не удалось открыть проект: ${msg}`);
    }
  },
  onResistorOhmsChange: (ohms) => {
    if (currentSelectionType === 'component' && currentSelectedKind === 'resistor') {
      app.setSelectedResistorOhms(ohms);
    } else {
      app.setNextResistorOhms(ohms);
    }
  },
  onLedColorChange: (color) => {
    if (currentSelectionType === 'component' && currentSelectedKind === 'led') {
      app.setSelectedLedColor(color);
    } else {
      app.setNextLedColor(color);
    }
  },
  onButtonHoldChange: (pressed) => {
    app.setSelectedButtonPressed(pressed);
  },
  onToggleSound: () => {
    const nextMuted = !buzzerAudio.isMuted();
    buzzerAudio.setMuted(nextMuted);
    hud.setSoundMuted(nextMuted);
    if (!nextMuted) {
      buzzerAudio.updateFromState(simulationEngine.getState());
    }
  },
  onPotPositionChange: (pos) => app.setSelectedPotPosition(pos),
  onLdrLightChange: (light) => app.setSelectedLdrLight(light),
  onHcsr04DistanceChange: (cm) => app.setSelectedHcsr04Distance(cm),
  onIrObstacleToggle: (detected) => app.setSelectedIrObstacle(detected),
  onSlideSwitchToggle: () => app.toggleSelectedSlideSwitch(),
  onIrRemotePress: (code, label) => eventBus.emitIrCode({ code, label }),
  onCodeRun: (source) => {
    simulationEngine.setRunning(true);
    arduinoRunner.start(source);
  },
  onCodeStop: () => {
    arduinoRunner.stop();
  },
  onCodeChange: () => {
    if (!launchOptions.readonly) {
      platformBridge.notifyStateChanged();
    }
  },
});

const buildCurrentProject = (): ArduinoProjectFile => {
  const snap = app.exportWorkbenchSnapshot();
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    components: snap.components,
    wires: snap.wires,
    code: hud.getCode(),
    codeMode: hud.getCodeMode(),
    blocklyState: hud.getBlocklyState(),
  };
};

const loadProjectObject = (project: ArduinoProjectFile) => {
  arduinoRunner.stop();
  if (missionManager.getMode() !== 'free') {
    switchMode('free', true);
  }
  simulationEngine.setRunning(false);
  simulationEngine.repairBurnedComponents();
  app.applyWorkbenchSnapshot(
    { components: project.components, wires: project.wires },
    true,
  );
  hud.setProjectCodeState(project.code, project.codeMode, project.blocklyState);
  hud.clearSerial();
};

const platformBridge = new PlatformBridge({
  onLoadMission: (mission) => {
    arduinoRunner.stop();
    missionManager.loadExternalMission(mission);
    loadCurrentMission();
  },
  onLoadProject: (project) => {
    loadProjectObject(project);
    hud.appendSerial('Проект загружен платформой.', true);
  },
  onSetTheme: (theme) => {
    applyDarkTheme(theme === 'dark');
  },
  onSetBranding: (branding) => {
    hud.applyBranding(branding);
  },
  getProjectSnapshot: () => buildCurrentProject(),
});

arduinoRunner.onStatusChange((st) => hud.setCodeStatus(st.running, st.error));
eventBus.onSerialOutput((ev) => hud.appendSerial(ev.text, ev.newline));

app = new SimulatorApp(viewport, eventBus, {
  onTooltipChange: (state) => hud.setTooltip(state),
  onSelectionChange: (state) => {
    currentSelectionType = state.type;
    currentSelectedKind = state.type === 'component' ? state.kind : null;
    hud.setSelection(state);
  },
  onPlacementModeChange: (kind) => hud.setPlacementMode(kind),
  onMovingChange: (active) => hud.setMovingComponent(active),
  onDrawingWireChange: (active) => hud.setDrawingWire(active),
  onProbeModeChange: (active) => hud.setProbeMode(active),
  onSimulationStateChange: (state) => {
    buzzerAudio.updateFromState(state);
    hud.setSimulationState(state);
    if (sceneReady && missionManager.getMode() === 'mission') {
      refreshMissionUi(false);
    }
  },
  onSuggestEcoMode: (avgMs) => hud.showEcoSuggestion(avgMs),
  onHistoryChange: (canUndo, canRedo) => hud.setHistoryState(canUndo, canRedo),
  onBatchPhysics: (batching) => simulationEngine.setBatchMode(batching),
  onWorkbenchChanged: () => {
    if (!launchOptions.readonly) {
      platformBridge.notifyStateChanged();
    }
  },
});

const initialEco = readSavedEcoMode();
const initialDark = launchOptions.theme
  ? launchOptions.theme === 'dark'
  : readSavedDarkTheme();
const hasPresenterUrlParam = new URLSearchParams(window.location.search).has('presenter');
const initialPresenter = hasPresenterUrlParam
  ? launchOptions.presenter
  : readSavedPresenterMode();
hud.setEcoMode(initialEco);
hud.setDarkTheme(initialDark);
applyPresenterMode(initialPresenter, false);
hud.setEmbedMode(launchOptions.embed);
hud.setReadonly(launchOptions.readonly);

app
  .init()
  .then(() => {
    sceneReady = true;
    if (initialEco) {
      app.setEcoMode(true);
    }
    if (initialDark) {
      app.setDarkTheme(true);
    }
    app.setReadonly(launchOptions.readonly);
    hud.hideLoading();
    loadCurrentMission();
    platformBridge.notifyReady();
  })
  .catch((err) => {
    console.error('Failed to initialize 3D simulator:', err);
    hud.showLoadingError('Ошибка загрузки 3D-моделей. Подробности в консоли.');
  });
