import type { SimulationState } from '../physics/types';
import type {
  ComponentPlacedEvent,
  ComponentRemovedEvent,
  ComponentUpdatedEvent,
  WireConnectedEvent,
  WireRemovedEvent,
} from './types';

type Listener<T> = (payload: T) => void;

/**
 * Decoupled event bus separating 3D scene interactions from future headless
 * circuit physics simulation.
 */
export class EventBus {
  private componentPlacedListeners = new Set<Listener<ComponentPlacedEvent>>();
  private componentUpdatedListeners = new Set<Listener<ComponentUpdatedEvent>>();
  private componentRemovedListeners = new Set<Listener<ComponentRemovedEvent>>();
  private wireConnectedListeners = new Set<Listener<WireConnectedEvent>>();
  private wireRemovedListeners = new Set<Listener<WireRemovedEvent>>();
  private simulationStateListeners = new Set<Listener<SimulationState>>();

  onComponentPlaced(cb: Listener<ComponentPlacedEvent>): () => void {
    this.componentPlacedListeners.add(cb);
    return () => this.componentPlacedListeners.delete(cb);
  }

  emitComponentPlaced(payload: ComponentPlacedEvent): void {
    for (const cb of this.componentPlacedListeners) {
      cb(payload);
    }
  }

  onComponentUpdated(cb: Listener<ComponentUpdatedEvent>): () => void {
    this.componentUpdatedListeners.add(cb);
    return () => this.componentUpdatedListeners.delete(cb);
  }

  emitComponentUpdated(payload: ComponentUpdatedEvent): void {
    for (const cb of this.componentUpdatedListeners) {
      cb(payload);
    }
  }

  onComponentRemoved(cb: Listener<ComponentRemovedEvent>): () => void {
    this.componentRemovedListeners.add(cb);
    return () => this.componentRemovedListeners.delete(cb);
  }

  emitComponentRemoved(payload: ComponentRemovedEvent): void {
    for (const cb of this.componentRemovedListeners) {
      cb(payload);
    }
  }

  onWireConnected(cb: Listener<WireConnectedEvent>): () => void {
    this.wireConnectedListeners.add(cb);
    return () => this.wireConnectedListeners.delete(cb);
  }

  emitWireConnected(payload: WireConnectedEvent): void {
    for (const cb of this.wireConnectedListeners) {
      cb(payload);
    }
  }

  onWireRemoved(cb: Listener<WireRemovedEvent>): () => void {
    this.wireRemovedListeners.add(cb);
    return () => this.wireRemovedListeners.delete(cb);
  }

  emitWireRemoved(payload: WireRemovedEvent): void {
    for (const cb of this.wireRemovedListeners) {
      cb(payload);
    }
  }

  onSimulationStateChanged(cb: Listener<SimulationState>): () => void {
    this.simulationStateListeners.add(cb);
    return () => this.simulationStateListeners.delete(cb);
  }

  emitSimulationStateChanged(payload: SimulationState): void {
    for (const cb of this.simulationStateListeners) {
      cb(payload);
    }
  }
}
