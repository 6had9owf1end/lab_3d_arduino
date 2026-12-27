import { BuzzerAudio } from './audio/BuzzerAudio';
import { EventBus } from './core/EventBus';
import { parseProjectJson, serializeProject } from './core/ProjectSerializer';
import { MissionManager } from './missions/MissionManager';
import type { AppMode } from './missions/types';
import { ArduinoRunner } from './physics/ArduinoRunner';
import { SimulationEngine } from './physics/SimulationEngine';
import { SimulatorApp } from './scene/SimulatorApp';
import { HudController } from './ui/HudController';
import { RESISTOR_PRESETS } from './utils/resistorColorCode';
import './styles.css';

const ECO_STORAGE_KEY = 'arduino3d_eco_mode';
const THEME_STORAGE_KEY = 'arduino3d_theme';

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

const eventBus = new EventBus();
const simulationEngine = new SimulationEngine(eventBus);
const arduinoRunner = new ArduinoRunner(eventBus);
const missionManager = new MissionManager();
const buzzerAudio = new BuzzerAudio();

const viewport = document.getElementById('viewport')!;
let app: SimulatorApp;
let sceneReady = false;
let currentSelectionType: 'none' | 'component' | 'wire' = 'none';
let currentSelectedKind:
  | 'led'
  | 'resistor'
  | 'button'
  | 'buzzer'
  | 'potentiometer'
  | 'ldr'
  | 'rgb_led'
  | null = null;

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
      hud.showVictory(
        missionManager.getCurrentMission(),
        missionManager.hasNextMission(),
      );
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
    const json = serializeProject(app.exportWorkbenchSnapshot(), hud.getCode());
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
      hud.setCode(project.code);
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
  onCodeRun: (source) => {
    simulationEngine.setRunning(true);
    arduinoRunner.start(source);
  },
  onCodeStop: () => {
    arduinoRunner.stop();
  },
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
});

const initialEco = readSavedEcoMode();
const initialDark = readSavedDarkTheme();
hud.setEcoMode(initialEco);
hud.setDarkTheme(initialDark);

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
    hud.hideLoading();
    loadCurrentMission();
  })
  .catch((err) => {
    console.error('Failed to initialize 3D simulator:', err);
    hud.showLoadingError('Ошибка загрузки 3D-моделей. Подробности в консоли.');
  });
