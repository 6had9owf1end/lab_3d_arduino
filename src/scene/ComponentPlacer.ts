import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { PinRegistry } from '../core/PinRegistry';
import type { ComponentKind, PinRecord, PlacedComponentRecord } from '../core/types';
import type { LedSimState, SimulationState } from '../physics/types';
import type { ComponentLegSpec, LoadedModels } from './ModelLoader';
import type { PinInteractionLayer } from './PinInteractionLayer';

interface BulbMatState {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseOpacity: number;
}

interface PlacedEntry {
  record: PlacedComponentRecord;
  object3D: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  bulbMaterials: BulbMatState[];
  bodyMaterials: THREE.MeshStandardMaterial[];
  origEmissive: Map<THREE.MeshStandardMaterial, { color: THREE.Color; intensity: number }>;
  ledState?: LedSimState;
}

const VALID_TINT = new THREE.Color('#22c55e');
const INVALID_TINT = new THREE.Color('#ef4444');
const SELECT_EMISSIVE = new THREE.Color('#0284c7');
const LED_GLOW_COLOR = new THREE.Color('#ff2614');
const LED_OVERHEAT_COLOR = new THREE.Color('#ff6a00');
const LED_BURNED_COLOR = new THREE.Color('#1b1b1f');
const COMPONENT_LABELS: Record<ComponentKind, string> = {
  led: 'Светодиод (LED)',
  resistor: 'Резистор (220 Ω)',
};

export class ComponentPlacer {
  readonly placedGroup = new THREE.Group();

  private activeKind: ComponentKind | null = null;
  private rotationSteps = 0; // 0..3 (× 90°)
  private previewRoot: THREE.Group | null = null;
  private previewMaterials: THREE.MeshStandardMaterial[] = [];
  private previewValid = false;
  private snappedPair: { pinA: PinRecord; pinB: PinRecord } | null = null;
  private lastHoverHit = new THREE.Vector3();
  private hasHoverPoint = false;

  private selectedId: string | null = null;
  private nextId = 1;
  private readonly entries = new Map<string, PlacedEntry>();
  private readonly snapPlane: THREE.Plane;
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    private readonly models: LoadedModels,
    private readonly pinRegistry: PinRegistry,
    private readonly pinLayer: PinInteractionLayer,
    private readonly eventBus: EventBus,
  ) {
    this.placedGroup.name = 'placed_components';
    scene.add(this.placedGroup);

    const topY = this.pinRegistry.getBreadboardTopY();
    this.snapPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -topY);
  }

  getActiveKind(): ComponentKind | null {
    return this.activeKind;
  }

  getSelectedId(): string | null {
    return this.selectedId;
  }

  getComponentWorldPosition(id: string): THREE.Vector3 | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const pos = new THREE.Vector3();
    entry.object3D.getWorldPosition(pos);
    return pos;
  }

  getSelectedInfo(): { id: string; kind: ComponentKind; label: string } | null {
    if (!this.selectedId) return null;
    const entry = this.entries.get(this.selectedId);
    if (!entry) return null;
    return {
      id: entry.record.id,
      kind: entry.record.kind,
      label: COMPONENT_LABELS[entry.record.kind],
    };
  }

  private getSpec(kind: ComponentKind): {
    template: THREE.Group;
    legs: ComponentLegSpec;
  } {
    if (kind === 'led') {
      return { template: this.models.ledTemplate, legs: this.models.ledLegs };
    }
    return { template: this.models.resistorTemplate, legs: this.models.resistorLegs };
  }

  setMode(kind: ComponentKind | null): void {
    if (this.activeKind === kind) {
      kind = null;
    }
    this.clearPreview();
    this.activeKind = kind;
    this.rotationSteps = 0;
    this.snappedPair = null;
    this.previewValid = false;

    if (kind === null) {
      this.pinLayer.clearSnapHighlight();
      return;
    }

    // Clear selection when entering placement mode
    this.select(null);

    const { template } = this.getSpec(kind);
    const clone = template.clone(true);
    const mats: THREE.MeshStandardMaterial[] = [];

    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 8;

      const cloneMat = (m: THREE.Material): THREE.MeshStandardMaterial => {
        const cloned = m.clone() as THREE.MeshStandardMaterial;
        cloned.transparent = true;
        cloned.opacity = 0.58;
        cloned.depthWrite = false;
        mats.push(cloned);
        return cloned;
      };

      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(cloneMat)
        : cloneMat(mesh.material);
    });

    this.previewRoot = clone;
    this.previewMaterials = mats;
    this.previewRoot.visible = false;
    this.placedGroup.add(this.previewRoot);

    if (this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }
  }

  rotate90(): void {
    if (!this.activeKind) return;
    this.rotationSteps = (this.rotationSteps + 1) % 4;
    if (this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }
  }

  updateHover(raycaster: THREE.Raycaster): { snapped: boolean; valid: boolean; pinNames?: string } {
    if (!this.activeKind || !this.previewRoot) {
      return { snapped: false, valid: false };
    }
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(this.snapPlane, hit)) {
      this.previewRoot.visible = false;
      this.snappedPair = null;
      this.previewValid = false;
      this.pinLayer.clearSnapHighlight();
      return { snapped: false, valid: false };
    }

    this.lastHoverHit.copy(hit);
    this.hasHoverPoint = true;
    return this.applySnapAtPoint(hit);
  }

  private applySnapAtPoint(cursorWorld: THREE.Vector3): {
    snapped: boolean;
    valid: boolean;
    pinNames?: string;
  } {
    if (!this.activeKind || !this.previewRoot) {
      return { snapped: false, valid: false };
    }

    const { legs } = this.getSpec(this.activeKind);
    const rotY = this.rotationSteps * (Math.PI / 2);

    const legAWorldOffset = legs.legALocal.clone().applyAxisAngle(this.yAxis, rotY);
    const legBWorldOffset = legs.legBLocal.clone().applyAxisAngle(this.yAxis, rotY);
    const span = legBWorldOffset.clone().sub(legAWorldOffset);

    const breadboardPins = this.pinRegistry.getBreadboardPins();
    const probeB = new THREE.Vector3();
    const mid = new THREE.Vector3();

    let bestPair: { pinA: PinRecord; pinB: PinRecord; mid: THREE.Vector3 } | null = null;
    let bestDistSq = 1.4 * 1.4; // generous snap radius around breadboard

    for (const pinA of breadboardPins) {
      probeB.set(
        pinA.worldPos.x + span.x,
        pinA.worldPos.y,
        pinA.worldPos.z + span.z,
      );
      const pinB = this.pinRegistry.findBreadboardPinNear(probeB, 0.045);
      if (!pinB || pinB.id === pinA.id) continue;

      mid.set(
        (pinA.worldPos.x + pinB.worldPos.x) * 0.5,
        (pinA.worldPos.y + pinB.worldPos.y) * 0.5,
        (pinA.worldPos.z + pinB.worldPos.z) * 0.5,
      );
      const dx = mid.x - cursorWorld.x;
      const dz = mid.z - cursorWorld.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPair = { pinA, pinB, mid: mid.clone() };
      }
    }

    this.previewRoot.visible = true;
    this.previewRoot.rotation.set(0, rotY, 0);

    if (bestPair) {
      this.snappedPair = { pinA: bestPair.pinA, pinB: bestPair.pinB };
      this.previewValid = !bestPair.pinA.occupied && !bestPair.pinB.occupied;
      this.previewRoot.position.copy(bestPair.mid);
      this.pinLayer.setSnapHighlight([bestPair.pinA, bestPair.pinB], this.previewValid);
      this.tintPreview(this.previewValid);

      const labelA =
        this.activeKind === 'led'
          ? `+${bestPair.pinA.displayName}`
          : bestPair.pinA.displayName;
      const labelB =
        this.activeKind === 'led'
          ? `−${bestPair.pinB.displayName}`
          : bestPair.pinB.displayName;

      return {
        snapped: true,
        valid: this.previewValid,
        pinNames: `${labelA} ↔ ${labelB}`,
      };
    }

    this.snappedPair = null;
    this.previewValid = false;
    this.previewRoot.position.set(cursorWorld.x, this.pinRegistry.getBreadboardTopY(), cursorWorld.z);
    this.pinLayer.clearSnapHighlight();
    this.tintPreview(false);
    return { snapped: false, valid: false };
  }

  private tintPreview(valid: boolean): void {
    const tint = valid ? VALID_TINT : INVALID_TINT;
    for (const mat of this.previewMaterials) {
      if (mat.emissive) {
        mat.emissive.copy(tint);
        mat.emissiveIntensity = valid ? 0.45 : 0.7;
      }
      mat.opacity = valid ? 0.65 : 0.45;
    }
  }

  tryPlace(): boolean {
    if (!this.activeKind || !this.previewValid || !this.snappedPair) {
      return false;
    }

    const kind = this.activeKind;
    const { template, legs } = this.getSpec(kind);
    const { pinA, pinB } = this.snappedPair;
    const rotDeg = this.rotationSteps * 90;
    const rotY = this.rotationSteps * (Math.PI / 2);

    const id = `${kind}_${this.nextId++}`;
    const obj = template.clone(true);
    obj.name = id;

    const mid = new THREE.Vector3(
      (pinA.worldPos.x + pinB.worldPos.x) * 0.5,
      (pinA.worldPos.y + pinB.worldPos.y) * 0.5,
      (pinA.worldPos.z + pinB.worldPos.z) * 0.5,
    );
    obj.position.copy(mid);
    obj.rotation.set(0, rotY, 0);

    const materials: THREE.MeshStandardMaterial[] = [];
    const bulbMaterials: BulbMatState[] = [];
    const bodyMaterials: THREE.MeshStandardMaterial[] = [];
    const origEmissive = new Map<
      THREE.MeshStandardMaterial,
      { color: THREE.Color; intensity: number }
    >();

    obj.traverse((child) => {
      child.userData.componentId = id;
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;

      const isBulb =
        kind === 'led' && (mesh.name === 'led_bulb' || mesh.parent?.name === 'led_bulb');

      const cloneMat = (m: THREE.Material): THREE.MeshStandardMaterial => {
        const cloned = m.clone() as THREE.MeshStandardMaterial;
        materials.push(cloned);
        if (isBulb) {
          cloned.emissive.set('#000000');
          cloned.emissiveIntensity = 0;
          bulbMaterials.push({
            mat: cloned,
            baseColor: cloned.color.clone(),
            baseOpacity: cloned.opacity,
          });
        } else {
          bodyMaterials.push(cloned);
        }
        if (cloned.emissive) {
          origEmissive.set(cloned, {
            color: cloned.emissive.clone(),
            intensity: cloned.emissiveIntensity ?? 0,
          });
        }
        return cloned;
      };

      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(cloneMat)
        : cloneMat(mesh.material);
    });

    this.placedGroup.add(obj);

    const pinsMap: Record<string, string> = {
      [legs.legAName]: pinA.id,
      [legs.legBName]: pinB.id,
    };
    const record: PlacedComponentRecord = {
      id,
      kind,
      pins: pinsMap,
      rotationDeg: rotDeg,
      position: mid.clone(),
    };

    this.entries.set(id, {
      record,
      object3D: obj,
      materials,
      bulbMaterials,
      bodyMaterials,
      origEmissive,
    });
    this.pinRegistry.occupy(pinA.id, id);
    this.pinRegistry.occupy(pinB.id, id);

    this.eventBus.emitComponentPlaced({
      id,
      kind,
      pins: { ...pinsMap },
      rotationDeg: rotDeg,
    });

    // Refresh preview validity so just-occupied holes turn red immediately
    if (this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }

    return true;
  }

  raycastComponent(raycaster: THREE.Raycaster): string | null {
    const targets: THREE.Object3D[] = [];
    for (const entry of this.entries.values()) {
      targets.push(entry.object3D);
    }
    if (targets.length === 0) return null;

    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;
    const compId = hits[0].object.userData?.componentId;
    return typeof compId === 'string' ? compId : null;
  }

  applySimulationState(state: SimulationState): boolean {
    let anyOverheat = false;
    for (const [id, entry] of this.entries.entries()) {
      if (entry.record.kind !== 'led') continue;
      const ledState = state.leds[id];
      entry.ledState = ledState;
      this.applyLedVisual(entry, performance.now() * 0.001);
      if (ledState?.status === 'OVERHEAT') {
        anyOverheat = true;
      }
    }
    return anyOverheat;
  }

  tickLedAnimations(nowSec: number): boolean {
    let anyOverheat = false;
    for (const entry of this.entries.values()) {
      if (entry.record.kind !== 'led') continue;
      if (entry.ledState?.status === 'OVERHEAT') {
        anyOverheat = true;
        this.applyLedVisual(entry, nowSec);
      }
    }
    return anyOverheat;
  }

  private applyLedVisual(entry: PlacedEntry, nowSec: number): void {
    const st = entry.ledState;
    for (const bulb of entry.bulbMaterials) {
      const m = bulb.mat;
      if (!st || st.status === 'OFF') {
        m.color.copy(bulb.baseColor);
        m.opacity = bulb.baseOpacity;
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      } else if (st.status === 'NORMAL') {
        const norm = Math.min(Math.max((st.currentMa - 1) / 24, 0), 1);
        m.color.copy(bulb.baseColor);
        m.opacity = 0.84 + norm * 0.12;
        m.emissive.copy(LED_GLOW_COLOR);
        m.emissiveIntensity = 0.28 + norm * 2.25;
      } else if (st.status === 'OVERHEAT') {
        const pulse = 0.5 + 0.5 * Math.sin(nowSec * Math.PI * 16);
        m.color.copy(bulb.baseColor);
        m.opacity = 0.96;
        m.emissive.copy(LED_OVERHEAT_COLOR);
        m.emissiveIntensity = 1.3 + pulse * 2.2;
      } else if (st.status === 'BURNED') {
        m.color.copy(LED_BURNED_COLOR);
        m.opacity = 0.95;
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      }
    }
  }

  select(id: string | null): void {
    if (this.selectedId && this.selectedId !== id) {
      const prev = this.entries.get(this.selectedId);
      if (prev) {
        for (const mat of prev.bodyMaterials) {
          const orig = prev.origEmissive.get(mat);
          if (orig && mat.emissive) {
            mat.emissive.copy(orig.color);
            mat.emissiveIntensity = orig.intensity;
          }
        }
      }
    }

    this.selectedId = id;
    if (!id) return;

    const curr = this.entries.get(id);
    if (!curr) {
      this.selectedId = null;
      return;
    }

    // Highlight metal legs / resistor body without overriding LED bulb physics glow
    for (const mat of curr.bodyMaterials) {
      if (mat.emissive) {
        mat.emissive.copy(SELECT_EMISSIVE);
        mat.emissiveIntensity = 0.5;
      }
    }
  }

  deleteSelected(): boolean {
    if (!this.selectedId) return false;
    return this.deleteComponent(this.selectedId);
  }

  deleteComponent(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;

    this.placedGroup.remove(entry.object3D);
    for (const mat of entry.materials) {
      mat.dispose();
    }
    for (const pinId of Object.values(entry.record.pins)) {
      this.pinRegistry.release(pinId);
    }

    this.entries.delete(id);
    if (this.selectedId === id) {
      this.selectedId = null;
    }

    this.eventBus.emitComponentRemoved({
      id: entry.record.id,
      kind: entry.record.kind,
      pins: { ...entry.record.pins },
    });

    if (this.activeKind && this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }
    return true;
  }

  private clearPreview(): void {
    if (this.previewRoot) {
      this.placedGroup.remove(this.previewRoot);
      this.previewRoot = null;
    }
    for (const mat of this.previewMaterials) {
      mat.dispose();
    }
    this.previewMaterials = [];
  }

  dispose(): void {
    this.clearPreview();
    for (const entry of this.entries.values()) {
      for (const mat of entry.materials) mat.dispose();
    }
    this.entries.clear();
  }
}
