import {
  WIRE_COLORS,
  type CameraPresetId,
  type ComponentKind,
  type SelectionState,
  type TooltipState,
  type WireColorId,
} from '../core/types';
import type { SimulationState } from '../physics/types';

export interface HudActions {
  onCameraPreset: (preset: CameraPresetId) => void;
  onXRayToggle: (enabled: boolean) => void;
  onToggleComponent: (kind: ComponentKind) => void;
  onWireColorSelect: (color: WireColorId) => void;
  onDeleteSelected: () => void;
  onToggleSimulation: () => void;
  onToggleD13: () => void;
  onRepairBurned: () => void;
}

export class HudController {
  private readonly tooltipEl: HTMLElement;
  private readonly tooltipNameEl: HTMLElement;
  private readonly tooltipSubEl: HTMLElement;
  private readonly selectionBarEl: HTMLElement;
  private readonly selectionTitleEl: HTMLElement;
  private readonly colorRowEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly loadingEl: HTMLElement;
  private readonly btnLed: HTMLButtonElement;
  private readonly btnResistor: HTMLButtonElement;
  private readonly btnSimToggle: HTMLButtonElement;
  private readonly btnD13Toggle: HTMLButtonElement;
  private readonly btnRepairTop: HTMLButtonElement;
  private readonly alertShortEl: HTMLElement;
  private readonly alertShortTextEl: HTMLElement;
  private readonly alertOverheatEl: HTMLElement;
  private readonly alertOverheatTextEl: HTMLElement;
  private readonly burnCardEl: HTMLElement;
  private readonly burnCardTextEl: HTMLElement;
  private readonly swatchButtons = new Map<WireColorId, HTMLButtonElement>();

  private activeKind: ComponentKind | null = null;
  private drawingWire = false;
  private dismissedBurnSeq = 0;

  constructor(actions: HudActions) {
    this.tooltipEl = document.getElementById('pin-tooltip')!;
    this.tooltipNameEl = document.getElementById('pin-tooltip-name')!;
    this.tooltipSubEl = document.getElementById('pin-tooltip-sub')!;
    this.selectionBarEl = document.getElementById('selection-bar')!;
    this.selectionTitleEl = document.getElementById('selection-title')!;
    this.colorRowEl = document.getElementById('wire-colors')!;
    this.hintEl = document.getElementById('hud-hint')!;
    this.loadingEl = document.getElementById('loading-overlay')!;

    this.btnLed = document.getElementById('btn-led') as HTMLButtonElement;
    this.btnResistor = document.getElementById('btn-resistor') as HTMLButtonElement;
    this.btnSimToggle = document.getElementById('btn-sim-toggle') as HTMLButtonElement;
    this.btnD13Toggle = document.getElementById('btn-d13-toggle') as HTMLButtonElement;
    this.btnRepairTop = document.getElementById('btn-repair-top') as HTMLButtonElement;
    this.alertShortEl = document.getElementById('alert-short')!;
    this.alertShortTextEl = document.getElementById('alert-short-text')!;
    this.alertOverheatEl = document.getElementById('alert-overheat')!;
    this.alertOverheatTextEl = document.getElementById('alert-overheat-text')!;
    this.burnCardEl = document.getElementById('burn-card')!;
    this.burnCardTextEl = document.getElementById('burn-card-text')!;
    const xrayToggle = document.getElementById('xray-toggle') as HTMLInputElement;
    const deleteBtn = document.getElementById('btn-delete') as HTMLButtonElement;
    const repairCardBtn = document.getElementById('btn-repair-card') as HTMLButtonElement;
    const burnCloseBtn = document.getElementById('btn-burn-close') as HTMLButtonElement;

    document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset as CameraPresetId;
        actions.onCameraPreset(preset);
      });
    });

    xrayToggle.addEventListener('change', () => {
      actions.onXRayToggle(xrayToggle.checked);
    });

    this.btnLed.addEventListener('click', () => actions.onToggleComponent('led'));
    this.btnResistor.addEventListener('click', () => actions.onToggleComponent('resistor'));
    deleteBtn.addEventListener('click', () => actions.onDeleteSelected());
    this.btnSimToggle.addEventListener('click', () => actions.onToggleSimulation());
    this.btnD13Toggle.addEventListener('click', () => actions.onToggleD13());
    this.btnRepairTop.addEventListener('click', () => actions.onRepairBurned());
    repairCardBtn.addEventListener('click', () => actions.onRepairBurned());
    burnCloseBtn.addEventListener('click', () => {
      this.burnCardEl.classList.add('is-hidden');
      this.dismissedBurnSeq = Number(this.burnCardEl.dataset.seq ?? '0');
    });

    // Build wire color swatch buttons
    for (const spec of WIRE_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch';
      btn.style.backgroundColor = spec.hex;
      btn.title = spec.label;
      btn.setAttribute('aria-label', spec.label);
      btn.addEventListener('click', () => actions.onWireColorSelect(spec.id));
      this.colorRowEl.appendChild(btn);
      this.swatchButtons.set(spec.id, btn);
    }

    this.updateHint();
  }

  hideLoading(): void {
    this.loadingEl.classList.add('is-hidden');
  }

  showLoadingError(message: string): void {
    this.loadingEl.textContent = message;
  }

  setTooltip(state: TooltipState): void {
    if (!state.visible || !state.text) {
      this.tooltipEl.classList.remove('is-visible');
      return;
    }
    this.tooltipNameEl.textContent = state.text;
    this.tooltipSubEl.textContent = state.subtext ?? '';
    this.tooltipEl.classList.toggle('is-occupied', Boolean(state.occupied));
    this.tooltipEl.style.transform = `translate(${Math.round(state.screenX + 14)}px, ${Math.round(state.screenY - 12)}px)`;
    this.tooltipEl.classList.add('is-visible');
  }

  setPlacementMode(kind: ComponentKind | null): void {
    this.activeKind = kind;
    this.btnLed.classList.toggle('is-active', kind === 'led');
    this.btnResistor.classList.toggle('is-active', kind === 'resistor');
    this.updateHint();
  }

  setDrawingWire(active: boolean): void {
    this.drawingWire = active;
    this.updateHint();
  }

  setSelection(state: SelectionState): void {
    if (state.type === 'none') {
      this.selectionBarEl.classList.remove('is-visible');
      return;
    }

    this.selectionBarEl.classList.add('is-visible');
    if (state.type === 'component') {
      this.selectionTitleEl.textContent = state.label;
      this.colorRowEl.classList.add('is-hidden');
    } else {
      this.selectionTitleEl.textContent = `Провод: ${state.fromName} ↔ ${state.toName}`;
      this.colorRowEl.classList.remove('is-hidden');
      for (const [id, btn] of this.swatchButtons.entries()) {
        btn.classList.toggle('is-active', id === state.color);
      }
    }
  }

  setSimulationState(state: SimulationState): void {
    this.btnSimToggle.textContent = state.running
      ? '⏹ Остановить симуляцию'
      : '⚡ Запустить симуляцию';
    this.btnSimToggle.classList.toggle('is-running', state.running);

    this.btnD13Toggle.textContent = state.d13High ? 'D13: HIGH (5V)' : 'D13: LOW';
    this.btnD13Toggle.classList.toggle('is-high', state.d13High);

    this.btnRepairTop.classList.toggle('is-hidden', !state.hasBurnedComponents);

    if (state.shortCircuit) {
      this.alertShortTextEl.textContent =
        state.shortCircuitMessage ?? 'Питание временно отключено.';
      this.alertShortEl.classList.remove('is-hidden');
    } else {
      this.alertShortEl.classList.add('is-hidden');
    }

    // Show overheat banner if any LED is currently overheated
    let maxOverheatMa = 0;
    for (const led of Object.values(state.leds)) {
      if (led.status === 'OVERHEAT' && led.currentMa > maxOverheatMa) {
        maxOverheatMa = led.currentMa;
      }
    }
    if (maxOverheatMa > 0 && !state.shortCircuit) {
      this.alertOverheatTextEl.textContent = `Ток через LED: ${maxOverheatMa.toFixed(1)} мА (безопасно до 25 мА)`;
      this.alertOverheatEl.classList.remove('is-hidden');
    } else {
      this.alertOverheatEl.classList.add('is-hidden');
    }

    if (state.latestBurned && state.hasBurnedComponents) {
      const seq = state.latestBurned.eventSeq;
      if (seq > this.dismissedBurnSeq) {
        this.burnCardEl.dataset.seq = String(seq);
        this.burnCardTextEl.textContent = `Реальный ток составил ${state.latestBurned.currentMa.toFixed(1)} мА при максимуме 40 мА. Цепь разорвана.`;
        this.burnCardEl.classList.remove('is-hidden');
      }
    } else {
      this.burnCardEl.classList.add('is-hidden');
      if (!state.hasBurnedComponents) {
        this.dismissedBurnSeq = 0;
        this.burnCardEl.dataset.seq = '0';
      }
    }
  }

  private updateHint(): void {
    if (this.activeKind) {
      this.hintEl.textContent = 'Клик — установить на макетку · R — повернуть на 90° · Esc — отмена';
    } else if (this.drawingWire) {
      this.hintEl.textContent = 'Клик по свободному пину — соединить · Esc / ПКМ — отмена';
    } else {
      this.hintEl.textContent =
        'ЛКМ по пину — протянуть провод · Колёсико — зум · Drag — вращение · Delete — удалить выбранное';
    }
  }
}
