import * as THREE from 'three';
import type { PinRegistry } from '../core/PinRegistry';
import type { PinRecord } from '../core/types';

interface SavedMaterialState {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  emissive?: THREE.Color;
  emissiveIntensity?: number;
}

const COLOR_HOVER_FREE = new THREE.Color('#0284c7');
const COLOR_HOVER_OCCUPIED = new THREE.Color('#ef4444');
const COLOR_PEER_TERMINAL = new THREE.Color('#38bdf8');
const COLOR_PEER_RAIL_POS = new THREE.Color('#f87171');
const COLOR_PEER_RAIL_NEG = new THREE.Color('#60a5fa');
const COLOR_SNAP_VALID = new THREE.Color('#22c55e');
const COLOR_SNAP_INVALID = new THREE.Color('#ef4444');
const COLOR_WIRE_START = new THREE.Color('#0ea5e9');
const COLOR_HINT_PIN = new THREE.Color('#f59e0b');

const MAX_HIGHLIGHT_RINGS = 32;

export class PinInteractionLayer {
  readonly hitboxMesh: THREE.InstancedMesh;
  private readonly highlightRings: THREE.InstancedMesh;
  private readonly snapRings: THREE.InstancedMesh;
  private readonly hintRings: THREE.InstancedMesh;

  private readonly savedBodyMats = new Map<THREE.Material, SavedMaterialState>();
  private readonly savedRailMats = new Map<THREE.Material, SavedMaterialState>();
  private readonly breadboardBodyMeshes: THREE.Mesh[] = [];
  private readonly breadboardRailMeshes: THREE.Mesh[] = [];

  private readonly tempMatrix = new THREE.Matrix4();
  private readonly tempPos = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempScale = new THREE.Vector3(1, 1, 1);

  constructor(
    scene: THREE.Scene,
    private readonly pinRegistry: PinRegistry,
    breadboardRoot: THREE.Object3D,
  ) {
    const pins = pinRegistry.getAll();

    // ONE InstancedMesh for ALL pin hitboxes (426 instances: 400 breadboard + 26 Arduino)
    const hitGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.18, 8);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    this.hitboxMesh = new THREE.InstancedMesh(hitGeo, hitMat, Math.max(pins.length, 1));
    this.hitboxMesh.name = 'pin_hitboxes_instanced';
    this.hitboxMesh.renderOrder = 1;

    for (const pin of pins) {
      this.tempPos.set(pin.worldPos.x, pin.worldPos.y + 0.03, pin.worldPos.z);
      this.tempMatrix.compose(this.tempPos, this.tempQuat, this.tempScale);
      this.hitboxMesh.setMatrixAt(pin.instanceIndex, this.tempMatrix);
    }
    this.hitboxMesh.instanceMatrix.needsUpdate = true;
    this.hitboxMesh.computeBoundingSphere();
    scene.add(this.hitboxMesh);

    // Highlight rings (hover + connected half-column / rail peers)
    const ringGeo = new THREE.RingGeometry(0.068, 0.106, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.highlightRings = new THREE.InstancedMesh(ringGeo, ringMat, MAX_HIGHLIGHT_RINGS);
    this.highlightRings.name = 'pin_highlight_rings';
    this.highlightRings.count = 0;
    this.highlightRings.renderOrder = 12;
    this.highlightRings.frustumCulled = false;
    scene.add(this.highlightRings);

    // Placement snap preview rings (green / red on target holes)
    const snapGeo = new THREE.RingGeometry(0.064, 0.118, 22);
    snapGeo.rotateX(-Math.PI / 2);
    const snapMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.snapRings = new THREE.InstancedMesh(snapGeo, snapMat, 8);
    this.snapRings.name = 'pin_snap_rings';
    this.snapRings.count = 0;
    this.snapRings.renderOrder = 14;
    this.snapRings.frustumCulled = false;
    scene.add(this.snapRings);

    // Hint rings (Level-3 mission pin highlights)
    const hintGeo = new THREE.RingGeometry(0.072, 0.128, 22);
    hintGeo.rotateX(-Math.PI / 2);
    const hintMat = new THREE.MeshBasicMaterial({
      color: COLOR_HINT_PIN,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hintRings = new THREE.InstancedMesh(hintGeo, hintMat, MAX_HIGHLIGHT_RINGS);
    this.hintRings.name = 'pin_hint_rings';
    this.hintRings.count = 0;
    this.hintRings.renderOrder = 13;
    this.hintRings.frustumCulled = false;
    scene.add(this.hintRings);

    // Collect breadboard_body and breadboard_rails meshes for X-ray mode
    breadboardRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.name === 'breadboard_body' || mesh.parent?.name === 'breadboard_body') {
        this.breadboardBodyMeshes.push(mesh);
      } else if (mesh.name === 'breadboard_rails' || mesh.parent?.name === 'breadboard_rails') {
        this.breadboardRailMeshes.push(mesh);
      }
    });
  }

  raycastPin(raycaster: THREE.Raycaster): PinRecord | null {
    const hits = raycaster.intersectObject(this.hitboxMesh, false);
    if (hits.length === 0) return null;
    const idx = hits[0].instanceId;
    if (idx === undefined) return null;
    return this.pinRegistry.getByIndex(idx) ?? null;
  }

  setHoverPin(pin: PinRecord | null, activeStartPin: PinRecord | null = null): void {
    let count = 0;

    const pushRing = (target: PinRecord, color: THREE.Color, scale = 1.0) => {
      if (count >= MAX_HIGHLIGHT_RINGS) return;
      this.tempPos.set(target.worldPos.x, target.worldPos.y + 0.015, target.worldPos.z);
      this.tempScale.set(scale, scale, scale);
      this.tempMatrix.compose(this.tempPos, this.tempQuat, this.tempScale);
      this.highlightRings.setMatrixAt(count, this.tempMatrix);
      this.highlightRings.setColorAt(count, color);
      count++;
    };

    if (activeStartPin) {
      pushRing(activeStartPin, COLOR_WIRE_START, 1.18);
    }

    if (pin) {
      const isSelf = activeStartPin?.id === pin.id;
      const blocked = pin.occupied || (activeStartPin !== null && isSelf);
      if (!isSelf) {
        pushRing(pin, blocked ? COLOR_HOVER_OCCUPIED : COLOR_HOVER_FREE, 1.15);
      }

      if (pin.boardType === 'breadboard') {
        const peers = this.pinRegistry.getNetPeers(pin.id);
        let peerColor = COLOR_PEER_TERMINAL;
        if (pin.holeType === 'power_rail') {
          peerColor =
            pin.polarity === 'negative' ? COLOR_PEER_RAIL_NEG : COLOR_PEER_RAIL_POS;
        }
        for (const peer of peers) {
          if (activeStartPin?.id === peer.id) continue;
          pushRing(peer, peerColor, 0.92);
        }
      }
    }

    this.highlightRings.count = count;
    this.highlightRings.instanceMatrix.needsUpdate = true;
    if (this.highlightRings.instanceColor) {
      this.highlightRings.instanceColor.needsUpdate = true;
    }
  }

  setSnapHighlight(pins: PinRecord[], valid: boolean): void {
    const color = valid ? COLOR_SNAP_VALID : COLOR_SNAP_INVALID;
    let count = 0;

    for (const pin of pins) {
      if (count >= 8) break;
      this.tempPos.set(pin.worldPos.x, pin.worldPos.y + 0.018, pin.worldPos.z);
      this.tempScale.set(1.18, 1.18, 1.18);
      this.tempMatrix.compose(this.tempPos, this.tempQuat, this.tempScale);
      this.snapRings.setMatrixAt(count, this.tempMatrix);
      this.snapRings.setColorAt(count, color);
      count++;
    }

    this.snapRings.count = count;
    this.snapRings.instanceMatrix.needsUpdate = true;
    if (this.snapRings.instanceColor) {
      this.snapRings.instanceColor.needsUpdate = true;
    }
  }

  clearSnapHighlight(): void {
    this.snapRings.count = 0;
  }

  setHintHighlight(pinIds: readonly string[]): void {
    let count = 0;
    for (const id of pinIds) {
      if (count >= MAX_HIGHLIGHT_RINGS) break;
      const pin = this.pinRegistry.getById(id);
      if (!pin) continue;
      this.tempPos.set(pin.worldPos.x, pin.worldPos.y + 0.022, pin.worldPos.z);
      this.tempScale.set(1.22, 1.22, 1.22);
      this.tempMatrix.compose(this.tempPos, this.tempQuat, this.tempScale);
      this.hintRings.setMatrixAt(count, this.tempMatrix);
      count++;
    }
    this.hintRings.count = count;
    this.hintRings.instanceMatrix.needsUpdate = true;
  }

  clearHintHighlight(): void {
    this.hintRings.count = 0;
  }

  setXRay(enabled: boolean): void {
    for (const mesh of this.breadboardBodyMeshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!this.savedBodyMats.has(mat)) {
          this.savedBodyMats.set(mat, {
            transparent: mat.transparent,
            opacity: mat.opacity,
            depthWrite: mat.depthWrite,
          });
        }
        const orig = this.savedBodyMats.get(mat)!;
        if (enabled) {
          mat.transparent = true;
          mat.opacity = 0.2;
          mat.depthWrite = false;
        } else {
          mat.transparent = orig.transparent;
          mat.opacity = orig.opacity;
          mat.depthWrite = orig.depthWrite;
        }
        mat.needsUpdate = true;
      }
      mesh.renderOrder = enabled ? 5 : 0;
    }

    for (const mesh of this.breadboardRailMeshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        if (!this.savedRailMats.has(mat)) {
          this.savedRailMats.set(mat, {
            transparent: mat.transparent,
            opacity: mat.opacity,
            depthWrite: mat.depthWrite,
            emissive: std.emissive ? std.emissive.clone() : undefined,
            emissiveIntensity: std.emissiveIntensity,
          });
        }
        const orig = this.savedRailMats.get(mat)!;
        if (std.emissive && orig.emissive) {
          if (enabled) {
            std.emissive.set('#64748b');
            std.emissiveIntensity = 0.55;
          } else {
            std.emissive.copy(orig.emissive);
            std.emissiveIntensity = orig.emissiveIntensity ?? 0;
          }
          std.needsUpdate = true;
        }
      }
    }
  }

  dispose(): void {
    this.hitboxMesh.geometry.dispose();
    (this.hitboxMesh.material as THREE.Material).dispose();
    this.highlightRings.geometry.dispose();
    (this.highlightRings.material as THREE.Material).dispose();
    this.snapRings.geometry.dispose();
    (this.snapRings.material as THREE.Material).dispose();
    this.hintRings.geometry.dispose();
    (this.hintRings.material as THREE.Material).dispose();
  }
}
