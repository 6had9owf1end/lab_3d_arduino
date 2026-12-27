import type { SimulationState } from '../physics/types';
import type {
  AnalogWriteEvent,
  ComponentPlacedEvent,
  ComponentRemovedEvent,
  ComponentUpdatedEvent,
  DigitalPinModeEvent,
  DigitalPinsResetEvent,
  DigitalWriteEvent,
  SerialOutputEvent,
  ToneEvent,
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
  private digitalPinModeListeners = new Set<Listener<DigitalPinModeEvent>>();
  private digitalWriteListeners = new Set<Listener<DigitalWriteEvent>>();
  private digitalPinsResetListeners = new Set<Listener<DigitalPinsResetEvent>>();
  private analogWriteListeners = new Set<Listener<AnalogWriteEvent>>();
  private toneChangeListeners = new Set<Listener<ToneEvent>>();
  private serialOutputListeners = new Set<Listener<SerialOutputEvent>>();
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

  onDigitalPinMode(cb: Listener<DigitalPinModeEvent>): () => void {
    this.digitalPinModeListeners.add(cb);
    return () => this.digitalPinModeListeners.delete(cb);
  }

  emitDigitalPinMode(payload: DigitalPinModeEvent): void {
    for (const cb of this.digitalPinModeListeners) {
      cb(payload);
    }
  }

  onDigitalWrite(cb: Listener<DigitalWriteEvent>): () => void {
    this.digitalWriteListeners.add(cb);
    return () => this.digitalWriteListeners.delete(cb);
  }

  emitDigitalWrite(payload: DigitalWriteEvent): void {
    for (const cb of this.digitalWriteListeners) {
      cb(payload);
    }
  }

  onDigitalPinsReset(cb: Listener<DigitalPinsResetEvent>): () => void {
    this.digitalPinsResetListeners.add(cb);
    return () => this.digitalPinsResetListeners.delete(cb);
  }

  emitDigitalPinsReset(payload: DigitalPinsResetEvent): void {
    for (const cb of this.digitalPinsResetListeners) {
      cb(payload);
    }
  }

  onAnalogWrite(cb: Listener<AnalogWriteEvent>): () => void {
    this.analogWriteListeners.add(cb);
    return () => this.analogWriteListeners.delete(cb);
  }

  emitAnalogWrite(payload: AnalogWriteEvent): void {
    for (const cb of this.analogWriteListeners) {
      cb(payload);
    }
  }

  onToneChange(cb: Listener<ToneEvent>): () => void {
    this.toneChangeListeners.add(cb);
    return () => this.toneChangeListeners.delete(cb);
  }

  emitToneChange(payload: ToneEvent): void {
    for (const cb of this.toneChangeListeners) {
      cb(payload);
    }
  }

  onSerialOutput(cb: Listener<SerialOutputEvent>): () => void {
    this.serialOutputListeners.add(cb);
    return () => this.serialOutputListeners.delete(cb);
  }

  emitSerialOutput(payload: SerialOutputEvent): void {
    for (const cb of this.serialOutputListeners) {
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
