import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { PinRegistry } from '../core/PinRegistry';
import {
  PITCH,
  WIRE_COLOR_HEX,
  type PinRecord,
  type SavedWire,
  type WireColorId,
  type WireRecord,
  type WireWaypoint,
} from '../core/types';
import { snapToGridCm } from '../utils/serialPlotter';

interface WireEntry {
  record: WireRecord;
  group: THREE.Group;
  tubeMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

const DEFAULT_COLOR_CYCLE: WireColorId[] = ['red', 'black', 'blue', 'green', 'yellow'];
const SELECT_EMISSIVE = new THREE.Color('#38bdf8');
const INVALID_PREVIEW_COLOR = new THREE.Color('#ef4444');
export const WIRE_ROUTE_Y = 1.24;

function createWireCurve(p0: THREE.Vector3, p3: THREE.Vector3): THREE.CubicBezierCurve3 {
  const dist = p0.distanceTo(p3);
  const archHeight = THREE.MathUtils.clamp(0.9 + dist * 0.28, 1.0, 5.4);
  const topY = Math.max(p0.y, p3.y) + archHeight;
  const p1 = new THREE.Vector3(p0.x, topY, p0.z);
  const p2 = new THREE.Vector3(p3.x, topY, p3.z);
  return new THREE.CubicBezierCurve3(p0.clone(), p1, p2, p3.clone());
}

function createRoutedWireCurve(
  p0: THREE.Vector3,
  p3: THREE.Vector3,
  waypoints: readonly WireWaypoint[],
): THREE.Curve<THREE.Vector3> {
  if (waypoints.length === 0) {
    return createWireCurve(p0, p3);
  }

  const routeY = Math.max(WIRE_ROUTE_Y, p0.y + 0.28, p3.y + 0.28);
  const rawPts: THREE.Vector3[] = [
    p0.clone(),
    new THREE.Vector3(p0.x, routeY, p0.z),
    ...waypoints.map((w) => new THREE.Vector3(w.x, w.y, w.z)),
    new THREE.Vector3(p3.x, routeY, p3.z),
    p3.clone(),
  ];

  // Remove near-duplicate consecutive points to avoid degenerate CurvePath segments
  const pts: THREE.Vector3[] = [rawPts[0]];
  for (let i = 1; i < rawPts.length; i++) {
    if (rawPts[i].distanceTo(pts[pts.length - 1]) > 0.04) {
      pts.push(rawPts[i]);
    }
  }
  if (pts.length < 2) {
    return createWireCurve(p0, p3);
  }
  if (pts.length === 2) {
    return new THREE.LineCurve3(pts[0], pts[1]);
  }

  // Build smooth polyline with rounded QuadraticBezierCurve3 corner fillets
  const path = new THREE.CurvePath<THREE.Vector3>();
  let cursor = pts[0].clone();

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const lenA = curr.distanceTo(prev);
    const lenB = next.distanceTo(curr);
    const radius = Math.min(0.24, lenA * 0.35, lenB * 0.35);

    if (radius < 0.025) {
      if (cursor.distanceTo(curr) > 0.01) {
        path.add(new THREE.LineCurve3(cursor.clone(), curr.clone()));
        cursor = curr.clone();
      }
      continue;
    }

    const dirA = curr.clone().sub(prev).normalize();
    const dirB = next.clone().sub(curr).normalize();
    // Skip fillet on nearly collinear segments
    if (dirA.dot(dirB) > 0.996) {
      continue;
    }

    const cornerIn = curr.clone().addScaledVector(dirA, -radius);
    const cornerOut = curr.clone().addScaledVector(dirB, radius);

    if (cursor.distanceTo(cornerIn) > 0.01) {
      path.add(new THREE.LineCurve3(cursor.clone(), cornerIn.clone()));
    }
    path.add(new THREE.QuadraticBezierCurve3(cornerIn, curr.clone(), cornerOut));
    cursor = cornerOut.clone();
  }

  const endPt = pts[pts.length - 1];
  if (cursor.distanceTo(endPt) > 0.01) {
    path.add(new THREE.LineCurve3(cursor.clone(), endPt.clone()));
  }

  return path.curves.length > 0 ? path : createWireCurve(p0, p3);
}

export class WireManager {
  readonly wiresGroup = new THREE.Group();

  private startPin: PinRecord | null = null;
  private activeWaypoints: WireWaypoint[] = [];
  private previewMesh: THREE.Mesh | null = null;
  private previewMat: THREE.MeshStandardMaterial | null = null;
  private readonly waypointMarkersGroup = new THREE.Group();
  private lastPreviewEnd = new THREE.Vector3(Infinity, Infinity, Infinity);
  private previewDirty = false;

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
  private readonly markerGeo = new THREE.SphereGeometry(0.055, 8, 8);
  private readonly markerMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });

  constructor(
    scene: THREE.Scene,
    private readonly pinRegistry: PinRegistry,
    private readonly eventBus: EventBus,
  ) {
    this.wiresGroup.name = 'wires_group';
    this.waypointMarkersGroup.name = 'wire_waypoint_markers';
    this.wiresGroup.add(this.waypointMarkersGroup);
    scene.add(this.wiresGroup);
  }

  getWaypointCount(): number {
    return this.activeWaypoints.length;
  }

  private syncWaypointMarkers(): void {
    while (this.waypointMarkersGroup.children.length > 0) {
      this.waypointMarkersGroup.remove(this.waypointMarkersGroup.children[0]);
    }
    for (const wp of this.activeWaypoints) {
      const m = new THREE.Mesh(this.markerGeo, this.markerMat);
      m.position.set(wp.x, wp.y, wp.z);
      m.renderOrder = 10;
      this.waypointMarkersGroup.add(m);
    }
  }

  addWaypoint(worldPos: THREE.Vector3): boolean {
    if (!this.startPin || this.activeWaypoints.length >= 64) return false;
    const wp: WireWaypoint = {
      x: snapToGridCm(worldPos.x, PITCH),
      y: WIRE_ROUTE_Y,
      z: snapToGridCm(worldPos.z, PITCH),
    };
    const prev =
      this.activeWaypoints.length > 0
        ? this.activeWaypoints[this.activeWaypoints.length - 1]
        : { x: this.startPin.worldPos.x, y: WIRE_ROUTE_Y, z: this.startPin.worldPos.z };
    const dx = wp.x - prev.x;
    const dz = wp.z - prev.z;
    if (dx * dx + dz * dz < 0.014) return false;
    this.activeWaypoints.push(wp);
    this.syncWaypointMarkers();
    this.previewDirty = true;
    if (Number.isFinite(this.lastPreviewEnd.x)) {
      this.updatePreview(this.lastPreviewEnd.clone(), true);
    }
    return true;
  }

  removeLastWaypoint(): boolean {
    if (!this.startPin || this.activeWaypoints.length === 0) return false;
    this.activeWaypoints.pop();
    this.syncWaypointMarkers();
    this.previewDirty = true;
    if (Number.isFinite(this.lastPreviewEnd.x)) {
      this.updatePreview(this.lastPreviewEnd.clone(), true);
    }
    return true;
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

  getWireRecord(id: string): WireRecord | undefined {
    return this.entries.get(id)?.record;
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

    if (this.previewDirty || this.lastPreviewEnd.distanceToSquared(targetWorldPos) > 0.00004) {
      const safeEnd = targetWorldPos.clone();
      if (this.startPin.worldPos.distanceTo(safeEnd) < 0.05) {
        safeEnd.y += 0.2;
      }
      const curve = createRoutedWireCurve(this.startPin.worldPos, safeEnd, this.activeWaypoints);
      const tubularSegs = Math.max(28, (this.activeWaypoints.length + 2) * 14);
      const nextGeo = new THREE.TubeGeometry(curve, tubularSegs, 0.044, 8, false);
      const prevGeo = this.previewMesh.geometry;
      this.previewMesh.geometry = nextGeo;
      prevGeo.dispose();
      this.lastPreviewEnd.copy(targetWorldPos);
      this.previewDirty = false;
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
    const waypoints = this.activeWaypoints.map((w) => ({ x: w.x, y: w.y, z: w.z }));
    this.colorCursor++;
    this.cancelWire();
    return this.createFinalWire(fromPin, targetPin, color, waypoints);
  }

  exportWires(): SavedWire[] {
    const list: SavedWire[] = [];
    for (const entry of this.entries.values()) {
      list.push({
        fromPinId: entry.record.fromPinId,
        toPinId: entry.record.toPinId,
        color: entry.record.color,
        ...(entry.record.waypoints && entry.record.waypoints.length > 0
          ? { waypoints: entry.record.waypoints.map((w) => ({ x: w.x, y: w.y, z: w.z })) }
          : {}),
      });
    }
    return list;
  }

  connectPreset(
    fromPinId: string,
    toPinId: string,
    color: WireColorId,
    waypoints?: readonly WireWaypoint[],
  ): boolean {
    const fromPin = this.pinRegistry.getById(fromPinId);
    const toPin = this.pinRegistry.getById(toPinId);
    if (!fromPin || !toPin || fromPin.id === toPin.id || fromPin.occupied || toPin.occupied) {
      return false;
    }
    return this.createFinalWire(fromPin, toPin, color, waypoints);
  }

  private createFinalWire(
    fromPin: PinRecord,
    toPin: PinRecord,
    color: WireColorId,
    waypoints?: readonly WireWaypoint[],
  ): boolean {
    const id = `wire_${this.nextId++}`;

    const group = new THREE.Group();
    group.name = id;

    const p0 = fromPin.worldPos.clone();
    const p3 = toPin.worldPos.clone();
    const wpCopy = waypoints && waypoints.length > 0
      ? waypoints.map((w) => ({ x: w.x, y: w.y, z: w.z }))
      : [];
    const curve = createRoutedWireCurve(
      new THREE.Vector3(p0.x, p0.y + 0.14, p0.z),
      new THREE.Vector3(p3.x, p3.y + 0.14, p3.z),
      wpCopy,
    );
    const tubularSegs = Math.max(32, (wpCopy.length + 2) * 16);
    const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, 0.048, 8, false);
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
      ...(wpCopy.length > 0 ? { waypoints: wpCopy } : {}),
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
    this.activeWaypoints = [];
    this.syncWaypointMarkers();
    this.previewDirty = false;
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
    this.markerGeo.dispose();
    this.markerMat.dispose();
  }
}
