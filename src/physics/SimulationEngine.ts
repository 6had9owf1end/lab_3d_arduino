import type { EventBus } from '../core/EventBus';
import { BURN_THRESHOLD_MA, solveCircuit } from './MnaSolver';
import type {
  BurnedEventInfo,
  DigitalPinMode,
  PhysicsComponent,
  PhysicsWire,
  SimulationState,
} from './types';

const BURN_DELAY_MS = 600;

function createInitialPinModes(allInput = false): Record<string, DigitalPinMode> {
  const modes: Record<string, DigitalPinMode> = {};
  for (let i = 0; i <= 13; i++) {
    modes[`pin_D${i}`] = i === 13 && !allInput ? 'OUTPUT' : 'INPUT';
  }
  return modes;
}

function createInitialDigitalStates(): Record<string, boolean> {
  const states: Record<string, boolean> = {};
  for (let i = 0; i <= 13; i++) {
    states[`pin_D${i}`] = false;
  }
  return states;
}

/**
 * Stateful headless simulation engine listening to EventBus events, running
 * MnaSolver, managing 0.6s LED burnout timers, and emitting SimulationState.
 * Pure TypeScript — zero Three.js imports.
 */
export class SimulationEngine {
  private running = false;
  private d13High = false;
  private pinModes: Record<string, DigitalPinMode> = createInitialPinModes(false);
  private digitalStates: Record<string, boolean> = createInitialDigitalStates();
  private analogVoltages: Record<string, number> = {};
  private toneFrequencies: Record<string, number> = {};
  private servoAngles: Record<string, number> = {};
  private lcdBacklight = false;
  private lcdLines: [string, string] = ['                ', '                '];
  private lcdCol = 0;
  private lcdRow = 0;
  private neoPixelBuffers: Record<string, Array<[number, number, number]>> = {};
  private batchDepth = 0;
  private batchDirty = false;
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
          resistanceOhms: e.resistanceOhms,
          ledColor: e.ledColor,
          pressed: e.pressed,
          potPosition: e.potPosition,
          lightLevel: e.lightLevel,
          distanceCm: e.distanceCm,
          obstacleDetected: e.obstacleDetected,
          switchPosition: e.switchPosition,
        });
        this.recalculate();
      }),
      eventBus.onComponentUpdated((e) => {
        const comp = this.components.get(e.id);
        if (!comp) return;
        if (e.pins !== undefined) comp.pins = { ...e.pins };
        if (e.resistanceOhms !== undefined) comp.resistanceOhms = e.resistanceOhms;
        if (e.ledColor !== undefined) comp.ledColor = e.ledColor;
        if (e.pressed !== undefined) comp.pressed = e.pressed;
        if (e.potPosition !== undefined) comp.potPosition = e.potPosition;
        if (e.lightLevel !== undefined) comp.lightLevel = e.lightLevel;
        if (e.distanceCm !== undefined) comp.distanceCm = e.distanceCm;
        if (e.obstacleDetected !== undefined) comp.obstacleDetected = e.obstacleDetected;
        if (e.switchPosition !== undefined) comp.switchPosition = e.switchPosition;
        this.recalculate();
      }),
      eventBus.onComponentRemoved((e) => {
        this.cancelBurnTimer(e.id);
        for (const ch of ['r', 'g', 'b']) {
          const k = `${e.id}:${ch}`;
          this.cancelBurnTimer(k);
          this.burnedIds.delete(k);
          this.burnedPeakMa.delete(k);
        }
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
      eventBus.onDigitalPinMode((e) => {
        const hadAnalog = e.pinId in this.analogVoltages;
        const hadTone = e.pinId in this.toneFrequencies;
        if (this.pinModes[e.pinId] === e.mode && !hadAnalog && !hadTone) return;
        this.pinModes[e.pinId] = e.mode;
        if (e.mode !== 'OUTPUT') {
          delete this.analogVoltages[e.pinId];
          delete this.toneFrequencies[e.pinId];
        }
        this.syncD13Flag();
        this.recalculate();
      }),
      eventBus.onDigitalWrite((e) => {
        const hadAnalog = e.pinId in this.analogVoltages;
        if (this.digitalStates[e.pinId] === e.high && !hadAnalog) return;
        delete this.analogVoltages[e.pinId];
        this.digitalStates[e.pinId] = e.high;
        this.syncD13Flag();
        this.recalculate();
      }),
      eventBus.onAnalogWrite((e) => {
        this.pinModes[e.pinId] = 'OUTPUT';
        this.analogVoltages[e.pinId] = e.voltage;
        this.digitalStates[e.pinId] = e.value > 0;
        this.syncD13Flag();
        this.recalculate();
      }),
      eventBus.onToneChange((e) => {
        if (e.frequency === null) {
          if (!(e.pinId in this.toneFrequencies)) return;
          delete this.toneFrequencies[e.pinId];
        } else {
          if (this.toneFrequencies[e.pinId] === e.frequency) return;
          this.toneFrequencies[e.pinId] = e.frequency;
        }
        this.recalculate();
      }),
      eventBus.onDigitalPinsReset((e) => {
        this.resetDigitalPins(Boolean(e.allInput));
        this.recalculate();
      }),
      eventBus.onServoWrite((e) => {
        const clamped = Math.min(Math.max(e.angle, 0), 180);
        if (this.servoAngles[e.pinId] === clamped) return;
        this.servoAngles[e.pinId] = clamped;
        this.recalculate();
      }),
      eventBus.onLcdCommand((e) => {
        if (e.type === 'init') {
          this.lcdLines = ['                ', '                '];
          this.lcdCol = 0;
          this.lcdRow = 0;
        } else if (e.type === 'backlight') {
          this.lcdBacklight = e.on;
        } else if (e.type === 'clear') {
          this.lcdLines = ['                ', '                '];
          this.lcdCol = 0;
          this.lcdRow = 0;
        } else if (e.type === 'setCursor') {
          this.lcdRow = e.row === 1 ? 1 : 0;
          this.lcdCol = Math.min(Math.max(Math.trunc(e.col), 0), 15);
        } else if (e.type === 'print') {
          const lineChars = this.lcdLines[this.lcdRow].split('');
          for (let i = 0; i < e.text.length && this.lcdCol < 16; i++) {
            lineChars[this.lcdCol++] = e.text[i];
          }
          this.lcdLines[this.lcdRow] = lineChars.join('');
        }
        this.recalculate();
      }),
      eventBus.onNeoPixelUpdate((e) => {
        this.neoPixelBuffers[e.pinId] = e.pixels.map((p) => [p[0], p[1], p[2]]);
        this.recalculate();
      }),
    );
  }

  private syncD13Flag(): void {
    this.d13High = this.pinModes.pin_D13 === 'OUTPUT' && Boolean(this.digitalStates.pin_D13);
  }

  private resetDigitalPins(allInput = false): void {
    this.pinModes = createInitialPinModes(allInput);
    this.digitalStates = createInitialDigitalStates();
    this.analogVoltages = {};
    this.toneFrequencies = {};
    this.servoAngles = {};
    this.lcdBacklight = false;
    this.lcdLines = ['                ', '                '];
    this.lcdCol = 0;
    this.lcdRow = 0;
    this.neoPixelBuffers = {};
    this.d13High = false;
  }

  setBatchMode(active: boolean): void {
    if (active) {
      this.batchDepth++;
      return;
    }
    if (this.batchDepth > 0) {
      this.batchDepth--;
    }
    if (this.batchDepth === 0 && this.batchDirty) {
      this.batchDirty = false;
      this.recalculate();
    }
  }

  private createEmptyState(): SimulationState {
    return {
      running: false,
      d13High: false,
      pinModes: { ...this.pinModes },
      digitalStates: { ...this.digitalStates },
      pinVoltages: {},
      wireCurrentsMa: {},
      shortCircuit: false,
      arduinoLedOn: false,
      arduinoLedL: false,
      leds: {},
      resistors: {},
      buttons: {},
      buzzers: {},
      potentiometers: {},
      ldrs: {},
      rgbLeds: {},
      servos: {},
      hcsr04s: {},
      irReceivers: {},
      irObstacles: {},
      lcds: {},
      batteries: {},
      slideSwitches: {},
      dcMotors: {},
      transistors: {},
      neoPixels: {},
      hasBurnedComponents: false,
    };
  }

  getState(): SimulationState {
    return this.lastState;
  }

  getCircuitSnapshot(): {
    components: readonly PhysicsComponent[];
    wires: readonly PhysicsWire[];
    burnedIds: ReadonlySet<string>;
  } {
    return {
      components: Array.from(this.components.values()),
      wires: Array.from(this.wires.values()),
      burnedIds: new Set(this.burnedIds),
    };
  }

  resetAll(keepRunning = false): void {
    this.clearAllBurnTimers();
    this.components.clear();
    this.wires.clear();
    this.burnedIds.clear();
    this.burnedPeakMa.clear();
    this.latestBurned = undefined;
    this.resetDigitalPins(false);
    this.running = keepRunning;
    this.recalculate();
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
    const hadAnalog = 'pin_D13' in this.analogVoltages;
    const changed =
      this.pinModes.pin_D13 !== 'OUTPUT' ||
      this.digitalStates.pin_D13 !== high ||
      this.d13High !== high ||
      hadAnalog;
    if (!changed) return;
    delete this.analogVoltages.pin_D13;
    this.pinModes.pin_D13 = 'OUTPUT';
    this.digitalStates.pin_D13 = high;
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
    if (this.batchDepth > 0) {
      this.batchDirty = true;
      return;
    }
    const result = solveCircuit({
      powered: this.running,
      d13High: this.d13High,
      pinModes: this.pinModes,
      digitalStates: this.digitalStates,
      analogVoltages: this.analogVoltages,
      toneFrequencies: this.toneFrequencies,
      servoAngles: this.servoAngles,
      lcdState: { backlight: this.lcdBacklight, lines: [this.lcdLines[0], this.lcdLines[1]] },
      neoPixelBuffers: this.neoPixelBuffers,
      components: Array.from(this.components.values()),
      wires: Array.from(this.wires.values()),
      burnedIds: this.burnedIds,
    });

    // Manage 0.6s overcurrent burnout timers for single LEDs and RGB LED channels
    const trackBurn = (
      timerKey: string,
      compId: string,
      led: { status: string; currentMa: number; burnedCurrentMa?: number },
    ) => {
      if (led.status === 'BURNED') {
        this.cancelBurnTimer(timerKey);
        led.burnedCurrentMa = this.burnedPeakMa.get(timerKey);
        return;
      }
      if (led.currentMa > BURN_THRESHOLD_MA) {
        this.pendingBurnMa.set(timerKey, led.currentMa);
        if (!this.burnTimers.has(timerKey)) {
          const timer = setTimeout(() => {
            this.burnTimers.delete(timerKey);
            const peakMa = this.pendingBurnMa.get(timerKey) ?? led.currentMa;
            this.pendingBurnMa.delete(timerKey);
            if (!this.running || !this.components.has(compId)) return;

            this.burnedIds.add(timerKey);
            this.burnedPeakMa.set(timerKey, peakMa);
            this.burnEventSeq++;
            this.latestBurned = {
              id: compId,
              currentMa: peakMa,
              eventSeq: this.burnEventSeq,
            };
            this.recalculate();
          }, BURN_DELAY_MS);
          this.burnTimers.set(timerKey, timer);
        }
      } else {
        this.cancelBurnTimer(timerKey);
      }
    };

    if (!this.running || result.shortCircuit) {
      this.clearAllBurnTimers();
    } else {
      for (const [id, led] of Object.entries(result.leds)) {
        trackBurn(id, id, led);
      }
      for (const [id, rgb] of Object.entries(result.rgbLeds)) {
        trackBurn(`${id}:r`, id, rgb.channels.r);
        trackBurn(`${id}:g`, id, rgb.channels.g);
        trackBurn(`${id}:b`, id, rgb.channels.b);
      }
    }

    const poweredOk = this.running && !result.shortCircuit;
    const state: SimulationState = {
      running: this.running,
      d13High: this.d13High,
      pinModes: { ...this.pinModes },
      digitalStates: { ...this.digitalStates },
      pinVoltages: { ...result.pinVoltages },
      wireCurrentsMa: { ...result.wireCurrentsMa },
      shortCircuit: result.shortCircuit,
      shortCircuitMessage: result.shortCircuitMessage,
      arduinoLedOn: poweredOk,
      arduinoLedL: poweredOk && this.d13High,
      leds: result.leds,
      resistors: result.resistors,
      buttons: result.buttons,
      buzzers: result.buzzers,
      potentiometers: result.potentiometers,
      ldrs: result.ldrs,
      rgbLeds: result.rgbLeds,
      servos: result.servos,
      hcsr04s: result.hcsr04s,
      irReceivers: result.irReceivers,
      irObstacles: result.irObstacles,
      lcds: result.lcds,
      batteries: result.batteries,
      slideSwitches: result.slideSwitches,
      dcMotors: result.dcMotors,
      transistors: result.transistors,
      neoPixels: result.neoPixels,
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
