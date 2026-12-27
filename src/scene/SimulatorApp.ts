import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import { PinRegistry } from '../core/PinRegistry';
import type {
  CameraPresetId,
  ComponentKind,
  SelectionState,
  TooltipState,
  WireColorId,
} from '../core/types';
import type { SimulationState } from '../physics/types';
import { ComponentPlacer } from './ComponentPlacer';
import { loadAllModels } from './ModelLoader';
import { PinInteractionLayer } from './PinInteractionLayer';
import { SimulatorScene } from './SimulatorScene';
import { SmokeEffect } from './SmokeEffect';
import { WireManager } from './WireManager';

export interface AppUiCallbacks {
  onTooltipChange: (state: TooltipState) => void;
  onSelectionChange: (state: SelectionState) => void;
  onPlacementModeChange: (kind: ComponentKind | null) => void;
  onDrawingWireChange: (active: boolean) => void;
  onSimulationStateChange?: (state: SimulationState) => void;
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
  private lastSimState: SimulationState | null = null;
  private lastBurnEventSeq = 0;
  private simUnsub: (() => void) | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly wirePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.05);

  private pointerDownPos: { x: number; y: number } | null = null;
  private lastHoveredPinId: string | null = null;
  private lastHoveredCompId: string | null = null;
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
      } else if (name === 'LED_L' || parentName === 'LED_L' || mat.name === 'mat_LED_L') {
        this.ledLMat = std;
        std.emissive.set('#f59e0b');
        std.emissiveIntensity = 0;
      }
    });

    this.simScene.setAnimationCallback((dt, nowSec) => {
      const ledsAnimating = this.componentPlacer.tickLedAnimations(nowSec);
      const smokeAnimating = this.smokeEffect.update(dt);
      return ledsAnimating || smokeAnimating;
    });

    this.simUnsub = this.eventBus.onSimulationStateChanged((state) => {
      this.applySimulationState(state);
    });

    this.bindEvents();
    this.ready = true;
    this.simScene.invalidateShadows();
  }

  private applySimulationState(state: SimulationState): void {
    this.lastSimState = state;
    if (this.ledOnMat) {
      this.ledOnMat.emissiveIntensity = state.arduinoLedOn ? 2.2 : 0;
    }
    if (this.ledLMat) {
      this.ledLMat.emissiveIntensity = state.arduinoLedL ? 2.4 : 0;
    }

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
      if (res.selfShorted) {
        return { subtext: 'Закорочен сам на себя (0 мА)', alert: true };
      }
      if (!st.running) {
        return { subtext: `${res.resistanceOhms} Ω · остановлено`, alert: false };
      }
      return {
        subtext: `${res.resistanceOhms} Ω · ${res.currentMa.toFixed(1)} мА`,
        alert: false,
      };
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
    if (!this.ready) return;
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

  setSelectedWireColor(color: WireColorId): void {
    if (!this.ready) return;
    const info = this.wireManager.getSelectedInfo();
    if (!info) return;
    this.wireManager.setWireColor(info.id, color);
    this.syncSelectionUi();
    this.simScene.requestRender();
  }

  deleteSelection(): void {
    if (!this.ready) return;
    if (this.componentPlacer.deleteSelected() || this.wireManager.deleteSelected()) {
      this.syncSelectionUi();
      this.simScene.invalidateShadows();
    }
  }

  private cancelActiveToolOrSelection(): void {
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
      const label = diag ? `${comp.label} — ${diag.subtext}` : comp.label;
      this.ui.onSelectionChange({
        type: 'component',
        id: comp.id,
        kind: comp.kind,
        label,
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
      if (ev.button === 0) {
        this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
      }
    });
    dom.addEventListener('pointerup', (ev) => this.handlePointerUp(ev));
    dom.addEventListener('pointerleave', () => {
      if (this.lastHoveredPinId !== null || this.wireManager.isDrawing()) {
        this.lastHoveredPinId = null;
        this.pinLayer.setHoverPin(null, this.wireManager.getStartPin());
        this.simScene.requestRender();
      }
      this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
    });
    dom.addEventListener('contextmenu', (ev) => {
      if (this.componentPlacer.getActiveKind() || this.wireManager.isDrawing()) {
        ev.preventDefault();
        this.cancelActiveToolOrSelection();
      }
    });

    window.addEventListener('keydown', (ev) => this.handleKeyDown(ev));
  }

  private handlePointerMove(ev: PointerEvent): void {
    if (!this.ready) return;
    this.updateRaycaster(ev.clientX, ev.clientY);

    // 1. Placement mode
    if (this.componentPlacer.getActiveKind()) {
      const res = this.componentPlacer.updateHover(this.raycaster);
      this.simScene.domElement.style.cursor = res.valid ? 'copy' : 'not-allowed';
      this.ui.onTooltipChange({
        visible: res.snapped,
        text: res.pinNames ?? '',
        subtext: res.valid ? 'Клик — установить · R — поворот' : 'Занято',
        occupied: !res.valid,
        screenX: ev.clientX,
        screenY: ev.clientY,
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
          screenX: ev.clientX,
          screenY: ev.clientY,
        });
      } else {
        const planeHit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.wirePlane, planeHit)) {
          this.wireManager.updatePreview(planeHit, true);
        }
        this.simScene.domElement.style.cursor = 'crosshair';
        this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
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
        screenX: ev.clientX,
        screenY: ev.clientY,
      });
      return;
    }

    const compHit = this.componentPlacer.raycastComponent(this.raycaster);
    if (compHit) {
      this.lastHoveredCompId = compHit;
      this.simScene.domElement.style.cursor = 'pointer';
      const diag = this.getComponentStatusText(compHit);
      if (diag) {
        this.ui.onTooltipChange({
          visible: true,
          text: compHit.startsWith('led_') ? 'Светодиод (LED)' : 'Резистор (220 Ω)',
          subtext: diag.subtext,
          occupied: diag.alert,
          screenX: ev.clientX,
          screenY: ev.clientY,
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

    // 1. Click-to-place component
    if (this.componentPlacer.getActiveKind()) {
      if (this.componentPlacer.tryPlace()) {
        this.simScene.invalidateShadows();
      }
      return;
    }

    // 2. Click-to-connect wire completion
    if (this.wireManager.isDrawing()) {
      const targetPin = this.pinLayer.raycastPin(this.raycaster);
      if (targetPin && this.wireManager.finishWire(targetPin)) {
        this.pinLayer.setHoverPin(null);
        this.lastHoveredPinId = null;
        this.ui.onDrawingWireChange(false);
        this.ui.onTooltipChange({ visible: false, text: '', screenX: 0, screenY: 0 });
        this.simScene.invalidateShadows();
      }
      return;
    }

    // 3. Idle click priority: free pin -> placed component -> wire -> clear selection
    const pin = this.pinLayer.raycastPin(this.raycaster);
    if (pin && !pin.occupied) {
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
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (ev.code === 'KeyR') {
      if (this.componentPlacer.getActiveKind()) {
        this.componentPlacer.rotate90();
        this.simScene.requestRender();
      }
    } else if (ev.code === 'Escape') {
      this.cancelActiveToolOrSelection();
    } else if (ev.code === 'Delete' || ev.code === 'Backspace') {
      this.deleteSelection();
    }
  }

  dispose(): void {
    this.simUnsub?.();
    this.simScene.setAnimationCallback(null);
    this.smokeEffect?.dispose();
    this.pinLayer?.dispose();
    this.componentPlacer?.dispose();
    this.wireManager?.dispose();
    this.simScene.dispose();
  }
}
