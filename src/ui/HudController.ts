import {
  LED_COLORS,
  LED_COLOR_SPECS,
  WIRE_COLORS,
  type CameraPresetId,
  type ComponentKind,
  type LedColorId,
  type SelectionState,
  type TooltipState,
  type WireColorId,
} from '../core/types';
import type {
  AppMode,
  MissionConfig,
  MissionEvaluation,
  MissionHintState,
} from '../missions/types';
import { SKETCH_TEMPLATES } from '../physics/ArduinoRunner';
import { ldrResistanceFromLight } from '../physics/MnaSolver';
import type { SimulationState } from '../physics/types';
import {
  RESISTOR_PRESETS,
  clampResistance,
  formatResistance,
} from '../utils/resistorColorCode';

export interface HudActions {
  onCameraPreset: (preset: CameraPresetId) => void;
  onXRayToggle: (enabled: boolean) => void;
  onToggleComponent: (kind: ComponentKind) => void;
  onWireColorSelect: (color: WireColorId) => void;
  onMoveSelected: () => void;
  onDeleteSelected: () => void;
  onToggleSimulation: () => void;
  onToggleD13: () => void;
  onRepairBurned: () => void;
  onToggleEcoMode: () => void;
  onEnableEcoMode: () => void;
  onToggleTheme: () => void;
  onSetMode: (mode: AppMode) => void;
  onSelectMission: (index: number) => void;
  onResetMission: () => void;
  onRequestHint: () => void;
  onCheckMission: () => void;
  onNextMission: () => void;
  onOpenInFreeLab: () => void;
  onClearBoard: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSaveProject: () => void;
  onLoadProject: (fileText: string) => void;
  onResistorOhmsChange: (ohms: number) => void;
  onLedColorChange: (color: LedColorId) => void;
  onButtonHoldChange: (pressed: boolean) => void;
  onToggleSound: () => void;
  onPotPositionChange: (pos: number) => void;
  onLdrLightChange: (light: number) => void;
  onCodeRun: (source: string) => void;
  onCodeStop: () => void;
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
  private readonly btnButton: HTMLButtonElement;
  private readonly btnBuzzer: HTMLButtonElement;
  private readonly btnPot: HTMLButtonElement;
  private readonly btnLdr: HTMLButtonElement;
  private readonly btnRgb: HTMLButtonElement;
  private readonly btnSoundToggle: HTMLButtonElement;
  private readonly btnMove: HTMLButtonElement;
  private readonly btnDelete: HTMLButtonElement;
  private readonly btnHoldButton: HTMLButtonElement;
  private readonly potControlsEl: HTMLElement;
  private readonly potSliderEl: HTMLInputElement;
  private readonly potReadoutEl: HTMLElement;
  private readonly ldrControlsEl: HTMLElement;
  private readonly ldrSliderEl: HTMLInputElement;
  private readonly ldrReadoutEl: HTMLElement;
  private readonly ledColorControlsEl: HTMLElement;
  private readonly resistorControlsEl: HTMLElement;
  private readonly resistorPresetsEl: HTMLElement;
  private readonly resistorCustomEl: HTMLElement;
  private readonly resistorInputEl: HTMLInputElement;
  private readonly btnResistorUnit: HTMLButtonElement;
  private readonly btnSimToggle: HTMLButtonElement;
  private readonly btnD13Toggle: HTMLButtonElement;
  private readonly btnClearBoard: HTMLButtonElement;
  private readonly btnRepairTop: HTMLButtonElement;
  private readonly btnEcoToggle: HTMLButtonElement;
  private readonly btnThemeToggle: HTMLButtonElement;
  private readonly btnModeMission: HTMLButtonElement;
  private readonly btnModeFree: HTMLButtonElement;

  private readonly btnCodeToggle: HTMLButtonElement;
  private readonly codeDrawerEl: HTMLElement;
  private readonly codeStatusEl: HTMLElement;
  private readonly codeTemplateSelectEl: HTMLSelectElement;
  private readonly codeRunBtn: HTMLButtonElement;
  private readonly codeStopBtn: HTMLButtonElement;
  private readonly codeGutterEl: HTMLElement;
  private readonly codeEditorEl: HTMLTextAreaElement;
  private readonly codeErrorEl: HTMLElement;

  private readonly btnUndo: HTMLButtonElement;
  private readonly btnRedo: HTMLButtonElement;
  private readonly btnProjectSave: HTMLButtonElement;
  private readonly btnProjectLoad: HTMLButtonElement;
  private readonly projectFileInputEl: HTMLInputElement;
  private readonly btnSerialToggle: HTMLButtonElement;
  private readonly btnSerialClear: HTMLButtonElement;
  private readonly serialOutputEl: HTMLElement;
  private serialOpen = false;
  private serialLines: string[] = [''];

  private readonly alertShortEl: HTMLElement;
  private readonly alertShortTitleEl: HTMLElement;
  private readonly alertShortTextEl: HTMLElement;
  private readonly alertPolarityEl: HTMLElement;
  private readonly alertOverheatEl: HTMLElement;
  private readonly alertOverheatTextEl: HTMLElement;
  private readonly alertEcoEl: HTMLElement;
  private readonly alertEcoTextEl: HTMLElement;
  private readonly burnCardEl: HTMLElement;
  private readonly burnCardTextEl: HTMLElement;

  private readonly missionCardEl: HTMLElement;
  private readonly missionStepsEl: HTMLElement;
  private readonly missionTitleEl: HTMLElement;
  private readonly missionDescEl: HTMLElement;
  private readonly missionChecklistEl: HTMLElement;
  private readonly missionFeedbackEl: HTMLElement;
  private readonly missionHintBoxEl: HTMLElement;
  private readonly btnMissionHint: HTMLButtonElement;

  private readonly victoryModalEl: HTMLElement;
  private readonly victoryTitleEl: HTMLElement;
  private readonly victoryTextEl: HTMLElement;
  private readonly btnVictoryNext: HTMLButtonElement;

  private readonly swatchButtons = new Map<WireColorId, HTMLButtonElement>();
  private readonly ledColorButtons = new Map<LedColorId, HTMLButtonElement>();
  private readonly resistorPresetButtons = new Map<number, HTMLButtonElement>();
  private activeKind: ComponentKind | null = null;
  private activeLedColor: LedColorId = 'red';
  private movingComponent = false;
  private drawingWire = false;
  private dismissedBurnSeq = 0;
  private lastSelection: SelectionState = { type: 'none' };
  private allowedResistors: readonly number[] = RESISTOR_PRESETS;
  private allowCustomResistor = false;
  private customUnit: 'ohm' | 'kohm' = 'ohm';
  private activeResistorOhms = 220;
  private readonly onResistorOhmsChange: (ohms: number) => void;

  constructor(actions: HudActions) {
    this.tooltipEl = document.getElementById('pin-tooltip')!;
    this.tooltipNameEl = document.getElementById('pin-tooltip-name')!;
    this.tooltipSubEl = document.getElementById('pin-tooltip-sub')!;
    this.selectionBarEl = document.getElementById('selection-bar')!;
    this.selectionTitleEl = document.getElementById('selection-title')!;
    this.colorRowEl = document.getElementById('wire-colors')!;
    this.hintEl = document.getElementById('hud-hint')!;
    this.loadingEl = document.getElementById('loading-overlay')!;

    this.onResistorOhmsChange = actions.onResistorOhmsChange;
    this.btnLed = document.getElementById('btn-led') as HTMLButtonElement;
    this.btnResistor = document.getElementById('btn-resistor') as HTMLButtonElement;
    this.btnButton = document.getElementById('btn-button') as HTMLButtonElement;
    this.btnBuzzer = document.getElementById('btn-buzzer') as HTMLButtonElement;
    this.btnPot = document.getElementById('btn-pot') as HTMLButtonElement;
    this.btnLdr = document.getElementById('btn-ldr') as HTMLButtonElement;
    this.btnRgb = document.getElementById('btn-rgb') as HTMLButtonElement;
    this.btnSoundToggle = document.getElementById('btn-sound-toggle') as HTMLButtonElement;
    this.btnMove = document.getElementById('btn-move') as HTMLButtonElement;
    this.btnDelete = document.getElementById('btn-delete') as HTMLButtonElement;
    this.btnHoldButton = document.getElementById('btn-hold-button') as HTMLButtonElement;
    this.potControlsEl = document.getElementById('pot-controls')!;
    this.potSliderEl = document.getElementById('pot-slider') as HTMLInputElement;
    this.potReadoutEl = document.getElementById('pot-readout')!;
    this.ldrControlsEl = document.getElementById('ldr-controls')!;
    this.ldrSliderEl = document.getElementById('ldr-slider') as HTMLInputElement;
    this.ldrReadoutEl = document.getElementById('ldr-readout')!;
    this.ledColorControlsEl = document.getElementById('led-color-controls')!;
    this.resistorControlsEl = document.getElementById('resistor-controls')!;
    this.resistorPresetsEl = document.getElementById('resistor-presets')!;
    this.resistorCustomEl = document.getElementById('resistor-custom')!;
    this.resistorInputEl = document.getElementById('resistor-custom-val') as HTMLInputElement;
    this.btnResistorUnit = document.getElementById('btn-resistor-unit') as HTMLButtonElement;
    const btnResistorApply = document.getElementById('btn-resistor-apply') as HTMLButtonElement;
    this.btnSimToggle = document.getElementById('btn-sim-toggle') as HTMLButtonElement;
    this.btnD13Toggle = document.getElementById('btn-d13-toggle') as HTMLButtonElement;
    this.btnClearBoard = document.getElementById('btn-clear-board') as HTMLButtonElement;
    this.btnRepairTop = document.getElementById('btn-repair-top') as HTMLButtonElement;
    this.btnEcoToggle = document.getElementById('btn-eco-toggle') as HTMLButtonElement;
    this.btnThemeToggle = document.getElementById('btn-theme-toggle') as HTMLButtonElement;
    this.btnModeMission = document.getElementById('btn-mode-mission') as HTMLButtonElement;
    this.btnModeFree = document.getElementById('btn-mode-free') as HTMLButtonElement;

    this.btnCodeToggle = document.getElementById('btn-code-toggle') as HTMLButtonElement;
    this.codeDrawerEl = document.getElementById('code-drawer')!;
    this.codeStatusEl = document.getElementById('code-status')!;
    this.codeTemplateSelectEl = document.getElementById('code-template-select') as HTMLSelectElement;
    this.codeRunBtn = document.getElementById('btn-code-run') as HTMLButtonElement;
    this.codeStopBtn = document.getElementById('btn-code-stop') as HTMLButtonElement;
    this.codeGutterEl = document.getElementById('code-gutter')!;
    this.codeEditorEl = document.getElementById('code-editor') as HTMLTextAreaElement;
    this.codeErrorEl = document.getElementById('code-error')!;
    const codeCloseBtn = document.getElementById('btn-code-close') as HTMLButtonElement;

    this.btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
    this.btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
    this.btnProjectSave = document.getElementById('btn-project-save') as HTMLButtonElement;
    this.btnProjectLoad = document.getElementById('btn-project-load') as HTMLButtonElement;
    this.projectFileInputEl = document.getElementById('project-file-input') as HTMLInputElement;
    this.btnSerialToggle = document.getElementById('btn-serial-toggle') as HTMLButtonElement;
    this.btnSerialClear = document.getElementById('btn-serial-clear') as HTMLButtonElement;
    this.serialOutputEl = document.getElementById('serial-output')!;

    this.alertShortEl = document.getElementById('alert-short')!;
    this.alertShortTitleEl = document.getElementById('alert-short-title')!;
    this.alertShortTextEl = document.getElementById('alert-short-text')!;
    this.alertPolarityEl = document.getElementById('alert-polarity')!;
    this.alertOverheatEl = document.getElementById('alert-overheat')!;
    this.alertOverheatTextEl = document.getElementById('alert-overheat-text')!;
    this.alertEcoEl = document.getElementById('alert-eco-suggest')!;
    this.alertEcoTextEl = document.getElementById('alert-eco-text')!;
    this.burnCardEl = document.getElementById('burn-card')!;
    this.burnCardTextEl = document.getElementById('burn-card-text')!;

    this.missionCardEl = document.getElementById('mission-card')!;
    this.missionStepsEl = document.getElementById('mission-steps')!;
    this.missionTitleEl = document.getElementById('mission-title')!;
    this.missionDescEl = document.getElementById('mission-desc')!;
    this.missionChecklistEl = document.getElementById('mission-checklist')!;
    this.missionFeedbackEl = document.getElementById('mission-feedback')!;
    this.missionHintBoxEl = document.getElementById('mission-hint')!;
    this.btnMissionHint = document.getElementById('btn-mission-hint') as HTMLButtonElement;

    this.victoryModalEl = document.getElementById('victory-modal')!;
    this.victoryTitleEl = document.getElementById('victory-title')!;
    this.victoryTextEl = document.getElementById('victory-text')!;
    this.btnVictoryNext = document.getElementById('btn-victory-next') as HTMLButtonElement;

    const xrayToggle = document.getElementById('xray-toggle') as HTMLInputElement;
    const deleteBtn = document.getElementById('btn-delete') as HTMLButtonElement;
    const repairCardBtn = document.getElementById('btn-repair-card') as HTMLButtonElement;
    const burnCloseBtn = document.getElementById('btn-burn-close') as HTMLButtonElement;
    const ecoAcceptBtn = document.getElementById('btn-eco-accept') as HTMLButtonElement;
    const ecoDismissBtn = document.getElementById('btn-eco-dismiss') as HTMLButtonElement;
    const missionResetBtn = document.getElementById('btn-mission-reset') as HTMLButtonElement;
    const missionCheckBtn = document.getElementById('btn-mission-check') as HTMLButtonElement;
    const victoryCloseBtn = document.getElementById('btn-victory-close') as HTMLButtonElement;
    const victoryFreeBtn = document.getElementById('btn-victory-free') as HTMLButtonElement;

    document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset as CameraPresetId;
        actions.onCameraPreset(preset);
      });
    });

    xrayToggle.addEventListener('change', () => actions.onXRayToggle(xrayToggle.checked));
    this.btnLed.addEventListener('click', () => actions.onToggleComponent('led'));
    this.btnResistor.addEventListener('click', () => actions.onToggleComponent('resistor'));
    this.btnButton.addEventListener('click', () => actions.onToggleComponent('button'));
    this.btnBuzzer.addEventListener('click', () => actions.onToggleComponent('buzzer'));
    this.btnPot.addEventListener('click', () => actions.onToggleComponent('potentiometer'));
    this.btnLdr.addEventListener('click', () => actions.onToggleComponent('ldr'));
    this.btnRgb.addEventListener('click', () => actions.onToggleComponent('rgb_led'));
    this.btnSoundToggle.addEventListener('click', () => actions.onToggleSound());
    this.btnMove.addEventListener('click', () => actions.onMoveSelected());
    deleteBtn.addEventListener('click', () => actions.onDeleteSelected());

    this.potSliderEl.addEventListener('input', () => {
      const pos = Number(this.potSliderEl.value) / 100;
      this.potReadoutEl.textContent = `${Math.round(pos * 100)}%`;
      actions.onPotPositionChange(pos);
    });

    this.ldrSliderEl.addEventListener('input', () => {
      const light = Number(this.ldrSliderEl.value) / 100;
      this.ldrReadoutEl.textContent = formatResistance(ldrResistanceFromLight(light));
      actions.onLdrLightChange(light);
    });

    const releaseHold = () => {
      this.btnHoldButton.classList.remove('is-pressed');
      actions.onButtonHoldChange(false);
    };
    this.btnHoldButton.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      this.btnHoldButton.classList.add('is-pressed');
      actions.onButtonHoldChange(true);
    });
    this.btnHoldButton.addEventListener('pointerup', releaseHold);
    this.btnHoldButton.addEventListener('pointerleave', releaseHold);
    this.btnHoldButton.addEventListener('pointercancel', releaseHold);

    for (const spec of LED_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'led-color-btn';
      btn.style.setProperty('--led-dot', spec.baseHex);
      btn.textContent = spec.label;
      btn.classList.toggle('is-active', spec.id === this.activeLedColor);
      btn.addEventListener('click', () => {
        this.setActiveLedColor(spec.id);
        actions.onLedColorChange(spec.id);
      });
      this.ledColorControlsEl.appendChild(btn);
      this.ledColorButtons.set(spec.id, btn);
    }

    this.btnResistorUnit.addEventListener('click', () => {
      this.customUnit = this.customUnit === 'ohm' ? 'kohm' : 'ohm';
      this.btnResistorUnit.textContent = this.customUnit === 'ohm' ? 'Ω' : 'кОм';
    });

    const applyCustom = () => {
      const raw = Number(this.resistorInputEl.value);
      if (!Number.isFinite(raw) || raw <= 0) return;
      const ohms = clampResistance(this.customUnit === 'kohm' ? raw * 1000 : raw);
      this.setActiveResistorOhms(ohms);
      this.onResistorOhmsChange(ohms);
    };
    btnResistorApply.addEventListener('click', applyCustom);
    this.resistorInputEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') applyCustom();
    });

    this.renderResistorPresets();
    this.btnSimToggle.addEventListener('click', () => actions.onToggleSimulation());
    this.btnD13Toggle.addEventListener('click', () => actions.onToggleD13());
    this.btnClearBoard.addEventListener('click', () => actions.onClearBoard());
    this.btnRepairTop.addEventListener('click', () => actions.onRepairBurned());
    repairCardBtn.addEventListener('click', () => actions.onRepairBurned());
    this.btnEcoToggle.addEventListener('click', () => actions.onToggleEcoMode());
    this.btnThemeToggle.addEventListener('click', () => actions.onToggleTheme());
    ecoAcceptBtn.addEventListener('click', () => {
      this.alertEcoEl.classList.add('is-hidden');
      actions.onEnableEcoMode();
    });
    ecoDismissBtn.addEventListener('click', () => {
      this.alertEcoEl.classList.add('is-hidden');
    });
    burnCloseBtn.addEventListener('click', () => {
      this.burnCardEl.classList.add('is-hidden');
      this.dismissedBurnSeq = Number(this.burnCardEl.dataset.seq ?? '0');
    });

    this.btnModeMission.addEventListener('click', () => actions.onSetMode('mission'));
    this.btnModeFree.addEventListener('click', () => actions.onSetMode('free'));
    missionResetBtn.addEventListener('click', () => actions.onResetMission());
    this.btnMissionHint.addEventListener('click', () => actions.onRequestHint());
    missionCheckBtn.addEventListener('click', () => actions.onCheckMission());

    this.btnVictoryNext.addEventListener('click', () => {
      this.hideVictory();
      actions.onNextMission();
    });
    victoryFreeBtn.addEventListener('click', () => {
      this.hideVictory();
      actions.onOpenInFreeLab();
    });
    victoryCloseBtn.addEventListener('click', () => this.hideVictory());

    this.missionStepsEl.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-mission-idx]');
      if (!target) return;
      actions.onSelectMission(Number(target.dataset.missionIdx));
    });

    // Wire color swatch buttons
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

    // Arduino code editor drawer
    for (const tpl of SKETCH_TEMPLATES) {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = tpl.label;
      this.codeTemplateSelectEl.appendChild(opt);
    }
    this.codeTemplateSelectEl.value = SKETCH_TEMPLATES[0].id;
    this.codeEditorEl.value = SKETCH_TEMPLATES[0].code;
    this.updateCodeGutter();

    const toggleCodeDrawer = (forceOpen?: boolean) => {
      const nextOpen =
        forceOpen !== undefined
          ? forceOpen
          : this.codeDrawerEl.classList.contains('is-hidden');
      this.codeDrawerEl.classList.toggle('is-hidden', !nextOpen);
      this.btnCodeToggle.classList.toggle('is-active', nextOpen);
    };
    this.btnCodeToggle.addEventListener('click', () => toggleCodeDrawer());
    codeCloseBtn.addEventListener('click', () => toggleCodeDrawer(false));

    this.codeTemplateSelectEl.addEventListener('change', () => {
      const found = SKETCH_TEMPLATES.find((t) => t.id === this.codeTemplateSelectEl.value);
      if (!found) return;
      this.codeEditorEl.value = found.code;
      this.updateCodeGutter();
      this.codeErrorEl.classList.add('is-hidden');
      this.codeErrorEl.textContent = '';
    });

    this.codeEditorEl.addEventListener('input', () => this.updateCodeGutter());
    this.codeEditorEl.addEventListener('scroll', () => {
      this.codeGutterEl.scrollTop = this.codeEditorEl.scrollTop;
    });
    this.codeEditorEl.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Tab') return;
      ev.preventDefault();
      const start = this.codeEditorEl.selectionStart;
      const end = this.codeEditorEl.selectionEnd;
      const val = this.codeEditorEl.value;
      this.codeEditorEl.value = `${val.slice(0, start)}  ${val.slice(end)}`;
      this.codeEditorEl.selectionStart = this.codeEditorEl.selectionEnd = start + 2;
      this.updateCodeGutter();
    });

    this.codeRunBtn.addEventListener('click', () => actions.onCodeRun(this.codeEditorEl.value));
    this.codeStopBtn.addEventListener('click', () => actions.onCodeStop());

    this.btnUndo.addEventListener('click', () => actions.onUndo());
    this.btnRedo.addEventListener('click', () => actions.onRedo());
    this.btnProjectSave.addEventListener('click', () => actions.onSaveProject());
    this.btnProjectLoad.addEventListener('click', () => {
      this.projectFileInputEl.value = '';
      this.projectFileInputEl.click();
    });
    this.projectFileInputEl.addEventListener('change', () => {
      const file = this.projectFileInputEl.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          actions.onLoadProject(reader.result);
        }
      };
      reader.readAsText(file);
    });

    this.btnSerialToggle.addEventListener('click', () => this.setSerialOpen(!this.serialOpen));
    this.btnSerialClear.addEventListener('click', () => this.clearSerial());

    this.updateHint();
  }

  hideLoading(): void {
    this.loadingEl.classList.add('is-hidden');
  }

  showLoadingError(message: string): void {
    this.loadingEl.textContent = message;
  }

  setMode(mode: AppMode): void {
    const isMission = mode === 'mission';
    this.btnModeMission.classList.toggle('is-active', isMission);
    this.btnModeFree.classList.toggle('is-active', !isMission);
    this.missionCardEl.classList.toggle('is-hidden', !isMission);
    this.btnClearBoard.classList.toggle('is-hidden', isMission);
    if (!isMission) {
      this.setAllowedComponents([
        'led',
        'resistor',
        'button',
        'buzzer',
        'potentiometer',
        'ldr',
        'rgb_led',
      ]);
      this.hideVictory();
    }
  }

  setAllowedComponents(allowed: readonly ComponentKind[]): void {
    const map: Array<[HTMLButtonElement, ComponentKind]> = [
      [this.btnLed, 'led'],
      [this.btnResistor, 'resistor'],
      [this.btnButton, 'button'],
      [this.btnBuzzer, 'buzzer'],
      [this.btnPot, 'potentiometer'],
      [this.btnLdr, 'ldr'],
      [this.btnRgb, 'rgb_led'],
    ];
    for (const [btn, kind] of map) {
      const ok = allowed.includes(kind);
      btn.disabled = !ok;
      btn.title = ok ? '' : 'В этой миссии компонент не требуется';
    }
  }

  setSoundMuted(muted: boolean): void {
    this.btnSoundToggle.textContent = muted ? '🔇 Без звука' : '🔊 Звук';
    this.btnSoundToggle.classList.toggle('is-muted', muted);
  }

  renderMission(
    missions: readonly MissionConfig[],
    activeIndex: number,
    completedIds: ReadonlySet<string>,
    evaluation: MissionEvaluation,
    hintState: MissionHintState,
    showFeedback = false,
  ): void {
    const mission = missions[activeIndex];
    this.missionTitleEl.textContent = `${mission.index}. ${mission.title}`;
    this.missionDescEl.textContent = mission.description;

    this.missionStepsEl.innerHTML = '';
    missions.forEach((m, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mission-step-pill';
      if (idx === activeIndex) btn.classList.add('is-active');
      else if (completedIds.has(m.id)) btn.classList.add('is-done');
      btn.dataset.missionIdx = String(idx);
      btn.title = m.title;
      btn.textContent = completedIds.has(m.id) && idx !== activeIndex ? '✓' : String(m.index);
      this.missionStepsEl.appendChild(btn);
    });

    this.missionChecklistEl.innerHTML = '';
    for (const item of evaluation.checklist) {
      const li = document.createElement('li');
      if (item.done) li.classList.add('is-done');
      li.textContent = `${item.done ? '✓' : '○'} ${item.label}`;
      this.missionChecklistEl.appendChild(li);
    }

    if (showFeedback && !evaluation.passed && evaluation.feedback) {
      this.missionFeedbackEl.textContent = evaluation.feedback;
      this.missionFeedbackEl.classList.remove('is-hidden');
    } else {
      this.missionFeedbackEl.classList.add('is-hidden');
    }

    this.setMissionHint(hintState);
  }

  setMissionHint(hintState: MissionHintState): void {
    const nextLevel = hintState.level >= 3 ? 1 : hintState.level + 1;
    this.btnMissionHint.textContent = `💡 Подсказка (${nextLevel}/3)`;
    if (hintState.level === 0 || !hintState.text) {
      this.missionHintBoxEl.classList.add('is-hidden');
      this.missionHintBoxEl.textContent = '';
    } else {
      this.missionHintBoxEl.textContent = `[Уровень ${hintState.level}/3] ${hintState.text}`;
      this.missionHintBoxEl.classList.remove('is-hidden');
    }
  }

  showVictory(mission: MissionConfig, hasNext: boolean): void {
    this.victoryTitleEl.textContent = `«${mission.title}»`;
    this.victoryTextEl.textContent = mission.victoryText;
    this.btnVictoryNext.classList.toggle('is-hidden', !hasNext);
    this.victoryModalEl.classList.remove('is-hidden');
  }

  hideVictory(): void {
    this.victoryModalEl.classList.add('is-hidden');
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

  setAllowedResistors(presets: readonly number[], allowCustom: boolean): void {
    this.allowedResistors = presets.length > 0 ? presets : RESISTOR_PRESETS;
    this.allowCustomResistor = allowCustom;
    this.resistorCustomEl.classList.toggle('is-hidden', !allowCustom);
    this.renderResistorPresets();
  }

  setActiveResistorOhms(ohms: number): void {
    this.activeResistorOhms = clampResistance(ohms);
    this.btnResistor.textContent = `Резистор (${formatResistance(this.activeResistorOhms)})`;
    for (const [val, btn] of this.resistorPresetButtons.entries()) {
      btn.classList.toggle('is-active', Math.abs(val - this.activeResistorOhms) < 0.5);
    }
    if (this.activeResistorOhms >= 1000) {
      this.customUnit = 'kohm';
      this.btnResistorUnit.textContent = 'кОм';
      this.resistorInputEl.value = String(Math.round((this.activeResistorOhms / 1000) * 100) / 100);
    } else {
      this.customUnit = 'ohm';
      this.btnResistorUnit.textContent = 'Ω';
      this.resistorInputEl.value = String(Math.round(this.activeResistorOhms));
    }
    if (this.activeKind === 'resistor' && this.lastSelection.type === 'none') {
      this.syncSelectionBar();
    }
  }

  private renderResistorPresets(): void {
    this.resistorPresetsEl.innerHTML = '';
    this.resistorPresetButtons.clear();
    for (const ohms of this.allowedResistors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'resistor-preset-btn';
      btn.textContent = formatResistance(ohms);
      btn.classList.toggle('is-active', Math.abs(ohms - this.activeResistorOhms) < 0.5);
      btn.addEventListener('click', () => {
        this.setActiveResistorOhms(ohms);
        this.onResistorOhmsChange(ohms);
      });
      this.resistorPresetsEl.appendChild(btn);
      this.resistorPresetButtons.set(ohms, btn);
    }
    this.resistorCustomEl.classList.toggle('is-hidden', !this.allowCustomResistor);
  }

  setActiveLedColor(color: LedColorId): void {
    this.activeLedColor = color;
    this.btnLed.textContent = `LED (${LED_COLOR_SPECS[color].label})`;
    for (const [id, btn] of this.ledColorButtons.entries()) {
      btn.classList.toggle('is-active', id === color);
    }
    if (this.activeKind === 'led' && this.lastSelection.type === 'none') {
      this.syncSelectionBar();
    }
  }

  setPlacementMode(kind: ComponentKind | null): void {
    this.activeKind = kind;
    this.btnLed.classList.toggle('is-active', kind === 'led');
    this.btnResistor.classList.toggle('is-active', kind === 'resistor');
    this.btnButton.classList.toggle('is-active', kind === 'button');
    this.btnBuzzer.classList.toggle('is-active', kind === 'buzzer');
    this.btnPot.classList.toggle('is-active', kind === 'potentiometer');
    this.btnLdr.classList.toggle('is-active', kind === 'ldr');
    this.btnRgb.classList.toggle('is-active', kind === 'rgb_led');
    this.syncSelectionBar();
    this.updateHint();
  }

  setMovingComponent(active: boolean): void {
    this.movingComponent = active;
    this.syncSelectionBar();
    this.updateHint();
  }

  setDrawingWire(active: boolean): void {
    this.drawingWire = active;
    this.updateHint();
  }

  setSelection(state: SelectionState): void {
    this.lastSelection = state;
    if (state.type === 'component') {
      if (state.kind === 'resistor' && state.resistanceOhms !== undefined) {
        this.setActiveResistorOhms(state.resistanceOhms);
      } else if (state.kind === 'led' && state.ledColor !== undefined) {
        this.setActiveLedColor(state.ledColor);
      }
    }
    this.syncSelectionBar();
    this.updateHint();
  }

  private syncSelectionBar(): void {
    if (this.movingComponent) {
      this.selectionBarEl.classList.remove('is-visible');
      return;
    }
    const state = this.lastSelection;
    this.potControlsEl.classList.add('is-hidden');
    this.ldrControlsEl.classList.add('is-hidden');

    if (state.type === 'none') {
      if (this.activeKind === 'resistor') {
        this.selectionTitleEl.textContent = `Номинал: ${formatResistance(this.activeResistorOhms)}`;
        this.colorRowEl.classList.add('is-hidden');
        this.resistorControlsEl.classList.remove('is-hidden');
        this.ledColorControlsEl.classList.add('is-hidden');
        this.btnHoldButton.classList.add('is-hidden');
        this.btnMove.classList.add('is-hidden');
        this.btnDelete.classList.add('is-hidden');
        this.selectionBarEl.classList.add('is-visible');
        return;
      }
      if (this.activeKind === 'led') {
        this.selectionTitleEl.textContent = `Цвет LED: ${LED_COLOR_SPECS[this.activeLedColor].label}`;
        this.colorRowEl.classList.add('is-hidden');
        this.resistorControlsEl.classList.add('is-hidden');
        this.ledColorControlsEl.classList.remove('is-hidden');
        this.btnHoldButton.classList.add('is-hidden');
        this.btnMove.classList.add('is-hidden');
        this.btnDelete.classList.add('is-hidden');
        this.selectionBarEl.classList.add('is-visible');
        return;
      }
      this.selectionBarEl.classList.remove('is-visible');
      return;
    }

    this.selectionBarEl.classList.add('is-visible');
    this.btnDelete.classList.remove('is-hidden');

    if (state.type === 'component') {
      this.selectionTitleEl.textContent = state.label;
      this.colorRowEl.classList.add('is-hidden');
      this.resistorControlsEl.classList.toggle('is-hidden', state.kind !== 'resistor');
      this.ledColorControlsEl.classList.toggle('is-hidden', state.kind !== 'led');
      this.btnHoldButton.classList.toggle('is-hidden', state.kind !== 'button');
      this.btnHoldButton.classList.toggle('is-pressed', Boolean(state.pressed));
      this.btnMove.classList.remove('is-hidden');
      if (state.kind === 'potentiometer') {
        const pct = Math.round((state.potPosition ?? 0.5) * 100);
        this.potSliderEl.value = String(pct);
        this.potReadoutEl.textContent = `${pct}%`;
        this.potControlsEl.classList.remove('is-hidden');
      } else if (state.kind === 'ldr') {
        const light = state.lightLevel ?? 0.5;
        this.ldrSliderEl.value = String(Math.round(light * 100));
        this.ldrReadoutEl.textContent = formatResistance(ldrResistanceFromLight(light));
        this.ldrControlsEl.classList.remove('is-hidden');
      }
    } else {
      this.selectionTitleEl.textContent = `Провод: ${state.fromName} ↔ ${state.toName}`;
      this.colorRowEl.classList.remove('is-hidden');
      this.resistorControlsEl.classList.add('is-hidden');
      this.ledColorControlsEl.classList.add('is-hidden');
      this.btnHoldButton.classList.add('is-hidden');
      this.btnMove.classList.add('is-hidden');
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
      this.alertShortTitleEl.textContent =
        state.shortCircuitMessage ?? '⚡ БАХ! Короткое замыкание (5V → GND)';
      this.alertShortTextEl.textContent =
        'Защита платы временно отключила питание, чтобы не сгорел стабилизатор Arduino. Убери провод, замыкающий плюс на минус.';
      this.alertShortEl.classList.remove('is-hidden');
    } else {
      this.alertShortEl.classList.add('is-hidden');
    }

    const ledValues = Object.values(state.leds);
    const hasReversed =
      state.running &&
      !state.shortCircuit &&
      ledValues.some((l) => l.reversedPolarity);
    this.alertPolarityEl.classList.toggle('is-hidden', !hasReversed);

    let maxOverheatMa = 0;
    for (const led of ledValues) {
      if (led.status === 'OVERHEAT' && led.currentMa > maxOverheatMa) {
        maxOverheatMa = led.currentMa;
      }
    }
    if (maxOverheatMa > 0 && !state.shortCircuit) {
      this.alertOverheatTextEl.textContent = `Ток через LED: ${maxOverheatMa.toFixed(1)} мА (безопасно до 25 мА). Поставь резистор 220 Ω!`;
      this.alertOverheatEl.classList.remove('is-hidden');
    } else {
      this.alertOverheatEl.classList.add('is-hidden');
    }

    if (state.latestBurned && state.hasBurnedComponents) {
      const seq = state.latestBurned.eventSeq;
      if (seq > this.dismissedBurnSeq) {
        this.burnCardEl.dataset.seq = String(seq);
        this.burnCardTextEl.textContent = `Ток достиг ${state.latestBurned.currentMa.toFixed(1)} мА при максимуме 40 мА — кристалл внутри перегрелся и разорвал цепь. Сначала добавь резистор 220 Ω!`;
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

  setEcoMode(enabled: boolean): void {
    this.btnEcoToggle.classList.toggle('is-active', enabled);
    this.btnEcoToggle.setAttribute('aria-pressed', String(enabled));
    if (enabled) {
      this.alertEcoEl.classList.add('is-hidden');
    }
  }

  setDarkTheme(enabled: boolean): void {
    document.documentElement.dataset.theme = enabled ? 'dark' : 'light';
    this.btnThemeToggle.textContent = enabled ? '☀️' : '🌙';
    this.btnThemeToggle.classList.toggle('is-active', enabled);
    this.btnThemeToggle.setAttribute('aria-pressed', String(enabled));
    this.btnThemeToggle.title = enabled
      ? 'Переключить на светлую тему'
      : 'Переключить на тёмную тему';
  }

  showEcoSuggestion(avgFrameMs: number): void {
    this.alertEcoTextEl.textContent = `Среднее время кадра ${avgFrameMs.toFixed(0)} мс — включите Эко-режим, чтобы ноутбук работал плавнее и холоднее.`;
    this.alertEcoEl.classList.remove('is-hidden');
  }

  private updateCodeGutter(): void {
    const count = Math.max(1, this.codeEditorEl.value.split('\n').length);
    let out = '';
    for (let i = 1; i <= count; i++) {
      out += i === count ? `${i}` : `${i}\n`;
    }
    this.codeGutterEl.textContent = out;
  }

  getCode(): string {
    return this.codeEditorEl.value;
  }

  setCode(code: string): void {
    this.codeEditorEl.value = code;
    this.updateCodeGutter();
    this.codeErrorEl.textContent = '';
    this.codeErrorEl.classList.add('is-hidden');
  }

  setHistoryState(canUndo: boolean, canRedo: boolean): void {
    this.btnUndo.disabled = !canUndo;
    this.btnRedo.disabled = !canRedo;
  }

  setSerialOpen(open: boolean): void {
    this.serialOpen = open;
    this.serialOutputEl.classList.toggle('is-hidden', !open);
    this.btnSerialToggle.setAttribute('aria-expanded', String(open));
    this.btnSerialToggle.textContent = open
      ? '📟 Монитор порта ▾'
      : '📟 Монитор порта ▸';
  }

  clearSerial(): void {
    this.serialLines = [''];
    this.serialOutputEl.textContent = '';
  }

  appendSerial(text: string, newline: boolean): void {
    if (!this.serialOpen) {
      this.setSerialOpen(true);
    }
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) this.serialLines.push('');
      this.serialLines[this.serialLines.length - 1] += parts[i];
    }
    if (newline) {
      this.serialLines.push('');
    }
    // Cap buffer at 200 lines to keep the browser snappy
    const maxLines = 200;
    if (this.serialLines.length > maxLines) {
      this.serialLines = this.serialLines.slice(this.serialLines.length - maxLines);
    }
    this.serialOutputEl.textContent = this.serialLines.join('\n');
    this.serialOutputEl.scrollTop = this.serialOutputEl.scrollHeight;
  }

  setCodeStatus(running: boolean, error: { message: string; line?: number } | null): void {
    this.btnD13Toggle.disabled = running;
    this.btnD13Toggle.title = running
      ? 'Управляется запущенным Arduino-скетчем'
      : 'Переключить цифровой выход D13 (5V / 0V)';

    this.codeRunBtn.disabled = running;
    this.codeStopBtn.disabled = !running;

    this.codeStatusEl.classList.toggle('is-running', running);
    this.codeStatusEl.classList.toggle('is-error', !running && Boolean(error));
    if (running) {
      this.codeStatusEl.textContent = 'Выполняется';
    } else if (error) {
      this.codeStatusEl.textContent = 'Ошибка';
    } else {
      this.codeStatusEl.textContent = 'Остановлен';
    }

    if (error) {
      this.codeErrorEl.textContent = error.message;
      this.codeErrorEl.classList.remove('is-hidden');
    } else {
      this.codeErrorEl.textContent = '';
      this.codeErrorEl.classList.add('is-hidden');
    }
  }

  private updateHint(): void {
    if (this.movingComponent) {
      this.hintEl.textContent = 'Клик — переместить сюда · R — повернуть на 90° · Esc / ПКМ — отмена';
    } else if (this.activeKind) {
      this.hintEl.textContent = 'Клик — установить на макетку · R — повернуть на 90° · Esc — отмена';
    } else if (this.drawingWire) {
      this.hintEl.textContent = 'Клик по свободному пину — соединить · Esc / ПКМ — отмена';
    } else if (this.lastSelection.type === 'component') {
      this.hintEl.textContent = 'M — переместить · R — повернуть на 90° · Delete — удалить · Esc — снять выделение';
    } else {
      this.hintEl.textContent =
        'ЛКМ по пину — провод · Колёсико — зум · Drag — вращение · Delete — удалить';
    }
  }
}
