import * as THREE from 'three';
import type { BoardType, HoleType, PinRecord } from './types';

function formatDisplayName(id: string): string {
  if (id.startsWith('pin_GND_')) {
    return 'GND';
  }
  if (id.startsWith('pin_')) {
    return id.slice(4);
  }
  if (id.startsWith('hole_')) {
    return id.slice(5);
  }
  const railMatch = /^rail_(TP|TN|BP|BN)_(\d+)$/.exec(id);
  if (railMatch) {
    const [, code, idx] = railMatch;
    if (code === 'TP') return `+${idx} (верх)`;
    if (code === 'TN') return `-${idx} (верх)`;
    if (code === 'BP') return `+${idx} (низ)`;
    if (code === 'BN') return `-${idx} (низ)`;
  }
  return id;
}

function classifyHole(id: string, boardType: BoardType): HoleType {
  if (boardType === 'arduino' || id.startsWith('pin_')) {
    return 'arduino_pin';
  }
  if (id.startsWith('rail_')) {
    return 'power_rail';
  }
  return 'terminal';
}

export class PinRegistry {
  private readonly pinsById = new Map<string, PinRecord>();
  private readonly pinsByIndex: PinRecord[] = [];
  private readonly breadboardPins: PinRecord[] = [];
  private readonly netToPins = new Map<string, PinRecord[]>();

  registerFromObject(root: THREE.Object3D, boardType: BoardType): number {
    root.updateMatrixWorld(true);
    let added = 0;

    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) return;
      const name = obj.name;
      if (
        !name.startsWith('hole_') &&
        !name.startsWith('rail_') &&
        !name.startsWith('pin_')
      ) {
        return;
      }
      if (this.pinsById.has(name)) return;

      const worldPos = new THREE.Vector3();
      obj.getWorldPosition(worldPos);

      const extras = (obj.userData ?? {}) as Record<string, unknown>;
      const holeType = classifyHole(name, boardType);

      let net: string | undefined;
      if (typeof extras.net === 'string') {
        net = extras.net;
      } else if (holeType === 'terminal') {
        const m = /^hole_([A-J])(\d+)$/.exec(name);
        if (m) {
          const half = 'ABCDE'.includes(m[1]) ? 'top' : 'bot';
          net = `col_${m[2]}_${half}`;
        }
      } else if (holeType === 'power_rail') {
        const m = /^(rail_(?:TP|TN|BP|BN))_\d+$/.exec(name);
        if (m) net = m[1];
      }

      const record: PinRecord = {
        id: name,
        displayName: formatDisplayName(name),
        worldPos,
        boardType,
        occupied: false,
        instanceIndex: this.pinsByIndex.length,
        net,
        holeType,
        row: typeof extras.row === 'string' ? extras.row : undefined,
        col: typeof extras.col === 'number' ? extras.col : undefined,
        rail: typeof extras.rail === 'string' ? extras.rail : undefined,
        polarity: typeof extras.polarity === 'string' ? extras.polarity : undefined,
      };

      this.pinsById.set(record.id, record);
      this.pinsByIndex.push(record);
      if (boardType === 'breadboard') {
        this.breadboardPins.push(record);
      }
      if (net) {
        let group = this.netToPins.get(net);
        if (!group) {
          group = [];
          this.netToPins.set(net, group);
        }
        group.push(record);
      }
      added++;
    });

    return added;
  }

  getAll(): readonly PinRecord[] {
    return this.pinsByIndex;
  }

  getBreadboardPins(): readonly PinRecord[] {
    return this.breadboardPins;
  }

  getById(id: string): PinRecord | undefined {
    return this.pinsById.get(id);
  }

  getByIndex(index: number): PinRecord | undefined {
    return this.pinsByIndex[index];
  }

  /** Returns other holes connected electrically to the same half-column or power rail. */
  getNetPeers(pinId: string): PinRecord[] {
    const pin = this.pinsById.get(pinId);
    if (!pin || !pin.net) return [];
    const group = this.netToPins.get(pin.net);
    if (!group) return [];
    return group.filter((p) => p.id !== pin.id);
  }

  isOccupied(pinId: string): boolean {
    return this.pinsById.get(pinId)?.occupied ?? false;
  }

  occupy(pinId: string, ownerId: string): void {
    const pin = this.pinsById.get(pinId);
    if (!pin) return;
    pin.occupied = true;
    pin.occupiedBy = ownerId;
  }

  release(pinId: string): void {
    const pin = this.pinsById.get(pinId);
    if (!pin) return;
    pin.occupied = false;
    pin.occupiedBy = undefined;
  }

  findBreadboardPinNear(worldPos: THREE.Vector3, tolerance = 0.045): PinRecord | null {
    const tolSq = tolerance * tolerance;
    let best: PinRecord | null = null;
    let bestDistSq = tolSq;

    for (const pin of this.breadboardPins) {
      const dx = pin.worldPos.x - worldPos.x;
      const dz = pin.worldPos.z - worldPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = pin;
      }
    }
    return best;
  }

  getBreadboardTopY(): number {
    return this.breadboardPins[0]?.worldPos.y ?? 0.85;
  }
}
