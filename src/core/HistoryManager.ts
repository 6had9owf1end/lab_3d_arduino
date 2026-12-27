import type { WorkbenchSnapshot } from './types';

function cloneSnapshot(snapshot: WorkbenchSnapshot): WorkbenchSnapshot {
  return {
    components: snapshot.components.map((c) => ({
      ...c,
      pins: { ...c.pins },
    })),
    wires: snapshot.wires.map((w) => ({ ...w })),
  };
}

function createEmptySnapshot(): WorkbenchSnapshot {
  return { components: [], wires: [] };
}

/**
 * Pure headless Undo / Redo snapshot stack for workbench edits.
 * Zero Three.js imports.
 */
export class HistoryManager {
  private past: WorkbenchSnapshot[] = [];
  private present: WorkbenchSnapshot = createEmptySnapshot();
  private presentKey = JSON.stringify(this.present);
  private future: WorkbenchSnapshot[] = [];
  private readonly listeners = new Set<(canUndo: boolean, canRedo: boolean) => void>();

  constructor(private readonly maxSteps = 40) {}

  onChange(cb: (canUndo: boolean, canRedo: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    const u = this.canUndo();
    const r = this.canRedo();
    for (const cb of this.listeners) cb(u, r);
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  getPresent(): WorkbenchSnapshot {
    return cloneSnapshot(this.present);
  }

  reset(snapshot: WorkbenchSnapshot): void {
    this.past = [];
    this.future = [];
    this.present = cloneSnapshot(snapshot);
    this.presentKey = JSON.stringify(this.present);
    this.emit();
  }

  push(snapshot: WorkbenchSnapshot): boolean {
    const next = cloneSnapshot(snapshot);
    const nextKey = JSON.stringify(next);
    if (nextKey === this.presentKey) return false;

    this.past.push(this.present);
    if (this.past.length > this.maxSteps) {
      this.past.shift();
    }
    this.present = next;
    this.presentKey = nextKey;
    this.future = [];
    this.emit();
    return true;
  }

  undo(): WorkbenchSnapshot | null {
    if (this.past.length === 0) return null;
    this.future.push(this.present);
    this.present = this.past.pop()!;
    this.presentKey = JSON.stringify(this.present);
    this.emit();
    return cloneSnapshot(this.present);
  }

  redo(): WorkbenchSnapshot | null {
    if (this.future.length === 0) return null;
    this.past.push(this.present);
    this.present = this.future.pop()!;
    this.presentKey = JSON.stringify(this.present);
    this.emit();
    return cloneSnapshot(this.present);
  }
}
