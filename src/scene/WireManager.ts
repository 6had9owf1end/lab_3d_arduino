import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { PinRegistry } from '../core/PinRegistry';
import {
  WIRE_COLOR_HEX,
  type PinRecord,
  type SavedWire,
  type WireColorId,
  type WireRecord,
} from '../core/types';

interface WireEntry {
  record: WireRecord;
  group: THREE.Group;
  tubeMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

const DEFAULT_COLOR_CYCLE: WireColorId[] = ['red', 'black', 'blue', 'green', 'yellow'];
const SELECT_EMISSIVE = new THREE.Color('#38bdf8');
const INVALID_PREVIEW_COLOR = new THREE.Color('#ef4444');

function createWireCurve(p0: THREE.Vector3, p3: THREE.Vector3): THREE.CubicBezierCurve3 {
  const dist = p0.distanceTo(p3);
  const archHeight = THREE.MathUtils.clamp(0.9 + dist * 0.28, 1.0, 5.4);
  const topY = Math.max(p0.y, p3.y) + archHeight;
  const p1 = new THREE.Vector3(p0.x, topY, p0.z);
  const p2 = new THREE.Vector3(p3.x, topY, p3.z);
  return new THREE.CubicBezierCurve3(p0.clone(), p1, p2, p3.clone());
}

export class WireManager {
  readonly wiresGroup = new THREE.Group();

  private startPin: PinRecord | null = null;
  private previewMesh: THREE.Mesh | null = null;
  private previewMat: THREE.MeshStandardMaterial | null = null;
  private lastPreviewEnd = new THREE.Vector3(Infinity, Infinity, Infinity);

  private selectedId: string | null = null;
  private nextId = 1;
  private colorCursor = 0;
  private readonly entries = new Map<string, WireEntry>();
  private readonly bootGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.24, 8);
  private readonly bootMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.65,
    metalness: 0.1,
  });

  constructor(
    scene: THREE.Scene,
    private readonly pinRegistry: PinRegistry,
    private readonly eventBus: EventBus,
  ) {
    this.wiresGroup.name = 'wires_group';
    scene.add(this.wiresGroup);
  }

  isDrawing(): boolean {
    return this.startPin !== null;
  }

  getStartPin(): PinRecord | null {
    return this.startPin;
  }

  getSelectedInfo(): {
    id: string;
    color: WireColorId;
    fromName: string;
    toName: string;
  } | null {
    if (!this.selectedId) return null;
    const entry = this.entries.get(this.selectedId);
    if (!entry) return null;
    const fromPin = this.pinRegistry.getById(entry.record.fromPinId);
    const toPin = this.pinRegistry.getById(entry.record.toPinId);
    return {
      id: entry.record.id,
      color: entry.record.color,
      fromName: fromPin?.displayName ?? entry.record.fromPinId,
      toName: toPin?.displayName ?? entry.record.toPinId,
    };
  }

  private peekNextColor(): WireColorId {
    return DEFAULT_COLOR_CYCLE[this.colorCursor % DEFAULT_COLOR_CYCLE.length];
  }

  startWire(pin: PinRecord): boolean {
    if (pin.occupied) return false;
    this.select(null);
    this.cancelWire();

    this.startPin = pin;
    const color = this.peekNextColor();
    this.previewMat = new THREE.MeshStandardMaterial({
      color: WIRE_COLOR_HEX[color],
      roughness: 0.35,
      metalness: 0.05,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    const curve = createWireCurve(pin.worldPos, pin.worldPos.clone().add(new THREE.Vector3(0, 0.2, 0)));
    const geo = new THREE.TubeGeometry(curve, 24, 0.044, 8, false);
    this.previewMesh = new THREE.Mesh(geo, this.previewMat);
    this.previewMesh.name = 'wire_preview';
    this.previewMesh.renderOrder = 9;
    this.lastPreviewEnd.copy(pin.worldPos);
    this.wiresGroup.add(this.previewMesh);
    return true;
  }

  updatePreview(targetWorldPos: THREE.Vector3, isValidTarget: boolean): void {
    if (!this.startPin || !this.previewMesh || !this.previewMat) return;

    if (this.lastPreviewEnd.distanceToSquared(targetWorldPos) > 0.00004) {
      const safeEnd = targetWorldPos.clone();
      if (this.startPin.worldPos.distanceTo(safeEnd) < 0.05) {
        safeEnd.y += 0.2;
      }
      const curve = createWireCurve(this.startPin.worldPos, safeEnd);
      const nextGeo = new THREE.TubeGeometry(curve, 28, 0.044, 8, false);
      const prevGeo = this.previewMesh.geometry;
      this.previewMesh.geometry = nextGeo;
      prevGeo.dispose();
      this.lastPreviewEnd.copy(targetWorldPos);
    }

    if (isValidTarget) {
      this.previewMat.color.set(WIRE_COLOR_HEX[this.peekNextColor()]);
      this.previewMat.emissive.set('#000000');
      this.previewMat.emissiveIntensity = 0;
    } else {
      this.previewMat.color.copy(INVALID_PREVIEW_COLOR);
      this.previewMat.emissive.copy(INVALID_PREVIEW_COLOR);
      this.previewMat.emissiveIntensity = 0.35;
    }
  }

  finishWire(targetPin: PinRecord): boolean {
    if (!this.startPin) return false;
    if (targetPin.id === this.startPin.id || targetPin.occupied) {
      return false;
    }

    const fromPin = this.startPin;
    const color = this.peekNextColor();
    this.colorCursor++;
    this.cancelWire();
    return this.createFinalWire(fromPin, targetPin, color);
  }

  exportWires(): SavedWire[] {
    const list: SavedWire[] = [];
    for (const entry of this.entries.values()) {
      list.push({
        fromPinId: entry.record.fromPinId,
        toPinId: entry.record.toPinId,
        color: entry.record.color,
      });
    }
    return list;
  }

  connectPreset(fromPinId: string, toPinId: string, color: WireColorId): boolean {
    const fromPin = this.pinRegistry.getById(fromPinId);
    const toPin = this.pinRegistry.getById(toPinId);
    if (!fromPin || !toPin || fromPin.id === toPin.id || fromPin.occupied || toPin.occupied) {
      return false;
    }
    return this.createFinalWire(fromPin, toPin, color);
  }

  private createFinalWire(
    fromPin: PinRecord,
    toPin: PinRecord,
    color: WireColorId,
  ): boolean {
    const id = `wire_${this.nextId++}`;

    const group = new THREE.Group();
    group.name = id;

    const p0 = fromPin.worldPos.clone();
    const p3 = toPin.worldPos.clone();
    const curve = createWireCurve(
      new THREE.Vector3(p0.x, p0.y + 0.14, p0.z),
      new THREE.Vector3(p3.x, p3.y + 0.14, p3.z),
    );
    const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.048, 8, false);
    const mat = new THREE.MeshStandardMaterial({
      color: WIRE_COLOR_HEX[color],
      roughness: 0.38,
      metalness: 0.05,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, mat);
    tubeMesh.castShadow = true;
    tubeMesh.receiveShadow = true;
    tubeMesh.userData.wireId = id;
    group.add(tubeMesh);

    // Small matte Dupont-style pin boots at both ends
    for (const end of [p0, p3]) {
      const boot = new THREE.Mesh(this.bootGeo, this.bootMat);
      boot.position.set(end.x, end.y + 0.11, end.z);
      boot.castShadow = true;
      boot.receiveShadow = true;
      boot.userData.wireId = id;
      group.add(boot);
    }

    this.wiresGroup.add(group);

    const record: WireRecord = {
      id,
      fromPinId: fromPin.id,
      toPinId: toPin.id,
      color,
    };
    this.entries.set(id, { record, group, tubeMesh, material: mat });

    this.pinRegistry.occupy(fromPin.id, id);
    this.pinRegistry.occupy(toPin.id, id);

    this.eventBus.emitWireConnected({
      id,
      fromPinId: fromPin.id,
      toPinId: toPin.id,
      color,
    });
    return true;
  }

  clearAll(): void {
    this.cancelWire();
    this.selectedId = null;
    this.colorCursor = 0;
    for (const entry of this.entries.values()) {
      this.wiresGroup.remove(entry.group);
      entry.tubeMesh.geometry.dispose();
      entry.material.dispose();
      this.pinRegistry.release(entry.record.fromPinId);
      this.pinRegistry.release(entry.record.toPinId);
      this.eventBus.emitWireRemoved({
        id: entry.record.id,
        fromPinId: entry.record.fromPinId,
        toPinId: entry.record.toPinId,
      });
    }
    this.entries.clear();
  }

  cancelWire(): void {
    this.startPin = null;
    if (this.previewMesh) {
      this.wiresGroup.remove(this.previewMesh);
      this.previewMesh.geometry.dispose();
      this.previewMesh = null;
    }
    if (this.previewMat) {
      this.previewMat.dispose();
      this.previewMat = null;
    }
    this.lastPreviewEnd.set(Infinity, Infinity, Infinity);
  }

  raycastWire(raycaster: THREE.Raycaster): string | null {
    const targets: THREE.Object3D[] = [];
    for (const entry of this.entries.values()) {
      targets.push(entry.group);
    }
    if (targets.length === 0) return null;
    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;
    const wireId = hits[0].object.userData?.wireId;
    return typeof wireId === 'string' ? wireId : null;
  }

  select(id: string | null): void {
    if (this.selectedId && this.selectedId !== id) {
      const prev = this.entries.get(this.selectedId);
      if (prev) {
        prev.material.emissive.set('#000000');
        prev.material.emissiveIntensity = 0;
      }
    }

    this.selectedId = id;
    if (!id) return;

    const curr = this.entries.get(id);
    if (!curr) {
      this.selectedId = null;
      return;
    }
    curr.material.emissive.copy(SELECT_EMISSIVE);
    curr.material.emissiveIntensity = 0.42;
  }

  setWireColor(id: string, color: WireColorId): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    entry.record.color = color;
    entry.material.color.set(WIRE_COLOR_HEX[color]);
    return true;
  }

  deleteSelected(): boolean {
    if (!this.selectedId) return false;
    return this.deleteWire(this.selectedId);
  }

  deleteWire(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;

    this.wiresGroup.remove(entry.group);
    entry.tubeMesh.geometry.dispose();
    entry.material.dispose();

    this.pinRegistry.release(entry.record.fromPinId);
    this.pinRegistry.release(entry.record.toPinId);

    this.entries.delete(id);
    if (this.selectedId === id) {
      this.selectedId = null;
    }

    this.eventBus.emitWireRemoved({
      id: entry.record.id,
      fromPinId: entry.record.fromPinId,
      toPinId: entry.record.toPinId,
    });
    return true;
  }

  dispose(): void {
    this.cancelWire();
    for (const entry of this.entries.values()) {
      this.wiresGroup.remove(entry.group);
      entry.tubeMesh.geometry.dispose();
      entry.material.dispose();
    }
    this.entries.clear();
    this.bootGeo.dispose();
    this.bootMat.dispose();
  }
}
