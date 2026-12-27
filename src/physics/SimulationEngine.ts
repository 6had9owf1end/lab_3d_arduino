import type { EventBus } from '../core/EventBus';
import { BURN_THRESHOLD_MA, solveCircuit } from './MnaSolver';
import type {
  BurnedEventInfo,
  PhysicsComponent,
  PhysicsWire,
  SimulationState,
} from './types';

const BURN_DELAY_MS = 600;

/**
 * Stateful headless simulation engine listening to EventBus events, running
 * MnaSolver, managing 0.6s LED burnout timers, and emitting SimulationState.
 * Pure TypeScript — zero Three.js imports.
 */
export class SimulationEngine {
  private running = false;
  private d13High = false;
  private readonly components = new Map<string, PhysicsComponent>();
  private readonly wires = new Map<string, PhysicsWire>();
  private readonly burnedIds = new Set<string>();
  private readonly burnedPeakMa = new Map<string, number>();
  private readonly burnTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pendingBurnMa = new Map<string, number>();

  private burnEventSeq = 0;
  private latestBurned: BurnedEventInfo | undefined;
  private lastState: SimulationState;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(private readonly eventBus: EventBus) {
    this.lastState = this.createEmptyState();

    this.unsubscribers.push(
      eventBus.onComponentPlaced((e) => {
        this.components.set(e.id, {
          id: e.id,
          kind: e.kind,
          pins: { ...e.pins },
        });
        this.recalculate();
      }),
      eventBus.onComponentRemoved((e) => {
        this.cancelBurnTimer(e.id);
        this.components.delete(e.id);
        this.burnedIds.delete(e.id);
        this.burnedPeakMa.delete(e.id);
        this.recalculate();
      }),
      eventBus.onWireConnected((e) => {
        this.wires.set(e.id, {
          id: e.id,
          fromPinId: e.fromPinId,
          toPinId: e.toPinId,
        });
        this.recalculate();
      }),
      eventBus.onWireRemoved((e) => {
        this.wires.delete(e.id);
        this.recalculate();
      }),
    );
  }

  private createEmptyState(): SimulationState {
    return {
      running: false,
      d13High: false,
      shortCircuit: false,
      arduinoLedOn: false,
      arduinoLedL: false,
      leds: {},
      resistors: {},
      hasBurnedComponents: false,
    };
  }

  getState(): SimulationState {
    return this.lastState;
  }

  setRunning(running: boolean): void {
    if (this.running === running) return;
    this.running = running;
    if (!running) {
      this.clearAllBurnTimers();
    }
    this.recalculate();
  }

  toggleRunning(): void {
    this.setRunning(!this.running);
  }

  setD13High(high: boolean): void {
    if (this.d13High === high) return;
    this.d13High = high;
    this.recalculate();
  }

  toggleD13(): void {
    this.setD13High(!this.d13High);
  }

  repairBurnedComponents(): void {
    this.clearAllBurnTimers();
    this.burnedIds.clear();
    this.burnedPeakMa.clear();
    this.latestBurned = undefined;
    this.recalculate();
  }

  private cancelBurnTimer(id: string): void {
    const timer = this.burnTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.burnTimers.delete(id);
    }
    this.pendingBurnMa.delete(id);
  }

  private clearAllBurnTimers(): void {
    for (const timer of this.burnTimers.values()) {
      clearTimeout(timer);
    }
    this.burnTimers.clear();
    this.pendingBurnMa.clear();
  }

  recalculate(): void {
    const result = solveCircuit({
      powered: this.running,
      d13High: this.d13High,
      components: Array.from(this.components.values()),
      wires: Array.from(this.wires.values()),
      burnedIds: this.burnedIds,
    });

    // Manage 0.6s overcurrent burnout timers
    if (!this.running || result.shortCircuit) {
      this.clearAllBurnTimers();
    } else {
      for (const [id, led] of Object.entries(result.leds)) {
        if (led.status === 'BURNED') {
          this.cancelBurnTimer(id);
          led.burnedCurrentMa = this.burnedPeakMa.get(id);
          continue;
        }

        if (led.currentMa > BURN_THRESHOLD_MA) {
          this.pendingBurnMa.set(id, led.currentMa);
          if (!this.burnTimers.has(id)) {
            const timer = setTimeout(() => {
              this.burnTimers.delete(id);
              const peakMa = this.pendingBurnMa.get(id) ?? led.currentMa;
              this.pendingBurnMa.delete(id);
              if (!this.running || !this.components.has(id)) return;

              this.burnedIds.add(id);
              this.burnedPeakMa.set(id, peakMa);
              this.burnEventSeq++;
              this.latestBurned = {
                id,
                currentMa: peakMa,
                eventSeq: this.burnEventSeq,
              };
              this.recalculate();
            }, BURN_DELAY_MS);
            this.burnTimers.set(id, timer);
          }
        } else {
          this.cancelBurnTimer(id);
        }
      }
    }

    const poweredOk = this.running && !result.shortCircuit;
    const state: SimulationState = {
      running: this.running,
      d13High: this.d13High,
      shortCircuit: result.shortCircuit,
      shortCircuitMessage: result.shortCircuitMessage,
      arduinoLedOn: poweredOk,
      arduinoLedL: poweredOk && this.d13High,
      leds: result.leds,
      resistors: result.resistors,
      hasBurnedComponents: this.burnedIds.size > 0,
      latestBurned: this.latestBurned,
    };

    this.lastState = state;
    this.eventBus.emitSimulationStateChanged(state);
  }

  dispose(): void {
    this.clearAllBurnTimers();
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
  }
}
