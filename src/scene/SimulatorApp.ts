import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import { HistoryManager } from '../core/HistoryManager';
import { PinRegistry } from '../core/PinRegistry';
import {
  LED_COLOR_SPECS,
  PITCH,
  type CameraPresetId,
  type ComponentKind,
  type LedColorId,
  type SelectionState,
  type TooltipState,
  type WireColorId,
  type WorkbenchSnapshot,
} from '../core/types';
import type { MissionPreset } from '../missions/types';
import { lookupPinVoltage } from '../physics/MnaSolver';
import type { SimulationState } from '../physics/types';
import { formatResistance } from '../utils/resistorColorCode';
import { snapToGridCm } from '../utils/serialPlotter';
import { ComponentPlacer } from './ComponentPlacer';
import { attachGlowToMesh, disposeSharedGlowTexture } from './GlowSprite';
import { loadAllModels } from './ModelLoader';
import { PinInteractionLayer } from './PinInteractionLayer';
import { SimulatorScene } from './SimulatorScene';
import { SmokeEffect } from './SmokeEffect';
import { WIRE_ROUTE_Y, WireManager } from './WireManager';

export interface AppUiCallbacks {
  onTooltipChange: (state: TooltipState) => void;
  onSelectionChange: (state: SelectionState) => void;
  onPlacementModeChange: (kind: ComponentKind | null) => void;
  onMovingChange: (active: boolean) => void;
  onDrawingWireChange: (active: boolean) => void;
  onProbeModeChange?: (active: boolean) => void;
  onSimulationStateChange?: (state: SimulationState) => void;
  onSuggestEcoMode?: (avgFrameMs: number) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onBatchPhysics?: (batching: boolean) => void;
  onWorkbenchChanged?: () => void;
}

export class SimulatorApp {
  readonly pinRegistry = new PinRegistry();
  private readonly simScene: SimulatorScene;
  private pinLayer!: PinInteractionLayer;
  private componentPlacer!: ComponentPlacer;
  private wireManager!: WireManager;
  private smokeEffect!: SmokeEffect;

  private ledOnMat: THREE.MeshStandardMaterial | null = null;
  private ledLMat: THREE.MeshStandardMaterial | null = null;
  private ledOnGlowSprite: THREE.Sprite | null = null;
  private ledOnGlowMat: THREE.SpriteMaterial | null = null;
  private ledLGlowSprite: THREE.Sprite | null = null;
  private ledLGlowMat: THREE.SpriteMaterial | null = null;
  private lastSimState: SimulationState | null = null;
  private lastBurnEventSeq = 0;
  private simUnsub: (() => void) | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly wirePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WIRE_ROUTE_Y);

  private pointerDownPos: { x: number; y: number } | null = null;
  private pressedButtonId: string | null = null;
  private lastHoveredPinId: string | null = null;
  private lastHoveredCompId: string | null = null;
  private isCameraInteracting = false;
  private lastPointerMoveTime = 0;
  private pointerThrottleTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPointer: { x: number; y: number } | null = null;
  private readonly history = new HistoryManager(40);
  private suppressHistory = false;
  private readonlyMode = false;
  private probeMode = false;
  private ready = false;

  constructor(
    container: HTMLElement,
    readonly eventBus: EventBus,
    private readonly ui: AppUiCallbacks,
  ) {
    this.simScene = new SimulatorScene(container);
  }

  async init(): Promise<void> {
    const models = await loadAllModels();
    this.simScene.placeBoards(models.arduino, models.breadboard);

    const unoPins = this.pinRegistry.registerFromObject(models.arduino, 'arduino');
    const bbPins = this.pinRegistry.registerFromObject(models.breadboard, 'breadboard');
    console.info(`[PinRegistry] Registered ${unoPins} Arduino pins + ${bbPins} breadboard holes`);

    this.pinLayer = new PinInteractionLayer(
      this.simScene.scene,
      this.pinRegistry,
      models.breadboard,
    );
    this.componentPlacer = new ComponentPlacer(
      this.simScene.scene,
      models,
      this.pinRegistry,
      this.pinLayer,
      this.eventBus,
    );
    this.wireManager = new WireManager(
      this.simScene.scene,
      this.pinRegistry,
      this.eventBus,
    );
    this.smokeEffect = new SmokeEffect(this.simScene.scene);

    // Cache onboard Arduino LED_ON / LED_L materials (start OFF until simulation starts)
    models.arduino.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = mesh.name;
      const parentName = mesh.parent?.name ?? '';
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const std = mat as THREE.MeshStandardMaterial;
      if (name === 'LED_ON' || parentName === 'LED_ON' || mat.name === 'mat_LED_ON') {
        this.ledOnMat = std;
        std.emissive.set('#2ecc71');
        std.emissiveIntensity = 0;
        if (!this.ledOnGlowSprite) {
          const glow = attachGlowToMesh(mesh, '#2ecc71', 0.03);
          this.ledOnGlowSprite = glow.sprite;
          this.ledOnGlowMat = glow.material;
        }
      } else if (name === 'LED_L' || parentName === 'LED_L' || mat.name === 'mat_LED_L') {
        this.ledLMat = std;
        std.emissive.set('#f59e0b');
        std.emissiveIntensity = 0;
        if (!this.ledLGlowSprite) {
          const glow = attachGlowToMesh(mesh, '#f59e0b', 0.03);
          this.ledLGlowSprite = glow.sprite;
          this.ledLGlowMat = glow.material;
        }
      }
    });

    this.simScene.setAnimationCallback((dt, nowSec) => {
      const ledsAnimating = this.componentPlacer.tickLedAnimations(nowSec, dt);
      const smokeAnimating = this.smokeEffect.update(dt);
      return ledsAnimating || smokeAnimating;
    });

    this.simScene.setSlowFrameCallback((avgMs) => {
      this.ui.onSuggestEcoMode?.(avgMs);
    });

    // Disable pin raycasting while rotating/panning/zooming with OrbitControls
    this.simScene.controls.addEventListener('start', () => {
      this.isCameraInteracting = true;
      this.clearPointerThrottle();
      if (this.lastHoveredPinId !== null || this.lastHoveredCompId !== null) {
        this.lastHoveredPinId = null;
        this.lastHoveredCompId = null;
        this.pinLayer.setHoverPin(null, this.wireManager.getStartPin());
      }
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    });
    this.simScene.controls.addEventListener('end', () => {
      this.isCameraInteracting = false;
    });

    this.simUnsub = this.eventBus.onSimulationStateChanged((state) => {
      this.applySimulationState(state);
    });
    this.history.onChange((canUndo, canRedo) => {
      this.ui.onHistoryChange?.(canUndo, canRedo);
    });

    this.bindEvents();
    this.ready = true;
    this.history.reset(this.exportWorkbenchSnapshot());
    this.simScene.invalidateShadows();
  }

  setEcoMode(enabled: boolean): void {
    this.simScene.setEcoMode(enabled);
  }

  isEcoMode(): boolean {
    return this.simScene.isEcoMode();
  }

  isDarkTheme(): boolean {
    return this.simScene.isDarkTheme();
  }

  isReadonly(): boolean {
    return this.readonlyMode;
  }

  setReadonly(enabled: boolean): void {
    this.readonlyMode = enabled;
    if (enabled && this.ready) {
      this.cancelActiveToolOrSelection();
    }
  }

  isProbeMode(): boolean {
    return this.probeMode;
  }

  setProbeMode(enabled: boolean): void {
    if (!this.ready) return;
    if (this.probeMode === enabled) return;
    this.probeMode = enabled;
    if (enabled) {
      this.releasePressedButton();
      if (this.componentPlacer.isMoving()) {
        this.componentPlacer.cancelMove();
        this.ui.onMovingChange(false);
      }
      if (this.componentPlacer.getActiveKind()) {
        this.componentPlacer.setMode(null);
        this.ui.onPlacementModeChange(null);
      }
      if (this.wireManager.isDrawing()) {
        this.wireManager.cancelWire();
        this.ui.onDrawingWireChange(false);
      }
    } else {
      this.lastHoveredPinId = null;
      this.lastHoveredCompId = null;
      this.pinLayer.setHoverPin(null);
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    }
    this.simScene.domElement.classList.toggle('is-probe-mode', enabled);
    if (!enabled) {
      this.simScene.domElement.style.cursor = 'grab';
    } else {
      this.simScene.domElement.style.cursor = '';
    }
    this.ui.onProbeModeChange?.(enabled);
    this.simScene.requestRender();
  }

  toggleProbeMode(): void {
    this.setProbeMode(!this.probeMode);
  }

  setDarkTheme(enabled: boolean): void {
    this.simScene.setDarkTheme(enabled);
    if (this.ready) {
      this.componentPlacer.setDarkTheme(enabled);
      this.updateOnboardLeds();
    }
  }

  private updateOnboardLeds(): void {
    const dark = this.simScene.isDarkTheme();
    const on = Boolean(this.lastSimState?.arduinoLedOn);
    const l = Boolean(this.lastSimState?.arduinoLedL);
    const scale = dark ? 0.78 : 0.55;
    const opacity = dark ? 0.85 : 0.55;

    if (this.ledOnMat) {
      this.ledOnMat.emissiveIntensity = on ? (dark ? 3.0 : 2.2) : 0;
    }
    if (this.ledOnGlowSprite && this.ledOnGlowMat) {
      this.ledOnGlowSprite.visible = on;
      this.ledOnGlowMat.opacity = on ? opacity : 0;
      this.ledOnGlowSprite.scale.set(scale, scale, 1);
    }

    if (this.ledLMat) {
      this.ledLMat.emissiveIntensity = l ? (dark ? 3.2 : 2.4) : 0;
    }
    if (this.ledLGlowSprite && this.ledLGlowMat) {
      this.ledLGlowSprite.visible = l;
      this.ledLGlowMat.opacity = l ? opacity : 0;
      this.ledLGlowSprite.scale.set(scale, scale, 1);
    }
  }

  setHintPins(pinIds: readonly string[]): void {
    if (!this.ready) return;
    this.pinLayer.setHintHighlight(pinIds);
    this.simScene.requestRender();
  }

  clearHintPins(): void {
    if (!this.ready) return;
    this.pinLayer.clearHintHighlight();
    this.simScene.requestRender();
  }

  cancelPlacementIfDisallowed(allowed: readonly ComponentKind[]): void {
    if (!this.ready) return;
    const active = this.componentPlacer.getActiveKind();
    if (active && !allowed.includes(active)) {
      this.componentPlacer.setMode(null);
      this.ui.onPlacementModeChange(null);
      this.simScene.requestRender();
    }
  }

  clearWorkbench(): void {
    if (!this.ready) return;
    this.releasePressedButton();
    this.clearPointerThrottle();
    this.wireManager.clearAll();
    this.componentPlacer.clearAll();
    this.smokeEffect.clear();
    this.pinLayer.setHoverPin(null);
    this.pinLayer.clearHintHighlight();
    this.pinLayer.clearSnapHighlight();
    this.lastHoveredPinId = null;
    this.lastHoveredCompId = null;
    this.lastBurnEventSeq = 0;
    this.ui.onPlacementModeChange(null);
    this.ui.onMovingChange(false);
    this.ui.onDrawingWireChange(false);
    this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    this.syncSelectionUi();
    this.simScene.invalidateShadows();
  }

  exportWorkbenchSnapshot(): WorkbenchSnapshot {
    return {
      components: this.componentPlacer.exportComponents(),
      wires: this.wireManager.exportWires(),
    };
  }

  private pushHistory(): void {
    if (!this.ready || this.suppressHistory) return;
    if (this.history.push(this.exportWorkbenchSnapshot())) {
      this.ui.onWorkbenchChanged?.();
    }
  }

  applyWorkbenchSnapshot(snapshot: WorkbenchSnapshot, resetHistory = false): void {
    if (!this.ready) return;
    this.suppressHistory = true;
    this.ui.onBatchPhysics?.(true);
    try {
      this.clearWorkbench();
      for (const c of snapshot.components) {
        this.componentPlacer.placeSavedComponent(c);
      }
      for (const w of snapshot.wires) {
        this.wireManager.connectPreset(w.fromPinId, w.toPinId, w.color, w.waypoints);
      }
    } finally {
      this.ui.onBatchPhysics?.(false);
      this.suppressHistory = false;
    }
    if (resetHistory) {
      this.history.reset(this.exportWorkbenchSnapshot());
    }
    this.syncSelectionUi();
    this.simScene.invalidateShadows();
  }

  clearWorkbenchWithHistory(): void {
    if (!this.ready || this.readonlyMode) return;
    this.ui.onBatchPhysics?.(true);
    try {
      this.clearWorkbench();
    } finally {
      this.ui.onBatchPhysics?.(false);
    }
    this.pushHistory();
  }

  undo(): void {
    if (!this.ready || this.readonlyMode) return;
    this.cancelActiveToolOrSelection();
    const prev = this.history.undo();
    if (prev) {
      this.applyWorkbenchSnapshot(prev, false);
      this.ui.onWorkbenchChanged?.();
    }
  }

  redo(): void {
    if (!this.ready || this.readonlyMode) return;
    this.cancelActiveToolOrSelection();
    const next = this.history.redo();
    if (next) {
      this.applyWorkbenchSnapshot(next, false);
      this.ui.onWorkbenchChanged?.();
    }
  }

  loadMissionPreset(preset?: MissionPreset): void {
    if (!this.ready) return;
    this.suppressHistory = true;
    this.ui.onBatchPhysics?.(true);
    try {
      this.clearWorkbench();
      if (preset) {
        for (const c of preset.components) {
          this.componentPlacer.placePreset(
            c.kind,
            c.pinA,
            c.pinB,
            c.rotationDeg,
            c.resistanceOhms,
          );
        }
        for (const w of preset.wires) {
          this.wireManager.connectPreset(w.fromPinId, w.toPinId, w.color);
        }
      }
    } finally {
      this.ui.onBatchPhysics?.(false);
      this.suppressHistory = false;
    }
    this.history.reset(this.exportWorkbenchSnapshot());
    this.simScene.invalidateShadows();
  }

  getNextResistorOhms(): number {
    return this.componentPlacer.getNextResistorOhms();
  }

  setNextResistorOhms(ohms: number): void {
    this.componentPlacer.setNextResistorOhms(ohms);
    this.simScene.requestRender();
  }

  setSelectedResistorOhms(ohms: number): void {
    if (this.readonlyMode) return;
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'resistor') return;
    if (this.componentPlacer.setComponentResistance(sel.id, ohms)) {
      this.pushHistory();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setNextLedColor(color: LedColorId): void {
    this.componentPlacer.setNextLedColor(color);
    this.simScene.requestRender();
  }

  setSelectedLedColor(color: LedColorId): void {
    if (this.readonlyMode) return;
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'led') return;
    if (this.componentPlacer.setComponentLedColor(sel.id, color)) {
      this.pushHistory();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setSelectedButtonPressed(pressed: boolean): void {
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'button') return;
    if (this.componentPlacer.setButtonPressed(sel.id, pressed)) {
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setSelectedPotPosition(pos: number): void {
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'potentiometer') return;
    if (this.componentPlacer.setPotPosition(sel.id, pos)) {
      if (!this.readonlyMode) this.ui.onWorkbenchChanged?.();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setSelectedLdrLight(light: number): void {
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'ldr') return;
    if (this.componentPlacer.setLdrLightLevel(sel.id, light)) {
      if (!this.readonlyMode) this.ui.onWorkbenchChanged?.();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setSelectedHcsr04Distance(cm: number): void {
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'hcsr04') return;
    if (this.componentPlacer.setHcsr04Distance(sel.id, cm)) {
      if (!this.readonlyMode) this.ui.onWorkbenchChanged?.();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setSelectedIrObstacle(detected: boolean): void {
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'ir_obstacle') return;
    if (this.componentPlacer.setIrObstacleDetected(sel.id, detected)) {
      if (!this.readonlyMode) this.ui.onWorkbenchChanged?.();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  toggleSelectedSlideSwitch(): void {
    const sel = this.componentPlacer.getSelectedInfo();
    if (!sel || sel.kind !== 'slide_switch') return;
    if (this.componentPlacer.toggleSlideSwitch(sel.id)) {
      if (!this.readonlyMode) this.pushHistory();
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  private releasePressedButton(): void {
    if (!this.pressedButtonId) return;
    const id = this.pressedButtonId;
    this.pressedButtonId = null;
    this.componentPlacer.setButtonPressed(id, false);
    this.simScene.controls.enabled = true;
    this.syncSelectionUi();
    this.simScene.requestRender();
  }

  private clearPointerThrottle(): void {
    if (this.pointerThrottleTimer !== null) {
      clearTimeout(this.pointerThrottleTimer);
      this.pointerThrottleTimer = null;
    }
    this.pendingPointer = null;
  }

  private applySimulationState(state: SimulationState): void {
    this.lastSimState = state;
    this.updateOnboardLeds();

    if (this.ready) {
      this.componentPlacer.applySimulationState(state);

      if (state.latestBurned && state.latestBurned.eventSeq !== this.lastBurnEventSeq) {
        this.lastBurnEventSeq = state.latestBurned.eventSeq;
        const pos = this.componentPlacer.getComponentWorldPosition(state.latestBurned.id);
        if (pos) {
          this.smokeEffect.spawn(pos);
        }
      }

      this.syncSelectionUi();
      this.simScene.requestRender();
    }

    this.ui.onSimulationStateChange?.(state);
  }

  private getComponentStatusText(id: string): { subtext: string; alert: boolean } | null {
    const st = this.lastSimState;
    if (!st) return null;

    const led = st.leds[id];
    if (led) {
      if (led.status === 'BURNED') {
        const ma = led.burnedCurrentMa ? ` (${led.burnedCurrentMa.toFixed(0)} мА)` : '';
        return { subtext: `Сгорел!${ma}`, alert: true };
      }
      if (led.selfShorted) {
        return { subtext: 'Закорочен сам на себя (0 мА)', alert: true };
      }
      if (led.reversedPolarity) {
        return { subtext: 'Перепутана полярность (+/-)', alert: true };
      }
      if (led.status === 'OVERHEAT') {
        return {
          subtext: `Перегрев! ${led.currentMa.toFixed(1)} мА — слишком большой ток`,
          alert: true,
        };
      }
      if (led.status === 'NORMAL') {
        return { subtext: `${led.currentMa.toFixed(1)} мА (норма)`, alert: false };
      }
      return { subtext: st.running ? '0 мА (выкл)' : 'Симуляция остановлена', alert: false };
    }

    const res = st.resistors[id];
    if (res) {
      const label = formatResistance(res.resistanceOhms);
      if (res.selfShorted) {
        return { subtext: `${label} · закорочен сам на себя (0 мА)`, alert: true };
      }
      if (!st.running) {
        return { subtext: `${label} · остановлено`, alert: false };
      }
      return {
        subtext: `${label} · ${res.currentMa.toFixed(1)} мА`,
        alert: false,
      };
    }

    const btn = st.buttons[id];
    if (btn) {
      if (btn.selfShorted) {
        return { subtext: 'Пара 1 замкнута на пару 2', alert: true };
      }
      if (btn.pressed) {
        return { subtext: `Нажата · ${btn.currentMa.toFixed(1)} мА`, alert: false };
      }
      return { subtext: 'Отпущена (удерживайте ЛКМ)', alert: false };
    }

    const bz = st.buzzers[id];
    if (bz) {
      if (bz.selfShorted) return { subtext: 'Закорочена сама на себя', alert: true };
      if (bz.reversedPolarity) return { subtext: 'Перепутана полярность (+/-)', alert: true };
      if (bz.active) {
        const freq = Math.round(bz.frequencyHz ?? 880);
        return { subtext: `Звучит ${freq} Гц · ${bz.currentMa.toFixed(1)} мА`, alert: false };
      }
      return { subtext: st.running ? `${bz.currentMa.toFixed(1)} мА (тихо)` : 'Остановлено', alert: false };
    }

    const pot = st.potentiometers[id];
    if (pot) {
      return {
        subtext: `${Math.round(pot.position * 100)}% · Vw = ${pot.wiperVoltage.toFixed(2)} В`,
        alert: false,
      };
    }

    const ldr = st.ldrs[id];
    if (ldr) {
      return {
        subtext: `${formatResistance(ldr.resistanceOhms)} · ${ldr.currentMa.toFixed(2)} мА`,
        alert: ldr.selfShorted,
      };
    }

    const rgb = st.rgbLeds[id];
    if (rgb) {
      const { r, g, b } = rgb.channels;
      const alert =
        r.status === 'BURNED' || g.status === 'BURNED' || b.status === 'BURNED' ||
        r.status === 'OVERHEAT' || g.status === 'OVERHEAT' || b.status === 'OVERHEAT';
      return {
        subtext: `R:${r.currentMa.toFixed(0)} G:${g.currentMa.toFixed(0)} B:${b.currentMa.toFixed(0)} мА`,
        alert,
      };
    }

    const servo = st.servos[id];
    if (servo) {
      if (!servo.powered) return { subtext: 'Нет питания (VCC→5V, GND→GND)', alert: true };
      const pin = servo.signalPinId ? servo.signalPinId.replace(/^pin_/, '') : 'нет';
      return { subtext: `${Math.round(servo.angle)}° · SIG: ${pin}`, alert: false };
    }

    const hc = st.hcsr04s[id];
    if (hc) {
      if (!hc.powered) return { subtext: 'Нет питания (VCC→5V, GND→GND)', alert: true };
      return { subtext: `${Math.round(hc.distanceCm)} см (${Math.round(hc.distanceCm * 58)} мкс)`, alert: false };
    }

    const irRx = st.irReceivers[id];
    if (irRx) {
      if (!irRx.powered) return { subtext: 'Нет питания (VCC→5V, GND→GND)', alert: true };
      return { subtext: 'Готов к приёму ИК-пульта', alert: false };
    }

    const obs = st.irObstacles[id];
    if (obs) {
      if (!obs.powered) return { subtext: 'Нет питания (VCC→5V, GND→GND)', alert: true };
      return {
        subtext: obs.obstacleDetected ? 'Препятствие! OUT = LOW (0 В)' : 'Чисто · OUT = HIGH (5 В)',
        alert: obs.obstacleDetected,
      };
    }

    const lcd = st.lcds[id];
    if (lcd) {
      if (!lcd.powered) return { subtext: 'Нет питания (VCC→5V, GND→GND)', alert: true };
      if (!lcd.i2cConnected) return { subtext: 'Подключи SDA→A4, SCL→A5', alert: true };
      return { subtext: lcd.backlight ? 'I2C OK · Подсветка вкл' : 'I2C OK · Подсветка выкл', alert: false };
    }

    const bat = st.batteries[id];
    if (bat) {
      if (bat.selfShorted) return { subtext: 'КЗ (+ и − замкнуты)', alert: true };
      return { subtext: `9.0 В · ${bat.currentMa.toFixed(1)} мА`, alert: false };
    }

    const sw = st.slideSwitches[id];
    if (sw) {
      return {
        subtext: `Позиция ${sw.position + 1} · ${sw.currentMa.toFixed(1)} мА (клик — переключить)`,
        alert: false,
      };
    }

    const mot = st.dcMotors[id];
    if (mot) {
      if (mot.selfShorted) return { subtext: 'Закорочен сам на себя', alert: true };
      if (mot.spinning) {
        const dir = mot.currentMa >= 0 ? '↻' : '↺';
        return { subtext: `${dir} ${Math.abs(mot.currentMa).toFixed(0)} мА · крутится`, alert: false };
      }
      return { subtext: `${Math.abs(mot.currentMa).toFixed(1)} мА (остановлен)`, alert: false };
    }

    const npn = st.transistors[id];
    if (npn) {
      return {
        subtext: npn.conducting
          ? `Открыт · Vbe=${npn.vbe.toFixed(2)} В · Ic=${npn.collectorCurrentMa.toFixed(0)} мА`
          : `Закрыт · Vbe=${npn.vbe.toFixed(2)} В`,
        alert: false,
      };
    }

    const neo = st.neoPixels[id];
    if (neo) {
      if (!neo.powered) return { subtext: 'Нет питания (VCC→5V, GND→GND)', alert: true };
      const litCount = neo.pixels.filter((p) => p[0] > 0 || p[1] > 0 || p[2] > 0).length;
      return { subtext: `Питание OK · горят ${litCount}/8`, alert: false };
    }

    return null;
  }

  setCameraPreset(preset: CameraPresetId): void {
    this.simScene.setCameraPreset(preset);
  }

  setXRay(enabled: boolean): void {
    if (!this.ready) return;
    this.pinLayer.setXRay(enabled);
    this.simScene.requestRender();
  }

  togglePlacementMode(kind: ComponentKind): void {
    if (!this.ready || this.readonlyMode) return;
    if (this.probeMode) {
      this.setProbeMode(false);
    }
    if (this.componentPlacer.isMoving()) {
      this.componentPlacer.cancelMove();
      this.ui.onMovingChange(false);
    }
    if (this.wireManager.isDrawing()) {
      this.wireManager.cancelWire();
      this.ui.onDrawingWireChange(false);
    }
    this.componentPlacer.setMode(kind);
    const active = this.componentPlacer.getActiveKind();
    this.ui.onPlacementModeChange(active);
    this.syncSelectionUi();
    if (active) {
      this.pinLayer.setHoverPin(null);
      this.lastHoveredPinId = null;
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    }
    this.simScene.requestRender();
  }

  startMoveSelected(): void {
    if (!this.ready || this.readonlyMode) return;
    if (this.probeMode) {
      this.setProbeMode(false);
    }
    if (this.componentPlacer.isMoving() || !this.componentPlacer.getSelectedId()) return;
    this.releasePressedButton();
    if (this.wireManager.isDrawing()) {
      this.wireManager.cancelWire();
      this.ui.onDrawingWireChange(false);
    }
    if (this.componentPlacer.getActiveKind()) {
      this.componentPlacer.setMode(null);
      this.ui.onPlacementModeChange(null);
    }
    if (this.componentPlacer.startMoveSelected()) {
      this.pinLayer.setHoverPin(null);
      this.lastHoveredPinId = null;
      this.ui.onMovingChange(true);
      this.syncSelectionUi();
      this.simScene.requestRender();
    }
  }

  setSelectedWireColor(color: WireColorId): void {
    if (!this.ready || this.readonlyMode) return;
    const info = this.wireManager.getSelectedInfo();
    if (!info) return;
    this.wireManager.setWireColor(info.id, color);
    this.pushHistory();
    this.syncSelectionUi();
    this.simScene.requestRender();
  }

  deleteSelection(): void {
    if (!this.ready || this.readonlyMode) return;
    if (this.componentPlacer.deleteSelected() || this.wireManager.deleteSelected()) {
      this.pushHistory();
      this.syncSelectionUi();
      this.simScene.invalidateShadows();
    }
  }

  private cancelActiveToolOrSelection(): void {
    if (this.probeMode) {
      this.setProbeMode(false);
      return;
    }
    if (this.componentPlacer.isMoving()) {
      this.componentPlacer.cancelMove();
      this.ui.onMovingChange(false);
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
      this.syncSelectionUi();
      this.simScene.requestRender();
      return;
    }
    if (this.componentPlacer.getActiveKind()) {
      this.componentPlacer.setMode(null);
      this.ui.onPlacementModeChange(null);
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
      this.simScene.requestRender();
      return;
    }
    if (this.wireManager.isDrawing()) {
      this.wireManager.cancelWire();
      this.pinLayer.setHoverPin(null);
      this.lastHoveredPinId = null;
      this.ui.onDrawingWireChange(false);
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
      this.simScene.requestRender();
      return;
    }
    this.componentPlacer.select(null);
    this.wireManager.select(null);
    this.syncSelectionUi();
    this.simScene.requestRender();
  }

  private syncSelectionUi(): void {
    const comp = this.componentPlacer.getSelectedInfo();
    if (comp) {
      const diag = this.getComponentStatusText(comp.id);
      const label =
        comp.kind === 'resistor'
          ? diag
            ? `${comp.label} · ${diag.subtext.split('·').slice(1).join('·').trim() || diag.subtext}`
            : comp.label
          : diag
            ? `${comp.label} — ${diag.subtext}`
            : comp.label;
      this.ui.onSelectionChange({
        type: 'component',
        id: comp.id,
        kind: comp.kind,
        label,
        resistanceOhms: comp.resistanceOhms,
        ledColor: comp.ledColor,
        pressed: comp.pressed,
        potPosition: comp.potPosition,
        lightLevel: comp.lightLevel,
        distanceCm: comp.distanceCm,
        obstacleDetected: comp.obstacleDetected,
        switchPosition: comp.switchPosition,
      });
      return;
    }
    const wire = this.wireManager.getSelectedInfo();
    if (wire) {
      this.ui.onSelectionChange({
        type: 'wire',
        id: wire.id,
        color: wire.color,
        fromName: wire.fromName,
        toName: wire.toName,
      });
      return;
    }
    this.ui.onSelectionChange({ type: 'none' });
  }

  private updateRaycaster(clientX: number, clientY: number): void {
    const rect = this.simScene.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.simScene.camera);
  }

  private bindEvents(): void {
    const dom = this.simScene.domElement;

    dom.addEventListener('pointermove', (ev) => this.handlePointerMove(ev));
    dom.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      if (
        this.ready &&
        !this.probeMode &&
        !this.componentPlacer.isMoving() &&
        !this.componentPlacer.getActiveKind() &&
        !this.wireManager.isDrawing()
      ) {
        this.updateRaycaster(ev.clientX, ev.clientY);
        const compId = this.componentPlacer.raycastComponent(this.raycaster);
        if (compId && this.componentPlacer.isButton(compId)) {
          this.pressedButtonId = compId;
          this.pointerDownPos = null;
          this.simScene.controls.enabled = false;
          this.wireManager.select(null);
          this.componentPlacer.select(compId);
          this.componentPlacer.setButtonPressed(compId, true);
          this.syncSelectionUi();
          this.simScene.requestRender();
          return;
        }
      }
      this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
    });
    window.addEventListener('pointerup', () => this.releasePressedButton());
    window.addEventListener('blur', () => this.releasePressedButton());
    dom.addEventListener('pointerup', (ev) => this.handlePointerUp(ev));
    dom.addEventListener('pointerleave', () => {
      this.clearPointerThrottle();
      if (this.lastHoveredPinId !== null || this.wireManager.isDrawing()) {
        this.lastHoveredPinId = null;
        this.pinLayer.setHoverPin(null, this.wireManager.getStartPin());
        this.simScene.requestRender();
      }
      this.lastHoveredCompId = null;
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    });
    dom.addEventListener('contextmenu', (ev) => {
      if (
        this.probeMode ||
        this.componentPlacer.isMoving() ||
        this.componentPlacer.getActiveKind() ||
        this.wireManager.isDrawing()
      ) {
        ev.preventDefault();
        this.cancelActiveToolOrSelection();
      }
    });

    window.addEventListener('keydown', (ev) => this.handleKeyDown(ev));
  }

  private handlePointerMove(ev: PointerEvent): void {
    if (!this.ready || this.isCameraInteracting) return;

    const now = performance.now();
    const elapsed = now - this.lastPointerMoveTime;
    const minIntervalMs = 33; // ~30 Hz throttle to avoid CPU spikes

    if (elapsed >= minIntervalMs) {
      this.clearPointerThrottle();
      this.lastPointerMoveTime = now;
      this.processPointerMove(ev.clientX, ev.clientY);
      return;
    }

    this.pendingPointer = { x: ev.clientX, y: ev.clientY };
    if (this.pointerThrottleTimer === null) {
      this.pointerThrottleTimer = setTimeout(() => {
        this.pointerThrottleTimer = null;
        const next = this.pendingPointer;
        this.pendingPointer = null;
        if (!next || !this.ready || this.isCameraInteracting) return;
        this.lastPointerMoveTime = performance.now();
        this.processPointerMove(next.x, next.y);
      }, minIntervalMs - elapsed);
    }
  }

  private formatProbeComponentReadout(compId: string): { title: string; subtext: string; alert: boolean } {
    const compRec = this.componentPlacer.getComponentRecord(compId);
    const st = this.lastSimState;
    let title = 'Компонент';
    if (compRec?.kind === 'resistor') title = `Резистор ${formatResistance(compRec.resistanceOhms ?? 220)}`;
    else if (compRec?.kind === 'led') title = `${LED_COLOR_SPECS[compRec.ledColor ?? 'red'].label} LED`;
    else if (compRec?.kind === 'button') title = 'Кнопка (4 pin)';
    else if (compRec?.kind === 'buzzer') title = 'Пищалка (Buzzer)';
    else if (compRec?.kind === 'potentiometer') title = 'Потенциометр 10 кОм';
    else if (compRec?.kind === 'ldr') title = 'Фоторезистор (LDR)';
    else if (compRec?.kind === 'rgb_led') title = 'RGB LED';
    else if (compRec?.kind === 'servo') title = 'Сервопривод SG90';
    else if (compRec?.kind === 'hcsr04') title = 'HC-SR04';
    else if (compRec?.kind === 'ir_receiver') title = 'ИК-приёмник VS1838B';
    else if (compRec?.kind === 'ir_obstacle') title = 'ИК-датчик препятствий';
    else if (compRec?.kind === 'lcd1602') title = 'LCD 1602 (I2C)';
    else if (compRec?.kind === 'battery_9v') title = 'Батарейка 9V';
    else if (compRec?.kind === 'slide_switch') title = 'Переключатель';
    else if (compRec?.kind === 'dc_motor') title = 'DC-моторчик';
    else if (compRec?.kind === 'transistor_npn') title = 'NPN-транзистор';
    else if (compRec?.kind === 'neopixel_8') title = 'NeoPixel 8';

    if (!st || !st.running) {
      return { title: `⚡ ${title}`, subtext: '0.00 В · симуляция остановлена', alert: false };
    }
    if (st.shortCircuit) {
      return { title: `⚡ ${title}`, subtext: 'КЗ — защита питания (0.00 В)', alert: true };
    }

    const res = st.resistors[compId];
    if (res) {
      return {
        title: `⚡ ${title}`,
        subtext: `${res.voltageDrop.toFixed(2)} В · ${res.currentMa.toFixed(2)} мА · ${res.powerMw.toFixed(1)} мВт`,
        alert: res.selfShorted,
      };
    }

    const led = st.leds[compId];
    if (led) {
      const powerMw = Math.max(0, led.voltageDrop * led.currentMa);
      const alert = led.status === 'OVERHEAT' || led.status === 'BURNED' || led.reversedPolarity;
      const suffix =
        led.status === 'BURNED'
          ? ' · сгорел'
          : led.reversedPolarity
            ? ' · обр. полярн.'
            : '';
      return {
        title: `⚡ ${title}`,
        subtext: `${led.voltageDrop.toFixed(2)} В · ${led.currentMa.toFixed(2)} мА · ${powerMw.toFixed(1)} мВт${suffix}`,
        alert,
      };
    }

    const rgb = st.rgbLeds[compId];
    if (rgb) {
      const { r, g, b } = rgb.channels;
      const totalMa = r.currentMa + g.currentMa + b.currentMa;
      const totalMw =
        Math.max(0, r.voltageDrop * r.currentMa) +
        Math.max(0, g.voltageDrop * g.currentMa) +
        Math.max(0, b.voltageDrop * b.currentMa);
      const alert =
        r.status === 'OVERHEAT' || g.status === 'OVERHEAT' || b.status === 'OVERHEAT' ||
        r.status === 'BURNED' || g.status === 'BURNED' || b.status === 'BURNED';
      return {
        title: `⚡ ${title}`,
        subtext: `I = ${totalMa.toFixed(1)} мА · ${totalMw.toFixed(1)} мВт (R:${r.currentMa.toFixed(0)} G:${g.currentMa.toFixed(0)} B:${b.currentMa.toFixed(0)})`,
        alert,
      };
    }

    const bz = st.buzzers[compId];
    if (bz) {
      const powerMw = Math.max(0, bz.voltageDrop * bz.currentMa);
      return {
        title: `⚡ ${title}`,
        subtext: `${bz.voltageDrop.toFixed(2)} В · ${bz.currentMa.toFixed(2)} мА · ${powerMw.toFixed(1)} мВт`,
        alert: bz.reversedPolarity || bz.selfShorted,
      };
    }

    const ldr = st.ldrs[compId];
    if (ldr) {
      const powerMw = ldr.voltageDrop * ldr.currentMa;
      return {
        title: `⚡ ${title}`,
        subtext: `${ldr.voltageDrop.toFixed(2)} В · ${ldr.currentMa.toFixed(2)} мА · ${powerMw.toFixed(1)} мВт`,
        alert: ldr.selfShorted,
      };
    }

    const btn = st.buttons[compId];
    if (btn && compRec) {
      const v1 = lookupPinVoltage(st.pinVoltages, compRec.pins.leg_1a ?? compRec.pins.leg_1b ?? '');
      const v2 = lookupPinVoltage(st.pinVoltages, compRec.pins.leg_2a ?? compRec.pins.leg_2b ?? '');
      const vd = Math.abs(v1 - v2);
      const powerMw = vd * btn.currentMa;
      return {
        title: `⚡ ${title}`,
        subtext: `${vd.toFixed(2)} В · ${btn.currentMa.toFixed(2)} мА · ${powerMw.toFixed(1)} мВт`,
        alert: btn.selfShorted,
      };
    }

    const pot = st.potentiometers[compId];
    if (pot && compRec) {
      const vL = lookupPinVoltage(st.pinVoltages, compRec.pins.leg_left ?? '');
      const vR = lookupPinVoltage(st.pinVoltages, compRec.pins.leg_right ?? '');
      const i1Ma = (Math.abs(vL - pot.wiperVoltage) / Math.max(pot.r1Ohms, 1)) * 1000;
      const i2Ma = (Math.abs(pot.wiperVoltage - vR) / Math.max(pot.r2Ohms, 1)) * 1000;
      const pMw = Math.abs(vL - pot.wiperVoltage) * i1Ma + Math.abs(pot.wiperVoltage - vR) * i2Ma;
      return {
        title: `⚡ ${title}`,
        subtext: `Vw = ${pot.wiperVoltage.toFixed(2)} В · ${Math.max(i1Ma, i2Ma).toFixed(2)} мА · ${pMw.toFixed(1)} мВт`,
        alert: false,
      };
    }

    const obs = st.irObstacles[compId];
    if (obs) {
      return {
        title: `⚡ ${title}`,
        subtext: obs.powered
          ? `OUT = ${obs.outVoltage.toFixed(2)} В (${obs.obstacleDetected ? 'LOW' : 'HIGH'})`
          : '0.00 В (нет питания)',
        alert: !obs.powered,
      };
    }

    const bat = st.batteries[compId];
    if (bat) {
      const pMw = bat.voltage * bat.currentMa;
      return {
        title: `⚡ ${title}`,
        subtext: `${bat.voltage.toFixed(2)} В · ${bat.currentMa.toFixed(2)} мА · ${pMw.toFixed(1)} мВт`,
        alert: bat.selfShorted,
      };
    }

    const sw = st.slideSwitches[compId];
    if (sw && compRec) {
      const vC = lookupPinVoltage(st.pinVoltages, compRec.pins.leg_common ?? '');
      return {
        title: `⚡ ${title}`,
        subtext: `${vC.toFixed(2)} В · ${sw.currentMa.toFixed(2)} мА · поз. ${sw.position + 1}`,
        alert: false,
      };
    }

    const mot = st.dcMotors[compId];
    if (mot) {
      const pMw = Math.abs(mot.voltageDrop * mot.currentMa);
      return {
        title: `⚡ ${title}`,
        subtext: `${Math.abs(mot.voltageDrop).toFixed(2)} В · ${mot.currentMa.toFixed(1)} мА · ${pMw.toFixed(0)} мВт`,
        alert: mot.selfShorted,
      };
    }

    const npn = st.transistors[compId];
    if (npn) {
      return {
        title: `⚡ ${title}`,
        subtext: `Vbe=${npn.vbe.toFixed(2)} В · Ic=${npn.collectorCurrentMa.toFixed(1)} мА (${npn.conducting ? 'ON' : 'OFF'})`,
        alert: false,
      };
    }

    if (compRec?.pins.leg_vcc) {
      const vcc = lookupPinVoltage(st.pinVoltages, compRec.pins.leg_vcc);
      return {
        title: `⚡ ${title}`,
        subtext: `VCC = ${vcc.toFixed(2)} В`,
        alert: vcc < 4.0,
      };
    }

    return { title: `⚡ ${title}`, subtext: '0.00 В', alert: false };
  }

  private processPointerMove(clientX: number, clientY: number): void {
    this.updateRaycaster(clientX, clientY);

    // 0. Virtual multimeter probe mode (uses same 33ms throttled raycaster)
    if (this.probeMode) {
      const st = this.lastSimState;
      this.simScene.domElement.style.cursor = '';

      const pin = this.pinLayer.raycastPin(this.raycaster);
      const nextHoverId = pin?.id ?? null;
      if (nextHoverId !== this.lastHoveredPinId) {
        this.lastHoveredPinId = nextHoverId;
        this.pinLayer.setHoverPin(pin);
        this.simScene.requestRender();
      }
      if (pin) {
        const v = st && st.running && !st.shortCircuit ? lookupPinVoltage(st.pinVoltages, pin.id) : 0;
        const sub =
          !st || !st.running
            ? '0.00 В · остановлено'
            : st.shortCircuit
              ? 'КЗ — защита питания (0.00 В)'
              : `${v.toFixed(2)} В`;
        this.ui.onTooltipChange({
          visible: true,
          text: `⚡ ${pin.displayName}`,
          subtext: sub,
          occupied: Boolean(st?.shortCircuit),
          isProbe: true,
          screenX: clientX,
          screenY: clientY,
        });
        return;
      }

      const compHit = this.componentPlacer.raycastComponent(this.raycaster);
      if (compHit) {
        this.lastHoveredCompId = compHit;
        const info = this.formatProbeComponentReadout(compHit);
        this.ui.onTooltipChange({
          visible: true,
          text: info.title,
          subtext: info.subtext,
          occupied: info.alert,
          isProbe: true,
          screenX: clientX,
          screenY: clientY,
        });
        return;
      }
      this.lastHoveredCompId = null;

      const wireHit = this.wireManager.raycastWire(this.raycaster);
      if (wireHit) {
        const rec = this.wireManager.getWireRecord(wireHit);
        const fromPin = rec ? this.pinRegistry.getById(rec.fromPinId) : undefined;
        const toPin = rec ? this.pinRegistry.getById(rec.toPinId) : undefined;
        const title = `⚡ Провод ${fromPin?.displayName ?? ''} ↔ ${toPin?.displayName ?? ''}`.trim();
        let sub = '0.00 В · остановлено';
        if (st?.shortCircuit) {
          sub = 'КЗ — защита питания (0.00 В)';
        } else if (st?.running && rec) {
          const v = lookupPinVoltage(st.pinVoltages, rec.fromPinId);
          const iMa = st.wireCurrentsMa[wireHit] ?? 0;
          const pMw = Math.abs(v * iMa);
          sub = `${v.toFixed(2)} В · ${iMa.toFixed(2)} мА · ${pMw.toFixed(1)} мВт`;
        }
        this.ui.onTooltipChange({
          visible: true,
          text: title,
          subtext: sub,
          occupied: Boolean(st?.shortCircuit),
          isProbe: true,
          screenX: clientX,
          screenY: clientY,
        });
        return;
      }

      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
      return;
    }

    // 1. Placement / move mode
    if (this.componentPlacer.isMoving() || this.componentPlacer.getActiveKind()) {
      const moving = this.componentPlacer.isMoving();
      const res = this.componentPlacer.updateHover(this.raycaster);
      this.simScene.domElement.style.cursor = res.valid
        ? moving
          ? 'move'
          : 'copy'
        : 'not-allowed';
      this.ui.onTooltipChange({
        visible: res.snapped,
        text: res.pinNames ?? '',
        subtext: res.valid
          ? moving
            ? 'Клик — переместить · R — поворот · Esc — отмена'
            : 'Клик — установить · R — поворот'
          : 'Занято',
        occupied: !res.valid,
        screenX: clientX,
        screenY: clientY,
      });
      this.simScene.requestRender();
      return;
    }

    // 2. Wire drawing mode
    if (this.wireManager.isDrawing()) {
      const startPin = this.wireManager.getStartPin();
      const pin = this.pinLayer.raycastPin(this.raycaster);
      this.pinLayer.setHoverPin(pin, startPin);
      this.lastHoveredPinId = pin?.id ?? null;

      if (pin) {
        const valid = !pin.occupied && pin.id !== startPin?.id;
        this.wireManager.updatePreview(pin.worldPos, valid);
        this.simScene.domElement.style.cursor = valid ? 'crosshair' : 'not-allowed';
        this.ui.onTooltipChange({
          visible: true,
          text: pin.displayName,
          subtext:
            pin.id === startPin?.id
              ? 'Начало провода'
              : pin.occupied
                ? 'Занят'
                : 'Клик — соединить',
          occupied: !valid,
          screenX: clientX,
          screenY: clientY,
        });
      } else {
        const planeHit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.wirePlane, planeHit)) {
          planeHit.set(
            snapToGridCm(planeHit.x, PITCH),
            WIRE_ROUTE_Y,
            snapToGridCm(planeHit.z, PITCH),
          );
          this.wireManager.updatePreview(planeHit, true);
        }
        this.simScene.domElement.style.cursor = 'crosshair';
        const wpCount = this.wireManager.getWaypointCount();
        this.ui.onTooltipChange({
          visible: true,
          text: wpCount > 0 ? `Точек изгиба: ${wpCount}` : 'Провод',
          subtext: wpCount > 0 ? 'Клик — изгиб · Backspace — отменить' : 'Клик — поставить изгиб · Esc — отмена',
          screenX: clientX,
          screenY: clientY,
        });
      }
      this.simScene.requestRender();
      return;
    }

    // 3. Idle hover
    const pin = this.pinLayer.raycastPin(this.raycaster);
    const nextHoverId = pin?.id ?? null;
    if (nextHoverId !== this.lastHoveredPinId) {
      this.lastHoveredPinId = nextHoverId;
      this.pinLayer.setHoverPin(pin);
      this.simScene.requestRender();
    }
    if (pin) {
      this.simScene.domElement.style.cursor = pin.occupied ? 'default' : 'pointer';
      this.ui.onTooltipChange({
        visible: true,
        text: pin.displayName,
        subtext: pin.occupied ? 'Занят' : 'Клик — провод',
        occupied: pin.occupied,
        screenX: clientX,
        screenY: clientY,
      });
      return;
    }

    const compHit = this.componentPlacer.raycastComponent(this.raycaster);
    if (compHit) {
      this.lastHoveredCompId = compHit;
      this.simScene.domElement.style.cursor = 'pointer';
      const diag = this.getComponentStatusText(compHit);
      if (diag) {
        const compRec = this.componentPlacer.getComponentRecord(compHit);
        let title = 'Светодиод (LED)';
        if (compRec?.kind === 'resistor') {
          title = `Резистор ${formatResistance(compRec.resistanceOhms ?? 220)}`;
        } else if (compRec?.kind === 'led') {
          title = `${LED_COLOR_SPECS[compRec.ledColor ?? 'red'].label} LED`;
        } else if (compRec?.kind === 'button') {
          title = 'Кнопка (4 pin)';
        } else if (compRec?.kind === 'buzzer') {
          title = 'Пищалка (Buzzer)';
        } else if (compRec?.kind === 'potentiometer') {
          title = 'Потенциометр 10 кОм';
        } else if (compRec?.kind === 'ldr') {
          title = 'Фоторезистор (LDR)';
        } else if (compRec?.kind === 'rgb_led') {
          title = 'RGB LED';
        } else if (compRec?.kind === 'servo') {
          title = 'Сервопривод SG90';
        } else if (compRec?.kind === 'hcsr04') {
          title = 'HC-SR04';
        } else if (compRec?.kind === 'ir_receiver') {
          title = 'ИК-приёмник VS1838B';
        } else if (compRec?.kind === 'ir_obstacle') {
          title = 'ИК-датчик препятствий';
        } else if (compRec?.kind === 'lcd1602') {
          title = 'LCD 1602 (I2C)';
        } else if (compRec?.kind === 'battery_9v') {
          title = 'Батарейка 9V';
        } else if (compRec?.kind === 'slide_switch') {
          title = 'Переключатель';
        } else if (compRec?.kind === 'dc_motor') {
          title = 'DC-моторчик';
        } else if (compRec?.kind === 'transistor_npn') {
          title = 'NPN-транзистор';
        } else if (compRec?.kind === 'neopixel_8') {
          title = 'NeoPixel 8';
        }
        this.ui.onTooltipChange({
          visible: true,
          text: title,
          subtext: diag.subtext,
          occupied: diag.alert,
          screenX: clientX,
          screenY: clientY,
        });
        return;
      }
    } else {
      this.lastHoveredCompId = null;
    }
    const wireHit = compHit ? null : this.wireManager.raycastWire(this.raycaster);
    this.simScene.domElement.style.cursor = compHit || wireHit ? 'pointer' : 'grab';
    if (!this.lastHoveredCompId) {
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    }
  }

  private handlePointerUp(ev: PointerEvent): void {
    if (!this.ready || ev.button !== 0 || !this.pointerDownPos) return;
    const dx = ev.clientX - this.pointerDownPos.x;
    const dy = ev.clientY - this.pointerDownPos.y;
    this.pointerDownPos = null;

    // Ignore drags (OrbitControls pan/orbit)
    if (dx * dx + dy * dy > 25) return;

    this.updateRaycaster(ev.clientX, ev.clientY);

    // 1. Commit component move
    if (this.componentPlacer.isMoving()) {
      if (this.componentPlacer.commitMove()) {
        this.ui.onMovingChange(false);
        this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
        this.pushHistory();
        this.syncSelectionUi();
        this.simScene.invalidateShadows();
      }
      return;
    }

    // 2. Click-to-place component
    if (this.componentPlacer.getActiveKind()) {
      if (this.componentPlacer.tryPlace()) {
        this.pushHistory();
        this.simScene.invalidateShadows();
      }
      return;
    }

    // 2. Click-to-connect wire completion or intermediate waypoint
    if (this.wireManager.isDrawing()) {
      const targetPin = this.pinLayer.raycastPin(this.raycaster);
      if (targetPin) {
        if (this.wireManager.finishWire(targetPin)) {
          this.pinLayer.setHoverPin(null);
          this.lastHoveredPinId = null;
          this.ui.onDrawingWireChange(false);
          this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
          this.pushHistory();
          this.simScene.invalidateShadows();
        }
        return;
      }
      const planeHit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.wirePlane, planeHit)) {
        if (this.wireManager.addWaypoint(planeHit)) {
          this.simScene.requestRender();
        }
      }
      return;
    }

    // 3. Idle click priority: free pin (if editable & probe OFF) -> placed component -> wire -> clear selection
    const pin = this.pinLayer.raycastPin(this.raycaster);
    if (!this.readonlyMode && !this.probeMode && pin && !pin.occupied) {
      this.componentPlacer.select(null);
      this.wireManager.select(null);
      this.syncSelectionUi();
      if (this.wireManager.startWire(pin)) {
        this.pinLayer.setHoverPin(pin, pin);
        this.lastHoveredPinId = pin.id;
        this.ui.onDrawingWireChange(true);
        this.simScene.requestRender();
      }
      return;
    }

    const compId = this.componentPlacer.raycastComponent(this.raycaster);
    if (compId) {
      this.wireManager.select(null);
      this.componentPlacer.select(compId);
      if (this.componentPlacer.isSlideSwitch(compId)) {
        this.componentPlacer.toggleSlideSwitch(compId);
        if (!this.readonlyMode) this.pushHistory();
      }
      this.syncSelectionUi();
      this.simScene.requestRender();
      return;
    }

    const wireId = this.wireManager.raycastWire(this.raycaster);
    if (wireId) {
      this.componentPlacer.select(null);
      this.wireManager.select(wireId);
      this.syncSelectionUi();
      this.simScene.requestRender();
      return;
    }

    this.componentPlacer.select(null);
    this.wireManager.select(null);
    this.syncSelectionUi();
    this.simScene.requestRender();
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    if (!this.ready) return;
    const target = ev.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (target?.closest?.('.code-drawer, .blocklyWidgetDiv, .blocklyDropDownDiv')) return;

    if (ev.code === 'Escape') {
      this.cancelActiveToolOrSelection();
      return;
    }
    if (ev.code === 'KeyV' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      this.toggleProbeMode();
      return;
    }
    if (this.readonlyMode) return;

    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      if (ev.code === 'KeyZ') {
        ev.preventDefault();
        if (ev.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if (ev.code === 'KeyY') {
        ev.preventDefault();
        this.redo();
        return;
      }
    }

    if (ev.code === 'KeyR') {
      if (this.componentPlacer.isMoving() || this.componentPlacer.getActiveKind()) {
        this.componentPlacer.rotate90();
        this.simScene.requestRender();
      } else if (this.componentPlacer.getSelectedId() && !this.wireManager.isDrawing()) {
        if (this.componentPlacer.rotateSelectedInPlace()) {
          this.pushHistory();
          this.syncSelectionUi();
          this.simScene.invalidateShadows();
        }
      }
    } else if (ev.code === 'KeyM') {
      if (
        !this.componentPlacer.isMoving() &&
        !this.componentPlacer.getActiveKind() &&
        !this.wireManager.isDrawing() &&
        this.componentPlacer.getSelectedId()
      ) {
        this.startMoveSelected();
      }
    } else if (ev.code === 'Backspace' && this.wireManager.isDrawing()) {
      ev.preventDefault();
      if (this.wireManager.removeLastWaypoint()) {
        this.simScene.requestRender();
      }
    } else if (ev.code === 'Delete' || ev.code === 'Backspace') {
      this.deleteSelection();
    }
  }

  dispose(): void {
    this.clearPointerThrottle();
    this.simUnsub?.();
    this.simScene.setAnimationCallback(null);
    this.simScene.setSlowFrameCallback(null);
    this.smokeEffect?.dispose();
    this.pinLayer?.dispose();
    this.componentPlacer?.dispose();
    this.wireManager?.dispose();
    this.ledOnGlowMat?.dispose();
    this.ledLGlowMat?.dispose();
    disposeSharedGlowTexture();
    this.simScene.dispose();
  }
}
