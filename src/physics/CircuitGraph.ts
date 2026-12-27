import type { PhysicsComponent, PhysicsWire } from './types';

/**
 * Disjoint Set Union (Union-Find) graph grouping breadboard holes, Arduino pins,
 * and user wires into electrical Nets. Pure TypeScript — zero Three.js imports.
 */
export class CircuitGraph {
  private readonly parent = new Map<string, string>();
  private readonly rank = new Map<string, number>();

  constructor() {
    this.initBreadboard400();
  }

  ensureNode(pinId: string): void {
    if (!this.parent.has(pinId)) {
      this.parent.set(pinId, pinId);
      this.rank.set(pinId, 0);
    }
  }

  find(pinId: string): string {
    this.ensureNode(pinId);
    let root = pinId;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    // Path compression
    let curr = pinId;
    while (curr !== root) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA === rootB) return;

    const rankA = this.rank.get(rootA) ?? 0;
    const rankB = this.rank.get(rootB) ?? 0;
    if (rankA < rankB) {
      this.parent.set(rootA, rootB);
    } else if (rankA > rankB) {
      this.parent.set(rootB, rootA);
    } else {
      this.parent.set(rootB, rootA);
      this.rank.set(rootA, rankA + 1);
    }
  }

  areConnected(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }

  getNetId(pinId: string): string {
    return this.find(pinId);
  }

  addWire(fromPinId: string, toPinId: string): void {
    this.union(fromPinId, toPinId);
  }

  /** Pre-connects hidden internal buses of breadboard_400 and Arduino GND pins. */
  initBreadboard400(): void {
    // 30 columns × 2 half-columns (A-E and F-J, 5 holes each)
    for (let col = 1; col <= 30; col++) {
      const topFirst = `hole_A${col}`;
      for (const row of ['B', 'C', 'D', 'E']) {
        this.union(topFirst, `hole_${row}${col}`);
      }
      const botFirst = `hole_F${col}`;
      for (const row of ['G', 'H', 'I', 'J']) {
        this.union(botFirst, `hole_${row}${col}`);
      }
    }

    // 4 power rails (25 holes each)
    for (const rail of ['rail_TP', 'rail_TN', 'rail_BP', 'rail_BN']) {
      const first = `${rail}_1`;
      for (let idx = 2; idx <= 25; idx++) {
        this.union(first, `${rail}_${idx}`);
      }
    }

    // Arduino internal ground pins share a single GND reference net
    this.union('pin_GND_1', 'pin_GND_2');
    this.union('pin_GND_1', 'pin_GND_3');
  }

  static build(
    wires: readonly PhysicsWire[],
    components: readonly PhysicsComponent[] = [],
  ): CircuitGraph {
    const graph = new CircuitGraph();
    for (const comp of components) {
      if (comp.kind === 'button') {
        const l1a = comp.pins.leg_1a;
        const l1b = comp.pins.leg_1b;
        const l2a = comp.pins.leg_2a;
        const l2b = comp.pins.leg_2b;
        if (l1a && l1b) graph.union(l1a, l1b);
        if (l2a && l2b) graph.union(l2a, l2b);
      }
    }
    for (const wire of wires) {
      graph.addWire(wire.fromPinId, wire.toPinId);
    }
    return graph;
  }
}
