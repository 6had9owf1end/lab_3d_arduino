import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { PinRegistry } from '../core/PinRegistry';
import {
  LED_COLOR_SPECS,
  type ComponentKind,
  type LedColorId,
  type PinRecord,
  type PlacedComponentRecord,
  type SavedComponent,
} from '../core/types';
import type { LedSimState, RgbLedSimState, SimulationState } from '../physics/types';
import {
  clampResistance,
  formatResistance,
  getResistorBands,
} from '../utils/resistorColorCode';
import { attachGlowToMesh } from './GlowSprite';
import type { ComponentLegSpec, LoadedModels } from './ModelLoader';
import type { PinInteractionLayer } from './PinInteractionLayer';

interface BulbMatState {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  glowColor: THREE.Color;
  baseOpacity: number;
}

interface PlacedEntry {
  record: PlacedComponentRecord;
  object3D: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  bulbMaterials: BulbMatState[];
  bandMaterials: Map<string, THREE.MeshStandardMaterial>;
  bodyMaterials: THREE.MeshStandardMaterial[];
  origEmissive: Map<THREE.MeshStandardMaterial, { color: THREE.Color; intensity: number }>;
  ledState?: LedSimState;
  rgbState?: RgbLedSimState;
  buttonCap?: THREE.Object3D;
  buttonCapRestY?: number;
  potKnob?: THREE.Object3D;
  servoHorn?: THREE.Object3D;
  servoCurrentAngle?: number;
  servoTargetAngle?: number;
  obstacleLedMat?: THREE.MeshStandardMaterial;
  lcdCanvas?: HTMLCanvasElement;
  lcdTexture?: THREE.CanvasTexture;
  lcdMat?: THREE.MeshStandardMaterial;
  lcdLastKey?: string;
  switchSlider?: THREE.Object3D;
  motorShaft?: THREE.Object3D;
  motorSpeedNorm?: number;
  neoPixelMats?: Array<THREE.MeshStandardMaterial | undefined>;
  neoPixelGlows?: Array<{ sprite: THREE.Sprite; material: THREE.SpriteMaterial } | undefined>;
  neoPixelPixels?: Array<[number, number, number]>;
  neoPixelPowered?: boolean;
  glowSprite?: THREE.Sprite;
  glowMaterial?: THREE.SpriteMaterial;
}

interface MovingState {
  id: string;
  entry: PlacedEntry;
  oldPins: Record<string, string>;
  oldPosition: THREE.Vector3;
  oldRotationDeg: number;
}

const BAND_NAMES = new Set(['band_1', 'band_2', 'band_3', 'band_4']);
const VALID_TINT = new THREE.Color('#22c55e');
const INVALID_TINT = new THREE.Color('#ef4444');
const SELECT_EMISSIVE = new THREE.Color('#0284c7');
const LED_OVERHEAT_COLOR = new THREE.Color('#ff6a00');
const LED_BURNED_COLOR = new THREE.Color('#1b1b1f');
const BUTTON_PRESS_TRAVEL = 0.07;

function applyResistorBands(
  bandMap: Map<string, THREE.MeshStandardMaterial>,
  ohms: number,
): void {
  const [c1, c2, c3, c4] = getResistorBands(ohms);
  const pairs: Array<[string, string, number, number]> = [
    ['band_1', c1, 0.05, 0.38],
    ['band_2', c2, 0.05, 0.38],
    ['band_3', c3, 0.05, 0.38],
    ['band_4', c4, 0.85, 0.25],
  ];
  for (const [name, hex, metalness, roughness] of pairs) {
    const mat = bandMap.get(name);
    if (!mat) continue;
    mat.color.set(hex);
    mat.metalness = metalness;
    mat.roughness = roughness;
    mat.needsUpdate = true;
  }
}

export class ComponentPlacer {
  readonly placedGroup = new THREE.Group();

  private activeKind: ComponentKind | null = null;
  private rotationSteps = 0; // 0..3 (× 90°)
  private nextResistorOhms = 220;
  private nextLedColor: LedColorId = 'red';

  private previewRoot: THREE.Group | null = null;
  private previewMaterials: THREE.MeshStandardMaterial[] = [];
  private previewBandMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private previewBulbMaterials: THREE.MeshStandardMaterial[] = [];
  private previewValid = false;
  private snappedMatch: {
    pinsByName: Record<string, PinRecord>;
    pinsList: PinRecord[];
    center: THREE.Vector3;
  } | null = null;
  private lastHoverHit = new THREE.Vector3();
  private hasHoverPoint = false;

  private selectedId: string | null = null;
  private movingState: MovingState | null = null;
  private darkTheme = false;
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

  setDarkTheme(enabled: boolean): void {
    if (this.darkTheme === enabled) return;
    this.darkTheme = enabled;
    const nowSec = performance.now() * 0.001;
    for (const entry of this.entries.values()) {
      if (entry.record.kind === 'led') {
        this.applyLedVisual(entry, nowSec);
      } else if (entry.record.kind === 'rgb_led') {
        this.applyRgbVisual(entry, nowSec);
      } else if (entry.record.kind === 'neopixel_8') {
        this.applyNeoPixelVisual(entry);
      }
    }
  }

  isMoving(): boolean {
    return this.movingState !== null;
  }

  private getPreviewKind(): ComponentKind | null {
    return this.movingState ? this.movingState.entry.record.kind : this.activeKind;
  }

  getSelectedId(): string | null {
    return this.selectedId;
  }

  getComponentRecord(id: string): PlacedComponentRecord | undefined {
    return this.entries.get(id)?.record;
  }

  isButton(id: string): boolean {
    return this.entries.get(id)?.record.kind === 'button';
  }

  isSlideSwitch(id: string): boolean {
    return this.entries.get(id)?.record.kind === 'slide_switch';
  }

  getComponentWorldPosition(id: string): THREE.Vector3 | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const pos = new THREE.Vector3();
    entry.object3D.getWorldPosition(pos);
    return pos;
  }

  getSelectedInfo(): {
    id: string;
    kind: ComponentKind;
    label: string;
    resistanceOhms?: number;
    ledColor?: LedColorId;
    pressed?: boolean;
    potPosition?: number;
    lightLevel?: number;
    distanceCm?: number;
    obstacleDetected?: boolean;
    switchPosition?: 0 | 1;
  } | null {
    if (!this.selectedId) return null;
    const entry = this.entries.get(this.selectedId);
    if (!entry) return null;
    const rec = entry.record;

    let label = 'Компонент';
    if (rec.kind === 'resistor') {
      label = `Резистор ${formatResistance(rec.resistanceOhms ?? 220)}`;
    } else if (rec.kind === 'led') {
      const spec = LED_COLOR_SPECS[rec.ledColor ?? 'red'];
      label = `${spec.label} LED`;
    } else if (rec.kind === 'button') {
      label = 'Кнопка (4 pin)';
    } else if (rec.kind === 'buzzer') {
      label = 'Пищалка (Buzzer)';
    } else if (rec.kind === 'potentiometer') {
      label = `Потенциометр ${Math.round((rec.potPosition ?? 0.5) * 100)}%`;
    } else if (rec.kind === 'ldr') {
      label = `Фоторезистор (LDR)`;
    } else if (rec.kind === 'rgb_led') {
      label = 'RGB LED (общий катод)';
    } else if (rec.kind === 'servo') {
      label = 'Сервопривод SG90';
    } else if (rec.kind === 'hcsr04') {
      label = `HC-SR04 · ${Math.round(rec.distanceCm ?? 100)} см`;
    } else if (rec.kind === 'ir_receiver') {
      label = 'ИК-приёмник VS1838B';
    } else if (rec.kind === 'ir_obstacle') {
      label = rec.obstacleDetected ? 'ИК-датчик: ПРЕПЯТСТВИЕ' : 'ИК-датчик: чисто';
    } else if (rec.kind === 'lcd1602') {
      label = 'LCD 1602 (I2C 0x27)';
    } else if (rec.kind === 'battery_9v') {
      label = 'Батарейка 9V (Крона)';
    } else if (rec.kind === 'slide_switch') {
      label = `Переключатель: поз. ${(rec.switchPosition ?? 0) + 1}`;
    } else if (rec.kind === 'dc_motor') {
      label = 'DC-моторчик (50 Ω)';
    } else if (rec.kind === 'transistor_npn') {
      label = 'NPN-транзистор (E-B-C)';
    } else if (rec.kind === 'neopixel_8') {
      label = 'NeoPixel 8 (WS2812B)';
    }

    return {
      id: rec.id,
      kind: rec.kind,
      label,
      resistanceOhms: rec.resistanceOhms,
      ledColor: rec.ledColor,
      pressed: rec.pressed,
      potPosition: rec.potPosition,
      lightLevel: rec.lightLevel,
      distanceCm: rec.distanceCm,
      obstacleDetected: rec.obstacleDetected,
      switchPosition: rec.switchPosition,
    };
  }

  getNextResistorOhms(): number {
    return this.nextResistorOhms;
  }

  setNextResistorOhms(ohms: number): void {
    this.nextResistorOhms = clampResistance(ohms);
    if (this.activeKind === 'resistor' && this.previewBandMaterials.size > 0) {
      applyResistorBands(this.previewBandMaterials, this.nextResistorOhms);
    }
  }

  getNextLedColor(): LedColorId {
    return this.nextLedColor;
  }

  setNextLedColor(color: LedColorId): void {
    this.nextLedColor = color;
    if (this.activeKind === 'led' && this.previewBulbMaterials.length > 0) {
      const spec = LED_COLOR_SPECS[color];
      for (const mat of this.previewBulbMaterials) {
        mat.color.set(spec.baseHex);
        mat.needsUpdate = true;
      }
    }
  }

  setComponentResistance(id: string, ohms: number): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'resistor') return false;
    const clamped = clampResistance(ohms);
    entry.record.resistanceOhms = clamped;
    applyResistorBands(entry.bandMaterials, clamped);
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'resistor',
      resistanceOhms: clamped,
    });
    return true;
  }

  setComponentLedColor(id: string, color: LedColorId): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'led') return false;
    const spec = LED_COLOR_SPECS[color];
    entry.record.ledColor = color;
    for (const bulb of entry.bulbMaterials) {
      bulb.baseColor.set(spec.baseHex);
      bulb.glowColor.set(spec.glowHex);
    }
    this.applyLedVisual(entry, performance.now() * 0.001);
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'led',
      ledColor: color,
    });
    return true;
  }

  setButtonPressed(id: string, pressed: boolean): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'button') return false;
    if (Boolean(entry.record.pressed) === pressed) return false;
    entry.record.pressed = pressed;
    if (entry.buttonCap && entry.buttonCapRestY !== undefined) {
      entry.buttonCap.position.y = pressed
        ? entry.buttonCapRestY - BUTTON_PRESS_TRAVEL
        : entry.buttonCapRestY;
    }
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'button',
      pressed,
    });
    return true;
  }

  setPotPosition(id: string, pos: number): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'potentiometer') return false;
    const clamped = Math.min(Math.max(Number.isFinite(pos) ? pos : 0.5, 0), 1);
    entry.record.potPosition = clamped;
    if (entry.potKnob) {
      entry.potKnob.rotation.y = THREE.MathUtils.degToRad(135 - clamped * 270);
    }
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'potentiometer',
      potPosition: clamped,
    });
    return true;
  }

  setLdrLightLevel(id: string, lightLevel: number): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'ldr') return false;
    const clamped = Math.min(Math.max(Number.isFinite(lightLevel) ? lightLevel : 0.5, 0), 1);
    entry.record.lightLevel = clamped;
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'ldr',
      lightLevel: clamped,
    });
    return true;
  }

  setHcsr04Distance(id: string, distanceCm: number): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'hcsr04') return false;
    const clamped = Math.min(Math.max(Number.isFinite(distanceCm) ? distanceCm : 100, 2), 400);
    entry.record.distanceCm = clamped;
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'hcsr04',
      distanceCm: clamped,
    });
    return true;
  }

  setIrObstacleDetected(id: string, detected: boolean): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'ir_obstacle') return false;
    entry.record.obstacleDetected = detected;
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'ir_obstacle',
      obstacleDetected: detected,
    });
    return true;
  }

  setSlideSwitchPosition(id: string, pos: 0 | 1): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'slide_switch') return false;
    entry.record.switchPosition = pos;
    if (entry.switchSlider) {
      entry.switchSlider.position.x = pos === 0 ? -0.14 : 0.14;
    }
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: 'slide_switch',
      switchPosition: pos,
    });
    return true;
  }

  toggleSlideSwitch(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.record.kind !== 'slide_switch') return false;
    const next: 0 | 1 = entry.record.switchPosition === 1 ? 0 : 1;
    return this.setSlideSwitchPosition(id, next);
  }

  private getSpec(kind: ComponentKind): {
    template: THREE.Group;
    legsSpec: ComponentLegSpec;
  } {
    switch (kind) {
      case 'led':
        return { template: this.models.ledTemplate, legsSpec: this.models.ledLegs };
      case 'button':
        return { template: this.models.buttonTemplate, legsSpec: this.models.buttonLegs };
      case 'buzzer':
        return { template: this.models.buzzerTemplate, legsSpec: this.models.buzzerLegs };
      case 'potentiometer':
        return {
          template: this.models.potentiometerTemplate,
          legsSpec: this.models.potentiometerLegs,
        };
      case 'ldr':
        return { template: this.models.ldrTemplate, legsSpec: this.models.ldrLegs };
      case 'rgb_led':
        return { template: this.models.rgbLedTemplate, legsSpec: this.models.rgbLedLegs };
      case 'servo':
        return { template: this.models.servoTemplate, legsSpec: this.models.servoLegs };
      case 'hcsr04':
        return { template: this.models.hcsr04Template, legsSpec: this.models.hcsr04Legs };
      case 'ir_receiver':
        return {
          template: this.models.irReceiverTemplate,
          legsSpec: this.models.irReceiverLegs,
        };
      case 'ir_obstacle':
        return {
          template: this.models.irObstacleTemplate,
          legsSpec: this.models.irObstacleLegs,
        };
      case 'lcd1602':
        return { template: this.models.lcd1602Template, legsSpec: this.models.lcd1602Legs };
      case 'battery_9v':
        return { template: this.models.battery9vTemplate, legsSpec: this.models.battery9vLegs };
      case 'slide_switch':
        return { template: this.models.slideSwitchTemplate, legsSpec: this.models.slideSwitchLegs };
      case 'dc_motor':
        return { template: this.models.dcMotorTemplate, legsSpec: this.models.dcMotorLegs };
      case 'transistor_npn':
        return { template: this.models.transistorNpnTemplate, legsSpec: this.models.transistorNpnLegs };
      case 'neopixel_8':
        return { template: this.models.neoPixelTemplate, legsSpec: this.models.neoPixelLegs };
      default:
        return { template: this.models.resistorTemplate, legsSpec: this.models.resistorLegs };
    }
  }

  private buildPreview(
    kind: ComponentKind,
    opts?: { resistanceOhms?: number; ledColor?: LedColorId; potPosition?: number },
  ): void {
    this.clearPreview();
    const { template } = this.getSpec(kind);
    const clone = template.clone(true);
    const mats: THREE.MeshStandardMaterial[] = [];

    clone.traverse((obj) => {
      if (kind === 'potentiometer' && obj.name === 'pot_knob') {
        obj.rotation.y = THREE.MathUtils.degToRad(135 - (opts?.potPosition ?? 0.5) * 270);
      }
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 8;

      const isBulb =
        kind === 'led' && (mesh.name === 'led_bulb' || mesh.parent?.name === 'led_bulb');

      const cloneMat = (m: THREE.Material): THREE.MeshStandardMaterial => {
        const cloned = m.clone() as THREE.MeshStandardMaterial;
        cloned.transparent = true;
        cloned.opacity = 0.58;
        cloned.depthWrite = false;
        mats.push(cloned);
        if (kind === 'resistor' && BAND_NAMES.has(cloned.name)) {
          this.previewBandMaterials.set(cloned.name, cloned);
        }
        if (isBulb) {
          this.previewBulbMaterials.push(cloned);
        }
        return cloned;
      };

      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(cloneMat)
        : cloneMat(mesh.material);
    });

    if (kind === 'resistor') {
      applyResistorBands(this.previewBandMaterials, opts?.resistanceOhms ?? this.nextResistorOhms);
    } else if (kind === 'led') {
      const spec = LED_COLOR_SPECS[opts?.ledColor ?? this.nextLedColor];
      for (const mat of this.previewBulbMaterials) {
        mat.color.set(spec.baseHex);
      }
    }

    this.previewRoot = clone;
    this.previewMaterials = mats;
    this.previewRoot.visible = false;
    this.placedGroup.add(this.previewRoot);
  }

  private findBestSnap(
    kind: ComponentKind,
    rotationSteps: number,
    targetWorld: THREE.Vector3,
    maxRadius: number,
    requireUnoccupied: boolean,
  ): {
    pinsByName: Record<string, PinRecord>;
    pinsList: PinRecord[];
    center: THREE.Vector3;
  } | null {
    const { legsSpec } = this.getSpec(kind);
    const rotY = rotationSteps * (Math.PI / 2);
    const rotated = legsSpec.legs.map((l) => ({
      name: l.name,
      offset: l.localPos.clone().applyAxisAngle(this.yAxis, rotY),
    }));
    const anchor = rotated[0];
    const breadboardPins = this.pinRegistry.getBreadboardPins();
    const probe = new THREE.Vector3();
    const candidateCenter = new THREE.Vector3();

    let best: {
      pinsByName: Record<string, PinRecord>;
      pinsList: PinRecord[];
      center: THREE.Vector3;
    } | null = null;
    let bestDistSq = maxRadius * maxRadius;

    for (const pin0 of breadboardPins) {
      candidateCenter.set(
        pin0.worldPos.x - anchor.offset.x,
        pin0.worldPos.y,
        pin0.worldPos.z - anchor.offset.z,
      );
      const dx = candidateCenter.x - targetWorld.x;
      const dz = candidateCenter.z - targetWorld.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= bestDistSq) continue;

      const pinsByName: Record<string, PinRecord> = { [anchor.name]: pin0 };
      const pinsList: PinRecord[] = [pin0];
      const usedIds = new Set<string>([pin0.id]);
      let allMatched = true;

      for (let i = 1; i < rotated.length; i++) {
        const leg = rotated[i];
        probe.set(
          candidateCenter.x + leg.offset.x,
          pin0.worldPos.y,
          candidateCenter.z + leg.offset.z,
        );
        const found = this.pinRegistry.findBreadboardPinNear(probe, 0.045);
        if (!found || usedIds.has(found.id)) {
          allMatched = false;
          break;
        }
        usedIds.add(found.id);
        pinsByName[leg.name] = found;
        pinsList.push(found);
      }

      if (!allMatched) continue;
      if (requireUnoccupied && pinsList.some((p) => p.occupied)) continue;

      bestDistSq = dSq;
      best = {
        pinsByName,
        pinsList,
        center: candidateCenter.clone(),
      };
    }

    return best;
  }

  setMode(kind: ComponentKind | null): void {
    if (this.movingState) {
      this.cancelMove();
    }
    if (this.activeKind === kind) {
      kind = null;
    }
    this.clearPreview();
    this.activeKind = kind;
    this.rotationSteps = 0;
    this.snappedMatch = null;
    this.previewValid = false;

    if (kind === null) {
      this.pinLayer.clearSnapHighlight();
      return;
    }

    this.select(null);
    this.buildPreview(kind);

    if (this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }
  }

  startMoveSelected(): boolean {
    if (!this.selectedId) return false;
    return this.startMove(this.selectedId);
  }

  startMove(id: string): boolean {
    if (this.movingState) return false;
    const entry = this.entries.get(id);
    if (!entry) return false;

    if (this.activeKind !== null) {
      this.setMode(null);
    }

    this.movingState = {
      id,
      entry,
      oldPins: { ...entry.record.pins },
      oldPosition: entry.record.position.clone(),
      oldRotationDeg: entry.record.rotationDeg,
    };

    this.select(null);
    entry.object3D.visible = false;

    // Temporarily free old pins so the part can shift overlapping its own previous footprint.
    for (const pinId of Object.values(entry.record.pins)) {
      this.pinRegistry.release(pinId);
    }

    this.rotationSteps = ((Math.round(entry.record.rotationDeg / 90) % 4) + 4) % 4;
    this.buildPreview(entry.record.kind, {
      resistanceOhms: entry.record.resistanceOhms,
      ledColor: entry.record.ledColor,
      potPosition: entry.record.potPosition,
    });

    this.lastHoverHit.copy(entry.record.position);
    this.hasHoverPoint = true;
    this.applySnapAtPoint(entry.record.position);
    return true;
  }

  commitMove(): boolean {
    if (!this.movingState || !this.previewValid || !this.snappedMatch) {
      return false;
    }
    const { entry } = this.movingState;
    const rotDeg = this.rotationSteps * 90;
    const rotY = (rotDeg * Math.PI) / 180;

    const newPinsMap: Record<string, string> = {};
    for (const [legName, pin] of Object.entries(this.snappedMatch.pinsByName)) {
      newPinsMap[legName] = pin.id;
      this.pinRegistry.occupy(pin.id, entry.record.id);
    }

    entry.record.pins = newPinsMap;
    entry.record.rotationDeg = rotDeg;
    entry.record.position.copy(this.snappedMatch.center);

    entry.object3D.position.copy(this.snappedMatch.center);
    entry.object3D.rotation.set(0, rotY, 0);
    entry.object3D.visible = true;

    this.movingState = null;
    this.snappedMatch = null;
    this.previewValid = false;
    this.clearPreview();
    this.pinLayer.clearSnapHighlight();

    this.select(entry.record.id);
    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: entry.record.kind,
      pins: { ...newPinsMap },
      rotationDeg: rotDeg,
    });
    return true;
  }

  cancelMove(): boolean {
    if (!this.movingState) return false;
    const { entry, oldPins, oldPosition, oldRotationDeg } = this.movingState;

    for (const pinId of Object.values(oldPins)) {
      this.pinRegistry.occupy(pinId, entry.record.id);
    }

    entry.record.pins = { ...oldPins };
    entry.record.rotationDeg = oldRotationDeg;
    entry.record.position.copy(oldPosition);

    const oldRotY = (oldRotationDeg * Math.PI) / 180;
    entry.object3D.position.copy(oldPosition);
    entry.object3D.rotation.set(0, oldRotY, 0);
    entry.object3D.visible = true;

    this.movingState = null;
    this.snappedMatch = null;
    this.previewValid = false;
    this.clearPreview();
    this.pinLayer.clearSnapHighlight();

    this.select(entry.record.id);
    return true;
  }

  rotateSelectedInPlace(): boolean {
    if (!this.selectedId || this.movingState || this.activeKind) return false;
    const entry = this.entries.get(this.selectedId);
    if (!entry) return false;

    const oldPins = { ...entry.record.pins };
    const oldSteps = ((Math.round(entry.record.rotationDeg / 90) % 4) + 4) % 4;
    const nextSteps = (oldSteps + 1) % 4;

    for (const pinId of Object.values(oldPins)) {
      this.pinRegistry.release(pinId);
    }

    const best = this.findBestSnap(entry.record.kind, nextSteps, entry.record.position, 0.55, true);
    if (!best) {
      for (const pinId of Object.values(oldPins)) {
        this.pinRegistry.occupy(pinId, entry.record.id);
      }
      return false;
    }

    const nextRotDeg = nextSteps * 90;
    const nextRotY = (nextRotDeg * Math.PI) / 180;
    const newPinsMap: Record<string, string> = {};
    for (const [legName, pin] of Object.entries(best.pinsByName)) {
      newPinsMap[legName] = pin.id;
      this.pinRegistry.occupy(pin.id, entry.record.id);
    }

    entry.record.pins = newPinsMap;
    entry.record.rotationDeg = nextRotDeg;
    entry.record.position.copy(best.center);
    entry.object3D.position.copy(best.center);
    entry.object3D.rotation.set(0, nextRotY, 0);

    this.eventBus.emitComponentUpdated({
      id: entry.record.id,
      kind: entry.record.kind,
      pins: { ...newPinsMap },
      rotationDeg: nextRotDeg,
    });
    return true;
  }

  rotate90(): void {
    if (!this.getPreviewKind()) return;
    this.rotationSteps = (this.rotationSteps + 1) % 4;
    if (this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }
  }

  updateHover(raycaster: THREE.Raycaster): { snapped: boolean; valid: boolean; pinNames?: string } {
    if (!this.getPreviewKind() || !this.previewRoot) {
      return { snapped: false, valid: false };
    }
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(this.snapPlane, hit)) {
      this.previewRoot.visible = false;
      this.snappedMatch = null;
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
    const kind = this.getPreviewKind();
    if (!kind || !this.previewRoot) {
      return { snapped: false, valid: false };
    }

    const rotY = this.rotationSteps * (Math.PI / 2);
    const best = this.findBestSnap(kind, this.rotationSteps, cursorWorld, 1.6, false);

    this.previewRoot.visible = true;
    this.previewRoot.rotation.set(0, rotY, 0);

    if (best) {
      this.snappedMatch = best;
      this.previewValid = best.pinsList.every((p) => !p.occupied);
      this.previewRoot.position.copy(best.center);
      this.pinLayer.setSnapHighlight(best.pinsList, this.previewValid);
      this.tintPreview(this.previewValid);

      let pinNames: string;
      if (kind === 'led') {
        const a = best.pinsByName.leg_anode;
        const c = best.pinsByName.leg_cathode;
        pinNames = `+${a.displayName} ↔ −${c.displayName}`;
      } else if (kind === 'buzzer') {
        pinNames = `+${best.pinsByName.leg_pos.displayName} ↔ −${best.pinsByName.leg_neg.displayName}`;
      } else if (kind === 'battery_9v') {
        pinNames = `+${best.pinsByName.leg_pos.displayName} ↔ −${best.pinsByName.leg_neg.displayName}`;
      } else if (
        kind === 'button' ||
        kind === 'rgb_led' ||
        kind === 'potentiometer' ||
        kind === 'servo' ||
        kind === 'hcsr04' ||
        kind === 'ir_receiver' ||
        kind === 'ir_obstacle' ||
        kind === 'lcd1602' ||
        kind === 'slide_switch' ||
        kind === 'transistor_npn' ||
        kind === 'neopixel_8'
      ) {
        pinNames = best.pinsList.map((p) => p.displayName).join(' · ');
      } else {
        pinNames = `${best.pinsList[0].displayName} ↔ ${best.pinsList[1].displayName}`;
      }

      return {
        snapped: true,
        valid: this.previewValid,
        pinNames,
      };
    }

    this.snappedMatch = null;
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
        mat.emissiveIntensity = valid ? 0.35 : 0.7;
      }
      mat.opacity = valid ? 0.65 : 0.45;
    }
  }

  tryPlace(): boolean {
    if (!this.activeKind || !this.previewValid || !this.snappedMatch) {
      return false;
    }
    const ok = this.placeAtPins(
      this.activeKind,
      this.snappedMatch.pinsByName,
      this.snappedMatch.center,
      this.rotationSteps * 90,
    );
    if (ok && this.hasHoverPoint) {
      this.applySnapAtPoint(this.lastHoverHit);
    }
    return ok;
  }

  placePreset(
    kind: ComponentKind,
    pinAId: string,
    pinBId: string,
    rotationDeg = 0,
    resistanceOhms?: number,
    ledColor?: LedColorId,
  ): boolean {
    const pinA = this.pinRegistry.getById(pinAId);
    const pinB = this.pinRegistry.getById(pinBId);
    if (!pinA || !pinB || pinA.occupied || pinB.occupied) {
      return false;
    }
    const { legsSpec } = this.getSpec(kind);
    const pinsByName: Record<string, PinRecord> = {
      [legsSpec.legs[0].name]: pinA,
      [legsSpec.legs[1].name]: pinB,
    };
    const center = new THREE.Vector3(
      (pinA.worldPos.x + pinB.worldPos.x) * 0.5,
      (pinA.worldPos.y + pinB.worldPos.y) * 0.5,
      (pinA.worldPos.z + pinB.worldPos.z) * 0.5,
    );
    return this.placeAtPins(kind, pinsByName, center, rotationDeg, resistanceOhms, ledColor);
  }

  exportComponents(): SavedComponent[] {
    const list: SavedComponent[] = [];
    for (const entry of this.entries.values()) {
      const r = entry.record;
      list.push({
        kind: r.kind,
        pins: { ...r.pins },
        rotationDeg: r.rotationDeg,
        ...(r.resistanceOhms !== undefined ? { resistanceOhms: r.resistanceOhms } : {}),
        ...(r.ledColor !== undefined ? { ledColor: r.ledColor } : {}),
        ...(r.potPosition !== undefined ? { potPosition: r.potPosition } : {}),
        ...(r.lightLevel !== undefined ? { lightLevel: r.lightLevel } : {}),
        ...(r.distanceCm !== undefined ? { distanceCm: r.distanceCm } : {}),
        ...(r.obstacleDetected !== undefined ? { obstacleDetected: r.obstacleDetected } : {}),
        ...(r.switchPosition !== undefined ? { switchPosition: r.switchPosition } : {}),
      });
    }
    return list;
  }

  placeSavedComponent(saved: SavedComponent): boolean {
    const { legsSpec } = this.getSpec(saved.kind);
    const pinsByName: Record<string, PinRecord> = {};
    for (const leg of legsSpec.legs) {
      const pinId = saved.pins[leg.name];
      if (!pinId) return false;
      const pin = this.pinRegistry.getById(pinId);
      if (!pin || pin.occupied) return false;
      pinsByName[leg.name] = pin;
    }
    const anchor = legsSpec.legs[0];
    const rotY = (saved.rotationDeg * Math.PI) / 180;
    const rotatedOffset = anchor.localPos.clone().applyAxisAngle(this.yAxis, rotY);
    const pin0 = pinsByName[anchor.name];
    const center = new THREE.Vector3(
      pin0.worldPos.x - rotatedOffset.x,
      pin0.worldPos.y,
      pin0.worldPos.z - rotatedOffset.z,
    );
    return this.placeAtPins(
      saved.kind,
      pinsByName,
      center,
      saved.rotationDeg,
      saved.resistanceOhms,
      saved.ledColor,
      saved.potPosition,
      saved.lightLevel,
      saved.distanceCm,
      saved.obstacleDetected,
      saved.switchPosition,
    );
  }

  private placeAtPins(
    kind: ComponentKind,
    pinsByName: Record<string, PinRecord>,
    center: THREE.Vector3,
    rotDeg: number,
    presetResistanceOhms?: number,
    presetLedColor?: LedColorId,
    presetPotPosition?: number,
    presetLightLevel?: number,
    presetDistanceCm?: number,
    presetObstacleDetected?: boolean,
    presetSwitchPosition?: 0 | 1,
  ): boolean {
    const { template } = this.getSpec(kind);
    const rotY = (rotDeg * Math.PI) / 180;
    const resistanceOhms =
      kind === 'resistor'
        ? clampResistance(presetResistanceOhms ?? this.nextResistorOhms)
        : undefined;
    const ledColor = kind === 'led' ? (presetLedColor ?? this.nextLedColor) : undefined;
    const pressed = kind === 'button' ? false : undefined;
    const potPosition =
      kind === 'potentiometer'
        ? Math.min(Math.max(presetPotPosition ?? 0.5, 0), 1)
        : undefined;
    const lightLevel =
      kind === 'ldr'
        ? Math.min(Math.max(presetLightLevel ?? 0.5, 0), 1)
        : undefined;
    const distanceCm =
      kind === 'hcsr04'
        ? Math.min(Math.max(presetDistanceCm ?? 100, 2), 400)
        : undefined;
    const obstacleDetected =
      kind === 'ir_obstacle' ? Boolean(presetObstacleDetected) : undefined;
    const switchPosition: 0 | 1 | undefined =
      kind === 'slide_switch' ? (presetSwitchPosition === 1 ? 1 : 0) : undefined;

    const id = `${kind}_${this.nextId++}`;
    const obj = template.clone(true);
    obj.name = id;
    obj.position.copy(center);
    obj.rotation.set(0, rotY, 0);

    const materials: THREE.MeshStandardMaterial[] = [];
    const bulbMaterials: BulbMatState[] = [];
    const bandMaterials = new Map<string, THREE.MeshStandardMaterial>();
    const bodyMaterials: THREE.MeshStandardMaterial[] = [];
    const origEmissive = new Map<
      THREE.MeshStandardMaterial,
      { color: THREE.Color; intensity: number }
    >();
    let buttonCap: THREE.Object3D | undefined;
    let buttonCapRestY: number | undefined;
    let potKnob: THREE.Object3D | undefined;
    let servoHorn: THREE.Object3D | undefined;
    let obstacleLedMat: THREE.MeshStandardMaterial | undefined;
    let lcdCanvas: HTMLCanvasElement | undefined;
    let lcdTexture: THREE.CanvasTexture | undefined;
    let lcdMat: THREE.MeshStandardMaterial | undefined;
    let switchSlider: THREE.Object3D | undefined;
    let motorShaft: THREE.Object3D | undefined;
    const neoPixelMats: Array<THREE.MeshStandardMaterial | undefined> = [];
    const neoPixelGlows: Array<{ sprite: THREE.Sprite; material: THREE.SpriteMaterial } | undefined> = [];
    let glowSprite: THREE.Sprite | undefined;
    let glowMaterial: THREE.SpriteMaterial | undefined;

    const ledSpec = ledColor ? LED_COLOR_SPECS[ledColor] : undefined;

    obj.traverse((child) => {
      child.userData.componentId = id;
      if (kind === 'button' && child.name === 'button_cap') {
        buttonCap = child;
        buttonCapRestY = child.position.y;
      } else if (kind === 'potentiometer' && child.name === 'pot_knob') {
        potKnob = child;
        child.rotation.y = THREE.MathUtils.degToRad(135 - (potPosition ?? 0.5) * 270);
      } else if (kind === 'servo' && child.name === 'servo_horn') {
        servoHorn = child;
        child.rotation.y = 0;
      } else if (kind === 'slide_switch' && child.name === 'switch_slider') {
        switchSlider = child;
        child.position.x = (switchPosition ?? 0) === 0 ? -0.14 : 0.14;
      } else if (kind === 'dc_motor' && child.name === 'motor_shaft') {
        motorShaft = child;
      }

      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;

      const neoMatch =
        kind === 'neopixel_8'
          ? /^led_([0-7])$/.exec(mesh.name) ?? /^led_([0-7])$/.exec(mesh.parent?.name ?? '')
          : null;
      const neoIdx = neoMatch ? Number(neoMatch[1]) : -1;

      const isBulb =
        kind === 'led' && (mesh.name === 'led_bulb' || mesh.parent?.name === 'led_bulb');
      const isRgbBulb =
        kind === 'rgb_led' && (mesh.name === 'rgb_bulb' || mesh.parent?.name === 'rgb_bulb');
      const isObstacleLed =
        kind === 'ir_obstacle' && (mesh.name === 'obstacle_led' || mesh.parent?.name === 'obstacle_led');
      const isLcdScreen =
        kind === 'lcd1602' && (mesh.name === 'lcd_screen' || mesh.parent?.name === 'lcd_screen');

      if ((isBulb || isRgbBulb) && !glowSprite) {
        const attached = attachGlowToMesh(mesh, ledSpec?.glowHex ?? '#ffffff', 0.02);
        glowSprite = attached.sprite;
        glowMaterial = attached.material;
      } else if (isObstacleLed && !glowSprite) {
        const attached = attachGlowToMesh(mesh, '#22c55e', 0.04);
        glowSprite = attached.sprite;
        glowMaterial = attached.material;
      } else if (neoIdx >= 0 && !neoPixelGlows[neoIdx]) {
        neoPixelGlows[neoIdx] = attachGlowToMesh(mesh, '#ffffff', 0.05);
      }

      const cloneMat = (m: THREE.Material): THREE.MeshStandardMaterial => {
        const cloned = m.clone() as THREE.MeshStandardMaterial;
        materials.push(cloned);
        if (isBulb && ledSpec) {
          cloned.color.set(ledSpec.baseHex);
          cloned.emissive.set('#000000');
          cloned.emissiveIntensity = 0;
          bulbMaterials.push({
            mat: cloned,
            baseColor: new THREE.Color(ledSpec.baseHex),
            glowColor: new THREE.Color(ledSpec.glowHex),
            baseOpacity: cloned.opacity,
          });
        } else if (isRgbBulb) {
          cloned.emissive.set('#000000');
          cloned.emissiveIntensity = 0;
          bulbMaterials.push({
            mat: cloned,
            baseColor: cloned.color.clone(),
            glowColor: new THREE.Color('#ffffff'),
            baseOpacity: cloned.opacity,
          });
        } else if (isObstacleLed) {
          cloned.color.set('#22c55e');
          cloned.emissive.set('#22c55e');
          cloned.emissiveIntensity = 0;
          obstacleLedMat = cloned;
        } else if (isLcdScreen) {
          if (typeof document !== 'undefined') {
            lcdCanvas = document.createElement('canvas');
            lcdCanvas.width = 256;
            lcdCanvas.height = 64;
            lcdTexture = new THREE.CanvasTexture(lcdCanvas);
            lcdTexture.flipY = false;
            lcdTexture.colorSpace = THREE.SRGBColorSpace;
            cloned.map = lcdTexture;
          }
          cloned.color.set('#ffffff');
          cloned.emissive.set('#22c55e');
          cloned.emissiveIntensity = 0;
          lcdMat = cloned;
        } else if (neoIdx >= 0) {
          cloned.color.set('#cbd5e1');
          cloned.emissive.set('#000000');
          cloned.emissiveIntensity = 0;
          neoPixelMats[neoIdx] = cloned;
        } else if (kind === 'resistor' && BAND_NAMES.has(cloned.name)) {
          bandMaterials.set(cloned.name, cloned);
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

    if (kind === 'resistor' && resistanceOhms !== undefined) {
      applyResistorBands(bandMaterials, resistanceOhms);
    }

    this.placedGroup.add(obj);

    const pinsMap: Record<string, string> = {};
    for (const [legName, pin] of Object.entries(pinsByName)) {
      pinsMap[legName] = pin.id;
      this.pinRegistry.occupy(pin.id, id);
    }

    const record: PlacedComponentRecord = {
      id,
      kind,
      pins: pinsMap,
      rotationDeg: rotDeg,
      position: center.clone(),
      resistanceOhms,
      ledColor,
      pressed,
      potPosition,
      lightLevel,
      distanceCm,
      obstacleDetected,
      switchPosition,
    };

    const newEntry: PlacedEntry = {
      record,
      object3D: obj,
      materials,
      bulbMaterials,
      bandMaterials,
      bodyMaterials,
      origEmissive,
      buttonCap,
      buttonCapRestY,
      potKnob,
      servoHorn,
      servoCurrentAngle: 0,
      servoTargetAngle: 0,
      obstacleLedMat,
      lcdCanvas,
      lcdTexture,
      lcdMat,
      switchSlider,
      motorShaft,
      motorSpeedNorm: 0,
      neoPixelMats: kind === 'neopixel_8' ? neoPixelMats : undefined,
      neoPixelGlows: kind === 'neopixel_8' ? neoPixelGlows : undefined,
      glowSprite,
      glowMaterial,
    };
    this.entries.set(id, newEntry);

    if (kind === 'lcd1602') {
      this.redrawLcd(newEntry, false, ['                ', '                ']);
    }

    this.eventBus.emitComponentPlaced({
      id,
      kind,
      pins: { ...pinsMap },
      rotationDeg: rotDeg,
      resistanceOhms,
      ledColor,
      pressed,
      potPosition,
      lightLevel,
      distanceCm,
      obstacleDetected,
      switchPosition,
    });

    return true;
  }

  clearAll(): void {
    this.cancelMove();
    this.setMode(null);
    this.selectedId = null;
    for (const entry of this.entries.values()) {
      this.placedGroup.remove(entry.object3D);
      for (const mat of entry.materials) {
        mat.dispose();
      }
      entry.glowMaterial?.dispose();
      entry.lcdTexture?.dispose();
      if (entry.neoPixelGlows) {
        for (const g of entry.neoPixelGlows) g?.material.dispose();
      }
      for (const pinId of Object.values(entry.record.pins)) {
        this.pinRegistry.release(pinId);
      }
      this.eventBus.emitComponentRemoved({
        id: entry.record.id,
        kind: entry.record.kind,
        pins: { ...entry.record.pins },
      });
    }
    this.entries.clear();
  }

  raycastComponent(raycaster: THREE.Raycaster): string | null {
    const targets: THREE.Object3D[] = [];
    for (const entry of this.entries.values()) {
      if (entry.object3D.visible) {
        targets.push(entry.object3D);
      }
    }
    if (targets.length === 0) return null;

    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;
    const compId = hits[0].object.userData?.componentId;
    return typeof compId === 'string' ? compId : null;
  }

  private redrawLcd(entry: PlacedEntry, backlit: boolean, lines: [string, string]): void {
    const key = `${backlit ? 1 : 0}|${lines[0]}|${lines[1]}`;
    if (entry.lcdLastKey === key) return;
    entry.lcdLastKey = key;

    const canvas = entry.lcdCanvas;
    const tex = entry.lcdTexture;
    if (!canvas || !tex) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = backlit ? '#4ade80' : '#1f3a2e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle pixel matrix grid hint
    ctx.fillStyle = backlit ? 'rgba(15, 23, 42, 0.08)' : 'rgba(0, 0, 0, 0.14)';
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 16; col++) {
        ctx.fillRect(col * 15 + 9, row * 28 + 5, 13, 24);
      }
    }

    ctx.fillStyle = backlit ? '#052e16' : 'rgba(148, 163, 184, 0.25)';
    ctx.font = 'bold 19px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    for (let row = 0; row < 2; row++) {
      const text = lines[row] ?? '';
      for (let col = 0; col < 16; col++) {
        const ch = text[col];
        if (!ch || ch === ' ') continue;
        ctx.fillText(ch, col * 15 + 15.5, row * 28 + 18);
      }
    }

    tex.needsUpdate = true;
    if (entry.lcdMat) {
      entry.lcdMat.emissiveIntensity = backlit ? (this.darkTheme ? 0.55 : 0.24) : 0;
    }
  }

  applySimulationState(state: SimulationState): boolean {
    let anyAnimating = false;
    const nowSec = performance.now() * 0.001;
    for (const [id, entry] of this.entries.entries()) {
      if (entry.record.kind === 'led') {
        const ledState = state.leds[id];
        entry.ledState = ledState;
        this.applyLedVisual(entry, nowSec);
        if (ledState?.status === 'OVERHEAT') anyAnimating = true;
      } else if (entry.record.kind === 'rgb_led') {
        const rgbState = state.rgbLeds[id];
        entry.rgbState = rgbState;
        if (this.applyRgbVisual(entry, nowSec)) anyAnimating = true;
      } else if (entry.record.kind === 'servo') {
        const s = state.servos[id];
        const target = s?.powered ? s.angle : 0;
        entry.servoTargetAngle = target;
        if (Math.abs(target - (entry.servoCurrentAngle ?? 0)) > 0.25) {
          anyAnimating = true;
        }
      } else if (entry.record.kind === 'ir_obstacle') {
        const obs = state.irObstacles[id];
        const lit = Boolean(obs?.powered && obs.obstacleDetected);
        if (entry.obstacleLedMat) {
          entry.obstacleLedMat.emissiveIntensity = lit ? (this.darkTheme ? 2.4 : 1.7) : 0;
        }
        if (entry.glowSprite && entry.glowMaterial) {
          entry.glowSprite.visible = lit;
          if (lit) {
            entry.glowMaterial.opacity = this.darkTheme ? 0.72 : 0.45;
            const s = this.darkTheme ? 0.68 : 0.48;
            entry.glowSprite.scale.set(s, s, 1);
          }
        }
      } else if (entry.record.kind === 'lcd1602') {
        const lcd = state.lcds[id];
        const backlit = Boolean(lcd?.powered && lcd.i2cConnected && lcd.backlight);
        const lines: [string, string] = lcd?.i2cConnected
          ? lcd.lines
          : ['                ', '                '];
        this.redrawLcd(entry, backlit, lines);
      } else if (entry.record.kind === 'dc_motor') {
        const m = state.dcMotors[id];
        const speed = m?.spinning ? m.speedNorm : 0;
        entry.motorSpeedNorm = speed;
        if (Math.abs(speed) > 0.01) anyAnimating = true;
      } else if (entry.record.kind === 'neopixel_8') {
        const neo = state.neoPixels[id];
        entry.neoPixelPowered = Boolean(neo?.powered);
        entry.neoPixelPixels = neo?.pixels;
        this.applyNeoPixelVisual(entry);
      }
    }
    return anyAnimating;
  }

  private applyNeoPixelVisual(entry: PlacedEntry): void {
    const mats = entry.neoPixelMats;
    if (!mats) return;
    const powered = Boolean(entry.neoPixelPowered);
    const pixels = entry.neoPixelPixels;
    const boost = this.darkTheme ? 1.45 : 1.0;

    for (let i = 0; i < 8; i++) {
      const m = mats[i];
      const g = entry.neoPixelGlows?.[i];
      const rgb = powered && pixels?.[i] ? pixels[i] : [0, 0, 0];
      const r = rgb[0] / 255;
      const gr = rgb[1] / 255;
      const b = rgb[2] / 255;
      const peak = Math.max(r, gr, b);
      if (m) {
        if (peak > 0.02) {
          m.color.setRGB(0.25 + r * 0.75, 0.25 + gr * 0.75, 0.25 + b * 0.75);
          m.emissive.setRGB(r, gr, b);
          m.emissiveIntensity = (0.65 + peak * 2.1) * boost;
        } else {
          m.color.set('#cbd5e1');
          m.emissive.set('#000000');
          m.emissiveIntensity = 0;
        }
      }
      if (g) {
        if (peak > 0.02) {
          g.sprite.visible = true;
          g.material.color.setRGB(r / peak, gr / peak, b / peak);
          g.material.opacity = Math.min(1, (0.2 + peak * 0.65) * (this.darkTheme ? 1.25 : 0.9));
          const s = (0.6 + peak * 0.85) * (this.darkTheme ? 1.18 : 1.0);
          g.sprite.scale.set(s, s, 1);
        } else {
          g.sprite.visible = false;
        }
      }
    }
  }

  tickLedAnimations(nowSec: number, dt = 0.016): boolean {
    let anyAnimating = false;
    const servoSpeed = 320; // deg/s smooth sweep
    for (const entry of this.entries.values()) {
      if (entry.record.kind === 'led' && entry.ledState?.status === 'OVERHEAT') {
        anyAnimating = true;
        this.applyLedVisual(entry, nowSec);
      } else if (entry.record.kind === 'rgb_led' && entry.rgbState) {
        const ch = entry.rgbState.channels;
        if (ch.r.status === 'OVERHEAT' || ch.g.status === 'OVERHEAT' || ch.b.status === 'OVERHEAT') {
          anyAnimating = true;
          this.applyRgbVisual(entry, nowSec);
        }
      } else if (entry.record.kind === 'servo' && entry.servoHorn) {
        const curr = entry.servoCurrentAngle ?? 0;
        const target = entry.servoTargetAngle ?? 0;
        const diff = target - curr;
        if (Math.abs(diff) > 0.25) {
          const step = Math.sign(diff) * Math.min(Math.abs(diff), servoSpeed * dt);
          const next = curr + step;
          entry.servoCurrentAngle = next;
          entry.servoHorn.rotation.y = THREE.MathUtils.degToRad(next);
          anyAnimating = true;
        }
      } else if (entry.record.kind === 'dc_motor' && entry.motorShaft) {
        const speed = entry.motorSpeedNorm ?? 0;
        if (Math.abs(speed) > 0.01) {
          entry.motorShaft.rotation.y += speed * 14.0 * dt;
          anyAnimating = true;
        }
      }
    }
    return anyAnimating;
  }

  private applyRgbVisual(entry: PlacedEntry, nowSec: number): boolean {
    const st = entry.rgbState;
    if (!st) return false;
    const { r, g, b } = st.channels;
    const norm = (c: LedSimState) =>
      c.status === 'BURNED' || c.status === 'OFF'
        ? 0
        : Math.min(Math.max(c.currentMa / 20, 0), 1);

    const anyOverheat =
      r.status === 'OVERHEAT' || g.status === 'OVERHEAT' || b.status === 'OVERHEAT';
    const allBurned =
      r.status === 'BURNED' && g.status === 'BURNED' && b.status === 'BURNED';

    const cr = norm(r);
    const cg = norm(g);
    const cb = norm(b);
    const peak = Math.max(cr, cg, cb);
    const pulse = anyOverheat ? 0.65 + 0.35 * Math.sin(nowSec * Math.PI * 16) : 1.0;
    const emissiveBoost = this.darkTheme ? 1.35 : 1.0;

    for (const bulb of entry.bulbMaterials) {
      const m = bulb.mat;
      if (allBurned) {
        m.color.copy(LED_BURNED_COLOR);
        m.opacity = 0.95;
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      } else if (cr + cg + cb > 0.01) {
        m.color.setRGB(
          0.35 + cr * 0.65,
          0.35 + cg * 0.65,
          0.35 + cb * 0.65,
        );
        m.opacity = 0.9;
        m.emissive.setRGB(cr, cg, cb);
        m.emissiveIntensity = (0.7 + peak * 1.9) * pulse * emissiveBoost;
      } else {
        m.color.copy(bulb.baseColor);
        m.opacity = bulb.baseOpacity;
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      }
    }

    if (entry.glowSprite && entry.glowMaterial) {
      if (allBurned || cr + cg + cb <= 0.01) {
        entry.glowSprite.visible = false;
      } else {
        const gCurve = Math.pow(peak, 0.72);
        entry.glowSprite.visible = true;
        entry.glowMaterial.color.setRGB(cr / peak, cg / peak, cb / peak);
        entry.glowMaterial.opacity = Math.min(
          1,
          (0.16 + gCurve * 0.66) * pulse * (this.darkTheme ? 1.25 : 0.92),
        );
        const s = (0.75 + gCurve * 1.2) * (this.darkTheme ? 1.18 : 1.0);
        entry.glowSprite.scale.set(s, s, 1);
      }
    }
    return anyOverheat;
  }

  private applyLedVisual(entry: PlacedEntry, nowSec: number): void {
    const st = entry.ledState;
    const emissiveBoost = this.darkTheme ? 1.35 : 1.0;

    for (const bulb of entry.bulbMaterials) {
      const m = bulb.mat;
      if (!st || st.status === 'OFF') {
        m.color.copy(bulb.baseColor);
        m.opacity = bulb.baseOpacity;
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      } else if (st.status === 'NORMAL') {
        const t = Math.min(Math.max((st.currentMa - 1) / 19, 0), 1);
        const gCurve = Math.pow(t, 0.72);
        m.color.copy(bulb.baseColor);
        m.opacity = 0.84 + gCurve * 0.12;
        m.emissive.copy(bulb.glowColor);
        m.emissiveIntensity = (0.35 + gCurve * 2.15) * emissiveBoost;
      } else if (st.status === 'OVERHEAT') {
        const pulse = 0.5 + 0.5 * Math.sin(nowSec * Math.PI * 16);
        m.color.copy(bulb.baseColor);
        m.opacity = 0.96;
        m.emissive.copy(LED_OVERHEAT_COLOR);
        m.emissiveIntensity = (1.3 + pulse * 2.2) * emissiveBoost;
      } else if (st.status === 'BURNED') {
        m.color.copy(LED_BURNED_COLOR);
        m.opacity = 0.95;
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      }
    }

    if (entry.glowSprite && entry.glowMaterial) {
      if (!st || st.status === 'OFF' || st.status === 'BURNED') {
        entry.glowSprite.visible = false;
      } else if (st.status === 'NORMAL') {
        const t = Math.min(Math.max((st.currentMa - 1) / 19, 0), 1);
        const gCurve = Math.pow(t, 0.72);
        const glowColor = entry.bulbMaterials[0]?.glowColor;
        if (glowColor) entry.glowMaterial.color.copy(glowColor);
        entry.glowSprite.visible = true;
        entry.glowMaterial.opacity = Math.min(
          1,
          (0.14 + gCurve * 0.62) * (this.darkTheme ? 1.28 : 0.92),
        );
        const s = (0.65 + gCurve * 1.15) * (this.darkTheme ? 1.18 : 1.0);
        entry.glowSprite.scale.set(s, s, 1);
      } else if (st.status === 'OVERHEAT') {
        const pulse = 0.5 + 0.5 * Math.sin(nowSec * Math.PI * 16);
        entry.glowMaterial.color.copy(LED_OVERHEAT_COLOR);
        entry.glowSprite.visible = true;
        entry.glowMaterial.opacity = Math.min(
          1,
          (0.65 + pulse * 0.35) * (this.darkTheme ? 1.15 : 0.95),
        );
        const s = (1.6 + pulse * 0.55) * (this.darkTheme ? 1.14 : 1.0);
        entry.glowSprite.scale.set(s, s, 1);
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

    for (const mat of curr.bodyMaterials) {
      if (mat.emissive) {
        mat.emissive.copy(SELECT_EMISSIVE);
        mat.emissiveIntensity = 0.48;
      }
    }
  }

  deleteSelected(): boolean {
    if (!this.selectedId) return false;
    return this.deleteComponent(this.selectedId);
  }

  deleteComponent(id: string): boolean {
    if (this.movingState?.id === id) {
      this.cancelMove();
    }
    const entry = this.entries.get(id);
    if (!entry) return false;

    this.placedGroup.remove(entry.object3D);
    for (const mat of entry.materials) {
      mat.dispose();
    }
    entry.glowMaterial?.dispose();
    entry.lcdTexture?.dispose();
    if (entry.neoPixelGlows) {
      for (const g of entry.neoPixelGlows) g?.material.dispose();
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
    this.previewBandMaterials.clear();
    this.previewBulbMaterials = [];
  }

  dispose(): void {
    this.movingState = null;
    this.clearPreview();
    for (const entry of this.entries.values()) {
      for (const mat of entry.materials) mat.dispose();
      entry.glowMaterial?.dispose();
      entry.lcdTexture?.dispose();
      if (entry.neoPixelGlows) {
        for (const g of entry.neoPixelGlows) g?.material.dispose();
      }
    }
    this.entries.clear();
  }
}
