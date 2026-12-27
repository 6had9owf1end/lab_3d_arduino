import { EventBus } from './core/EventBus';
import { SimulationEngine } from './physics/SimulationEngine';
import { SimulatorApp } from './scene/SimulatorApp';
import { HudController } from './ui/HudController';
import './styles.css';

const eventBus = new EventBus();
const simulationEngine = new SimulationEngine(eventBus);

eventBus.onComponentPlaced((e) => console.info('[EventBus] onComponentPlaced', e));
eventBus.onComponentRemoved((e) => console.info('[EventBus] onComponentRemoved', e));
eventBus.onWireConnected((e) => console.info('[EventBus] onWireConnected', e));
eventBus.onWireRemoved((e) => console.info('[EventBus] onWireRemoved', e));

const viewport = document.getElementById('viewport')!;

let app: SimulatorApp;

const hud = new HudController({
  onCameraPreset: (preset) => app.setCameraPreset(preset),
  onXRayToggle: (enabled) => app.setXRay(enabled),
  onToggleComponent: (kind) => app.togglePlacementMode(kind),
  onWireColorSelect: (color) => app.setSelectedWireColor(color),
  onDeleteSelected: () => app.deleteSelection(),
  onToggleSimulation: () => simulationEngine.toggleRunning(),
  onToggleD13: () => simulationEngine.toggleD13(),
  onRepairBurned: () => simulationEngine.repairBurnedComponents(),
});

app = new SimulatorApp(viewport, eventBus, {
  onTooltipChange: (state) => hud.setTooltip(state),
  onSelectionChange: (state) => hud.setSelection(state),
  onPlacementModeChange: (kind) => hud.setPlacementMode(kind),
  onDrawingWireChange: (active) => hud.setDrawingWire(active),
  onSimulationStateChange: (state) => hud.setSimulationState(state),
});

app
  .init()
  .then(() => {
    hud.hideLoading();
    simulationEngine.recalculate();
  })
  .catch((err) => {
    console.error('Failed to initialize 3D simulator:', err);
    hud.showLoadingError('Ошибка загрузки 3D-моделей. Подробности в консоли.');
  });
