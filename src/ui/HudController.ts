import type { BrandingConfig } from '../bridge/PlatformBridge';
import type { BlocklyPanel } from '../blocks/BlocklyPanel';
import {
  IR_REMOTE_BUTTONS,
  LED_COLORS,
  LED_COLOR_SPECS,
  WIRE_COLORS,
  type CameraPresetId,
  type CodeEditorMode,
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
  getResistorBands,
} from '../utils/resistorColorCode';
import { SerialPlotBuffer } from '../utils/serialPlotter';
import {
  COMPONENT_ICONS,
  TOOLBAR_ICONS,
  type ComponentCategory,
} from './componentIcons';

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
  onTogglePresenter: () => void;
  onToggleProbe: () => void;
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
  onHcsr04DistanceChange: (cm: number) => void;
  onIrObstacleToggle: (detected: boolean) => void;
  onSlideSwitchToggle: () => void;
  onIrRemotePress: (code: number, label: string) => void;
  onCodeRun: (source: string) => void;
  onCodeStop: () => void;
  onCodeChange?: () => void;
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
  private readonly btnServo: HTMLButtonElement;
  private readonly btnHcsr04: HTMLButtonElement;
  private readonly btnIrRx: HTMLButtonElement;
  private readonly btnIrObs: HTMLButtonElement;
  private readonly btnLcd: HTMLButtonElement;
  private readonly btnBat9v: HTMLButtonElement;
  private readonly btnSwitch: HTMLButtonElement;
  private readonly btnMotor: HTMLButtonElement;
  private readonly btnNpn: HTMLButtonElement;
  private readonly btnNeoPixel: HTMLButtonElement;
  private readonly btnLedMetaEl: HTMLElement;
  private readonly btnResistorMetaEl: HTMLElement;
  private readonly dockShellEl: HTMLElement;
  private readonly dockCatTabsEl: HTMLElement;
  private readonly dockTabEls: NodeListOf<HTMLButtonElement>;
  private readonly dockBtnEls: NodeListOf<HTMLButtonElement>;
  private readonly btnDockCollapse: HTMLButtonElement;
  private readonly btnDockCollapseIconEl: HTMLElement;
  private readonly btnDockCollapseLabelEl: HTMLElement;
  private readonly btnSoundToggle: HTMLButtonElement;
  private readonly btnSoundIconEl: HTMLElement;
  private readonly btnSimIconEl: HTMLElement;
  private readonly btnSimLabelEl: HTMLElement;
  private readonly btnD13LabelEl: HTMLElement;
  private readonly btnThemeIconEl: HTMLElement;
  private dockCollapsed = false;
  private isMissionMode = true;
  private readonly btnMove: HTMLButtonElement;
  private readonly btnDelete: HTMLButtonElement;
  private readonly btnHoldButton: HTMLButtonElement;
  private readonly potControlsEl: HTMLElement;
  private readonly potSliderEl: HTMLInputElement;
  private readonly potReadoutEl: HTMLElement;
  private readonly ldrControlsEl: HTMLElement;
  private readonly ldrSliderEl: HTMLInputElement;
  private readonly ldrReadoutEl: HTMLElement;
  private readonly hcsr04ControlsEl: HTMLElement;
  private readonly hcsr04SliderEl: HTMLInputElement;
  private readonly hcsr04ReadoutEl: HTMLElement;
  private readonly btnObstacleToggle: HTMLButtonElement;
  private readonly btnSwitchToggle: HTMLButtonElement;
  private readonly irRemotePanelEl: HTMLElement;
  private readonly irRemoteGridEl: HTMLElement;
  private readonly irRemoteLastEl: HTMLElement;
  private obstacleDetected = false;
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
  private readonly btnPresenterToggle: HTMLButtonElement;
  private readonly btnProbeToggle: HTMLButtonElement;
  private readonly btnModeMission: HTMLButtonElement;
  private readonly brandNameEl: HTMLElement;
  private readonly brandLogoImgEl: HTMLImageElement;
  private readonly brandLogoFallbackEl: HTMLElement;
  private readonly btnModeFree: HTMLButtonElement;

  private readonly btnCodeToggle: HTMLButtonElement;
  private readonly codeDrawerEl: HTMLElement;
  private readonly codeStatusEl: HTMLElement;
  private readonly codeTemplateSelectEl: HTMLSelectElement;
  private readonly codeRunBtn: HTMLButtonElement;
  private readonly codeStopBtn: HTMLButtonElement;
  private readonly codeGutterEl: HTMLElement;
  private readonly codeEditorEl: HTMLTextAreaElement;
  private readonly codeEditorWrapEl: HTMLElement;
  private readonly codeReadonlyPillEl: HTMLElement;
  private readonly blocklyHostEl: HTMLElement;
  private readonly blocklyLoadingEl: HTMLElement;
  private readonly blocklyCanvasEl: HTMLElement;
  private readonly codeDetachConfirmEl: HTMLElement;
  private readonly codeModeTabEls: NodeListOf<HTMLButtonElement>;
  private readonly codeErrorEl: HTMLElement;

  private codeMode: CodeEditorMode = 'text';
  private darkTheme = false;
  private blocklyPanel: BlocklyPanel | null = null;
  private blocklyLoadPromise: Promise<BlocklyPanel | null> | null = null;
  private pendingBlocklyState: Record<string, unknown> | null = null;
  private readonly onCodeChangeCb?: () => void;

  private readonly btnUndo: HTMLButtonElement;
  private readonly btnRedo: HTMLButtonElement;
  private readonly btnProjectSave: HTMLButtonElement;
  private readonly btnProjectLoad: HTMLButtonElement;
  private readonly projectFileInputEl: HTMLInputElement;
  private readonly btnSerialToggle: HTMLButtonElement;
  private readonly btnSerialModeText: HTMLButtonElement;
  private readonly btnSerialModePlot: HTMLButtonElement;
  private readonly btnSerialClear: HTMLButtonElement;
  private readonly serialOutputEl: HTMLElement;
  private readonly serialPlotWrapEl: HTMLElement;
  private readonly serialPlotCanvasEl: HTMLCanvasElement;
  private readonly serialPlotMetaEl: HTMLElement;
  private serialOpen = false;
  private serialViewMode: 'text' | 'plot' = 'text';
  private serialLines: string[] = [''];
  private readonly serialPlotBuffer = new SerialPlotBuffer(100);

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
  private probeMode = false;
  private readonlyMode = false;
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
    this.btnServo = document.getElementById('btn-servo') as HTMLButtonElement;
    this.btnHcsr04 = document.getElementById('btn-hcsr04') as HTMLButtonElement;
    this.btnIrRx = document.getElementById('btn-ir-rx') as HTMLButtonElement;
    this.btnIrObs = document.getElementById('btn-ir-obs') as HTMLButtonElement;
    this.btnLcd = document.getElementById('btn-lcd') as HTMLButtonElement;
    this.btnBat9v = document.getElementById('btn-bat9v') as HTMLButtonElement;
    this.btnSwitch = document.getElementById('btn-switch') as HTMLButtonElement;
    this.btnMotor = document.getElementById('btn-motor') as HTMLButtonElement;
    this.btnNpn = document.getElementById('btn-npn') as HTMLButtonElement;
    this.btnNeoPixel = document.getElementById('btn-neopixel') as HTMLButtonElement;
    this.btnLedMetaEl = document.getElementById('btn-led-meta')!;
    this.btnResistorMetaEl = document.getElementById('btn-resistor-meta')!;
    this.dockShellEl = document.getElementById('dock-shell')!;
    this.dockCatTabsEl = document.getElementById('dock-cat-tabs')!;
    this.dockTabEls = this.dockCatTabsEl.querySelectorAll<HTMLButtonElement>('[data-dock-cat]');
    this.dockBtnEls = document.querySelectorAll<HTMLButtonElement>('.dock-btn[data-kind]');
    this.btnDockCollapse = document.getElementById('btn-dock-collapse') as HTMLButtonElement;
    this.btnDockCollapseIconEl = this.btnDockCollapse.querySelector<HTMLElement>('.btn-icon')!;
    this.btnDockCollapseLabelEl = this.btnDockCollapse.querySelector<HTMLElement>('.btn-label')!;
    this.btnSoundToggle = document.getElementById('btn-sound-toggle') as HTMLButtonElement;
    this.btnSoundIconEl = this.btnSoundToggle.querySelector<HTMLElement>('.btn-icon')!;
    this.btnMove = document.getElementById('btn-move') as HTMLButtonElement;
    this.btnDelete = document.getElementById('btn-delete') as HTMLButtonElement;
    this.btnHoldButton = document.getElementById('btn-hold-button') as HTMLButtonElement;
    this.potControlsEl = document.getElementById('pot-controls')!;
    this.potSliderEl = document.getElementById('pot-slider') as HTMLInputElement;
    this.potReadoutEl = document.getElementById('pot-readout')!;
    this.ldrControlsEl = document.getElementById('ldr-controls')!;
    this.ldrSliderEl = document.getElementById('ldr-slider') as HTMLInputElement;
    this.ldrReadoutEl = document.getElementById('ldr-readout')!;
    this.hcsr04ControlsEl = document.getElementById('hcsr04-controls')!;
    this.hcsr04SliderEl = document.getElementById('hcsr04-slider') as HTMLInputElement;
    this.hcsr04ReadoutEl = document.getElementById('hcsr04-readout')!;
    this.btnObstacleToggle = document.getElementById('btn-obstacle-toggle') as HTMLButtonElement;
    this.btnSwitchToggle = document.getElementById('btn-switch-toggle') as HTMLButtonElement;
    this.irRemotePanelEl = document.getElementById('ir-remote-panel')!;
    this.irRemoteGridEl = document.getElementById('ir-remote-grid')!;
    this.irRemoteLastEl = document.getElementById('ir-remote-last')!;
    this.ledColorControlsEl = document.getElementById('led-color-controls')!;
    this.resistorControlsEl = document.getElementById('resistor-controls')!;
    this.resistorPresetsEl = document.getElementById('resistor-presets')!;
    this.resistorCustomEl = document.getElementById('resistor-custom')!;
    this.resistorInputEl = document.getElementById('resistor-custom-val') as HTMLInputElement;
    this.btnResistorUnit = document.getElementById('btn-resistor-unit') as HTMLButtonElement;
    const btnResistorApply = document.getElementById('btn-resistor-apply') as HTMLButtonElement;
    this.btnSimToggle = document.getElementById('btn-sim-toggle') as HTMLButtonElement;
    this.btnSimIconEl = this.btnSimToggle.querySelector<HTMLElement>('.btn-icon')!;
    this.btnSimLabelEl = this.btnSimToggle.querySelector<HTMLElement>('.btn-label')!;
    this.btnD13Toggle = document.getElementById('btn-d13-toggle') as HTMLButtonElement;
    this.btnD13LabelEl = this.btnD13Toggle.querySelector<HTMLElement>('.btn-label')!;
    this.btnClearBoard = document.getElementById('btn-clear-board') as HTMLButtonElement;
    this.btnRepairTop = document.getElementById('btn-repair-top') as HTMLButtonElement;
    this.btnEcoToggle = document.getElementById('btn-eco-toggle') as HTMLButtonElement;
    this.btnThemeToggle = document.getElementById('btn-theme-toggle') as HTMLButtonElement;
    this.btnThemeIconEl = this.btnThemeToggle.querySelector<HTMLElement>('.btn-icon')!;
    this.btnPresenterToggle = document.getElementById('btn-presenter-toggle') as HTMLButtonElement;
    this.btnProbeToggle = document.getElementById('btn-probe-toggle') as HTMLButtonElement;
    this.btnModeMission = document.getElementById('btn-mode-mission') as HTMLButtonElement;
    this.brandNameEl = document.getElementById('brand-name')!;
    this.brandLogoImgEl = document.getElementById('brand-logo-img') as HTMLImageElement;
    this.brandLogoFallbackEl = document.getElementById('brand-logo-fallback')!;
    this.brandLogoImgEl.addEventListener('error', () => {
      this.brandLogoImgEl.classList.add('is-hidden');
      this.brandLogoFallbackEl.classList.remove('is-hidden');
    });
    this.btnModeFree = document.getElementById('btn-mode-free') as HTMLButtonElement;

    this.btnCodeToggle = document.getElementById('btn-code-toggle') as HTMLButtonElement;
    this.codeDrawerEl = document.getElementById('code-drawer')!;
    this.codeStatusEl = document.getElementById('code-status')!;
    this.codeTemplateSelectEl = document.getElementById('code-template-select') as HTMLSelectElement;
    this.codeRunBtn = document.getElementById('btn-code-run') as HTMLButtonElement;
    this.codeStopBtn = document.getElementById('btn-code-stop') as HTMLButtonElement;
    this.codeGutterEl = document.getElementById('code-gutter')!;
    this.codeEditorEl = document.getElementById('code-editor') as HTMLTextAreaElement;
    this.codeEditorWrapEl = document.getElementById('code-editor-wrap')!;
    this.codeReadonlyPillEl = document.getElementById('code-readonly-pill')!;
    this.blocklyHostEl = document.getElementById('blockly-host')!;
    this.blocklyLoadingEl = document.getElementById('blockly-loading')!;
    this.blocklyCanvasEl = document.getElementById('blockly-canvas')!;
    this.codeDetachConfirmEl = document.getElementById('code-detach-confirm')!;
    this.codeModeTabEls = document.querySelectorAll<HTMLButtonElement>('[data-code-mode]');
    this.codeErrorEl = document.getElementById('code-error')!;
    this.onCodeChangeCb = actions.onCodeChange;
    const codeCloseBtn = document.getElementById('btn-code-close') as HTMLButtonElement;
    const detachConfirmBtn = document.getElementById('btn-detach-confirm') as HTMLButtonElement;
    const detachCancelBtn = document.getElementById('btn-detach-cancel') as HTMLButtonElement;

    this.btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
    this.btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
    this.btnProjectSave = document.getElementById('btn-project-save') as HTMLButtonElement;
    this.btnProjectLoad = document.getElementById('btn-project-load') as HTMLButtonElement;
    this.projectFileInputEl = document.getElementById('project-file-input') as HTMLInputElement;
    this.btnSerialToggle = document.getElementById('btn-serial-toggle') as HTMLButtonElement;
    this.btnSerialModeText = document.getElementById('btn-serial-mode-text') as HTMLButtonElement;
    this.btnSerialModePlot = document.getElementById('btn-serial-mode-plot') as HTMLButtonElement;
    this.btnSerialClear = document.getElementById('btn-serial-clear') as HTMLButtonElement;
    this.serialOutputEl = document.getElementById('serial-output')!;
    this.serialPlotWrapEl = document.getElementById('serial-plot-wrap')!;
    this.serialPlotCanvasEl = document.getElementById('serial-plot-canvas') as HTMLCanvasElement;
    this.serialPlotMetaEl = document.getElementById('serial-plot-meta')!;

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
    this.btnServo.addEventListener('click', () => actions.onToggleComponent('servo'));
    this.btnHcsr04.addEventListener('click', () => actions.onToggleComponent('hcsr04'));
    this.btnIrRx.addEventListener('click', () => actions.onToggleComponent('ir_receiver'));
    this.btnIrObs.addEventListener('click', () => actions.onToggleComponent('ir_obstacle'));
    this.btnLcd.addEventListener('click', () => actions.onToggleComponent('lcd1602'));
    this.btnBat9v.addEventListener('click', () => actions.onToggleComponent('battery_9v'));
    this.btnSwitch.addEventListener('click', () => actions.onToggleComponent('slide_switch'));
    this.btnMotor.addEventListener('click', () => actions.onToggleComponent('dc_motor'));
    this.btnNpn.addEventListener('click', () => actions.onToggleComponent('transistor_npn'));
    this.btnNeoPixel.addEventListener('click', () => actions.onToggleComponent('neopixel_8'));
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

    this.hcsr04SliderEl.addEventListener('input', () => {
      const cm = Number(this.hcsr04SliderEl.value);
      this.hcsr04ReadoutEl.textContent = `${Math.round(cm)} см`;
      actions.onHcsr04DistanceChange(cm);
    });

    this.btnObstacleToggle.addEventListener('click', () => {
      this.obstacleDetected = !this.obstacleDetected;
      this.syncObstacleBtn();
      actions.onIrObstacleToggle(this.obstacleDetected);
    });
    this.btnSwitchToggle.addEventListener('click', () => actions.onSlideSwitchToggle());

    for (const spec of IR_REMOTE_BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ir-key-btn';
      if (spec.id === 'power') btn.classList.add('is-power');
      else if (spec.id === 'ok') btn.classList.add('is-ok');
      else if (spec.id === '0') btn.classList.add('is-zero');
      btn.textContent = spec.label;
      btn.title = `Код 0x${spec.code.toString(16).toUpperCase().padStart(2, '0')}`;
      btn.addEventListener('click', () => {
        this.irRemoteLastEl.textContent = `0x${spec.code.toString(16).toUpperCase().padStart(2, '0')}`;
        actions.onIrRemotePress(spec.code, spec.label);
      });
      this.irRemoteGridEl.appendChild(btn);
    }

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
    this.btnPresenterToggle.addEventListener('click', () => actions.onTogglePresenter());
    this.btnProbeToggle.addEventListener('click', () => actions.onToggleProbe());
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
      if (nextOpen && this.codeMode !== 'text') {
        requestAnimationFrame(() => this.blocklyPanel?.resize());
      }
    };
    this.btnCodeToggle.addEventListener('click', () => toggleCodeDrawer());
    codeCloseBtn.addEventListener('click', () => toggleCodeDrawer(false));

    this.codeModeTabEls.forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.codeMode as CodeEditorMode;
        this.requestCodeMode(mode);
      });
    });

    detachConfirmBtn.addEventListener('click', () => {
      this.codeDetachConfirmEl.classList.add('is-hidden');
      this.applyCodeMode('text');
      actions.onCodeChange?.();
    });
    detachCancelBtn.addEventListener('click', () => {
      this.codeDetachConfirmEl.classList.add('is-hidden');
    });

    this.codeTemplateSelectEl.addEventListener('change', () => {
      const found = SKETCH_TEMPLATES.find((t) => t.id === this.codeTemplateSelectEl.value);
      if (!found) return;
      this.codeErrorEl.classList.add('is-hidden');
      this.codeErrorEl.textContent = '';
      if (this.codeMode !== 'text' && this.blocklyPanel) {
        this.blocklyPanel.loadPreset(found.id);
      } else {
        this.codeEditorEl.value = found.code;
        this.updateCodeGutter();
        if (this.codeMode !== 'text') {
          this.pendingBlocklyState = null;
        }
      }
      actions.onCodeChange?.();
    });

    this.codeEditorEl.addEventListener('input', () => {
      this.updateCodeGutter();
      actions.onCodeChange?.();
    });
    this.codeEditorEl.addEventListener('scroll', () => {
      this.codeGutterEl.scrollTop = this.codeEditorEl.scrollTop;
    });
    this.codeEditorEl.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Tab' || this.readonlyMode || this.codeMode === 'blocks_text') return;
      ev.preventDefault();
      const start = this.codeEditorEl.selectionStart;
      const end = this.codeEditorEl.selectionEnd;
      const val = this.codeEditorEl.value;
      this.codeEditorEl.value = `${val.slice(0, start)}  ${val.slice(end)}`;
      this.codeEditorEl.selectionStart = this.codeEditorEl.selectionEnd = start + 2;
      this.updateCodeGutter();
      actions.onCodeChange?.();
    });

    this.codeRunBtn.addEventListener('click', () => {
      const source =
        this.codeMode !== 'text' && this.blocklyPanel
          ? this.blocklyPanel.generateCode()
          : this.codeEditorEl.value;
      if (this.codeMode !== 'text' && this.blocklyPanel) {
        this.codeEditorEl.value = source;
        this.updateCodeGutter();
      }
      actions.onCodeRun(source);
    });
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
    this.btnSerialModeText.addEventListener('click', () => this.setSerialViewMode('text'));
    this.btnSerialModePlot.addEventListener('click', () => this.setSerialViewMode('plot'));
    this.btnSerialClear.addEventListener('click', () => this.clearSerial());

    // Hydrate CAD/EDA component SVG icons into the dock rail
    this.dockBtnEls.forEach((btn) => {
      const kind = btn.dataset.kind as ComponentKind | undefined;
      const iconEl = btn.querySelector<HTMLElement>('.dock-icon');
      if (kind && iconEl && COMPONENT_ICONS[kind]) {
        iconEl.innerHTML = COMPONENT_ICONS[kind];
      }
    });

    // Hydrate dynamic toolbar SVG icons
    this.btnSimIconEl.innerHTML = TOOLBAR_ICONS.play;
    this.btnSoundIconEl.innerHTML = TOOLBAR_ICONS.soundOn;
    this.btnThemeIconEl.innerHTML = TOOLBAR_ICONS.moon;
    this.btnDockCollapseIconEl.innerHTML = TOOLBAR_ICONS.chevronDown;

    // Dock category tabs
    this.dockTabEls.forEach((tab) => {
      tab.addEventListener('click', () => {
        const cat = (tab.dataset.dockCat as ComponentCategory) || 'all';
        this.setDockCategory(cat);
      });
    });

    // Dock collapse toggle
    this.btnDockCollapse.addEventListener('click', () => {
      this.dockCollapsed = !this.dockCollapsed;
      this.dockShellEl.classList.toggle('is-collapsed', this.dockCollapsed);
      this.btnDockCollapse.setAttribute('aria-expanded', String(!this.dockCollapsed));
      this.btnDockCollapseLabelEl.textContent = this.dockCollapsed ? 'Детали' : 'Свернуть';
      this.btnDockCollapseIconEl.innerHTML = this.dockCollapsed
        ? TOOLBAR_ICONS.chevronUp
        : TOOLBAR_ICONS.chevronDown;
    });

    this.syncResistorIconBands(this.activeResistorOhms);
    this.syncLedIconColor(this.activeLedColor);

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
    this.isMissionMode = isMission;
    this.btnModeMission.classList.toggle('is-active', isMission);
    this.btnModeFree.classList.toggle('is-active', !isMission);
    this.missionCardEl.classList.toggle('is-hidden', !isMission);
    this.btnClearBoard.classList.toggle('is-hidden', isMission);
    if (isMission) {
      this.setDockCategory('all');
    } else {
      this.setAllowedComponents([
        'led',
        'resistor',
        'button',
        'buzzer',
        'potentiometer',
        'ldr',
        'rgb_led',
        'servo',
        'hcsr04',
        'ir_receiver',
        'ir_obstacle',
        'lcd1602',
        'battery_9v',
        'slide_switch',
        'dc_motor',
        'transistor_npn',
        'neopixel_8',
      ]);
      this.hideVictory();
    }
  }

  private setDockCategory(category: ComponentCategory): void {
    this.dockTabEls.forEach((tab) => {
      const active = tab.dataset.dockCat === category;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    this.dockBtnEls.forEach((btn) => {
      const match = category === 'all' || btn.dataset.cat === category;
      btn.classList.toggle('is-cat-hidden', !match);
    });
    if (this.dockCollapsed) {
      this.dockCollapsed = false;
      this.dockShellEl.classList.remove('is-collapsed');
      this.btnDockCollapse.setAttribute('aria-expanded', 'true');
      this.btnDockCollapseLabelEl.textContent = 'Свернуть';
      this.btnDockCollapseIconEl.innerHTML = TOOLBAR_ICONS.chevronDown;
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
      [this.btnServo, 'servo'],
      [this.btnHcsr04, 'hcsr04'],
      [this.btnIrRx, 'ir_receiver'],
      [this.btnIrObs, 'ir_obstacle'],
      [this.btnLcd, 'lcd1602'],
      [this.btnBat9v, 'battery_9v'],
      [this.btnSwitch, 'slide_switch'],
      [this.btnMotor, 'dc_motor'],
      [this.btnNpn, 'transistor_npn'],
      [this.btnNeoPixel, 'neopixel_8'],
    ];
    if (this.isMissionMode) {
      this.setDockCategory('all');
    }
    this.dockCatTabsEl.classList.toggle('is-hidden', this.isMissionMode && allowed.length <= 6);
    for (const [btn, kind] of map) {
      const ok = allowed.includes(kind);
      btn.disabled = !ok;
      btn.classList.toggle('is-mission-hidden', this.isMissionMode && !ok);
      btn.title = ok ? '' : 'В этой миссии компонент не требуется';
    }
  }

  setSoundMuted(muted: boolean): void {
    this.btnSoundIconEl.innerHTML = muted ? TOOLBAR_ICONS.soundOff : TOOLBAR_ICONS.soundOn;
    this.btnSoundToggle.classList.toggle('is-muted', muted);
    this.btnSoundToggle.title = muted ? 'Включить звук пищалки' : 'Выключить звук пищалки';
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
    this.tooltipEl.classList.toggle('is-probe', Boolean(state.isProbe));
    this.tooltipEl.style.transform = `translate(${Math.round(state.screenX + 14)}px, ${Math.round(state.screenY - 12)}px)`;
    this.tooltipEl.classList.add('is-visible');
  }

  setAllowedResistors(presets: readonly number[], allowCustom: boolean): void {
    this.allowedResistors = presets.length > 0 ? presets : RESISTOR_PRESETS;
    this.allowCustomResistor = allowCustom;
    this.resistorCustomEl.classList.toggle('is-hidden', !allowCustom);
    this.renderResistorPresets();
  }

  private syncResistorIconBands(ohms: number): void {
    const [b1, b2, b3, b4] = getResistorBands(ohms);
    this.btnResistor.style.setProperty('--r-b1', b1);
    this.btnResistor.style.setProperty('--r-b2', b2);
    this.btnResistor.style.setProperty('--r-b3', b3);
    this.btnResistor.style.setProperty('--r-b4', b4);
  }

  private syncLedIconColor(color: LedColorId): void {
    this.btnLed.style.setProperty('--led-icon-color', LED_COLOR_SPECS[color].baseHex);
  }

  setActiveResistorOhms(ohms: number): void {
    this.activeResistorOhms = clampResistance(ohms);
    this.btnResistorMetaEl.textContent = formatResistance(this.activeResistorOhms);
    this.syncResistorIconBands(this.activeResistorOhms);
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
    this.btnLedMetaEl.textContent = LED_COLOR_SPECS[color].label;
    this.syncLedIconColor(color);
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
    this.btnServo.classList.toggle('is-active', kind === 'servo');
    this.btnHcsr04.classList.toggle('is-active', kind === 'hcsr04');
    this.btnIrRx.classList.toggle('is-active', kind === 'ir_receiver');
    this.btnIrObs.classList.toggle('is-active', kind === 'ir_obstacle');
    this.btnLcd.classList.toggle('is-active', kind === 'lcd1602');
    this.btnBat9v.classList.toggle('is-active', kind === 'battery_9v');
    this.btnSwitch.classList.toggle('is-active', kind === 'slide_switch');
    this.btnMotor.classList.toggle('is-active', kind === 'dc_motor');
    this.btnNpn.classList.toggle('is-active', kind === 'transistor_npn');
    this.btnNeoPixel.classList.toggle('is-active', kind === 'neopixel_8');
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

  setProbeMode(active: boolean): void {
    this.probeMode = active;
    this.btnProbeToggle.classList.toggle('is-active', active);
    this.btnProbeToggle.setAttribute('aria-pressed', String(active));
    this.updateHint();
  }

  setPresenterMode(enabled: boolean): void {
    document.documentElement.dataset.presenter = enabled ? '1' : '';
    this.btnPresenterToggle.classList.toggle('is-active', enabled);
    this.btnPresenterToggle.setAttribute('aria-pressed', String(enabled));
  }

  applyBranding(branding: BrandingConfig): void {
    const rootStyle = document.documentElement.style;
    if (branding.primaryColor) {
      rootStyle.setProperty('--brand-primary', branding.primaryColor);
      rootStyle.setProperty(
        '--brand-primary-hover',
        `color-mix(in srgb, ${branding.primaryColor} 82%, #000000)`,
      );
    }
    if (branding.accentColor) {
      rootStyle.setProperty('--brand-accent', branding.accentColor);
    }
    if (branding.schoolName) {
      this.brandNameEl.textContent = branding.schoolName;
    }
    if (branding.logoUrl) {
      this.brandLogoImgEl.src = branding.logoUrl;
      this.brandLogoImgEl.classList.remove('is-hidden');
      this.brandLogoFallbackEl.classList.add('is-hidden');
    }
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

  private syncObstacleBtn(): void {
    this.btnObstacleToggle.classList.toggle('is-active', this.obstacleDetected);
    this.btnObstacleToggle.textContent = this.obstacleDetected
      ? '🧱 Препятствие: Есть'
      : '🧱 Препятствие: Нет';
  }

  private syncSelectionBar(): void {
    if (this.movingComponent) {
      this.selectionBarEl.classList.remove('is-visible');
      this.irRemotePanelEl.classList.add('is-hidden');
      return;
    }
    const state = this.lastSelection;
    this.potControlsEl.classList.add('is-hidden');
    this.ldrControlsEl.classList.add('is-hidden');
    this.hcsr04ControlsEl.classList.add('is-hidden');
    this.btnObstacleToggle.classList.add('is-hidden');
    this.btnSwitchToggle.classList.add('is-hidden');
    this.irRemotePanelEl.classList.add('is-hidden');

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
      } else if (state.kind === 'hcsr04') {
        const cm = Math.round(state.distanceCm ?? 100);
        this.hcsr04SliderEl.value = String(cm);
        this.hcsr04ReadoutEl.textContent = `${cm} см`;
        this.hcsr04ControlsEl.classList.remove('is-hidden');
      } else if (state.kind === 'ir_obstacle') {
        this.obstacleDetected = Boolean(state.obstacleDetected);
        this.syncObstacleBtn();
        this.btnObstacleToggle.classList.remove('is-hidden');
      } else if (state.kind === 'ir_receiver') {
        this.irRemotePanelEl.classList.remove('is-hidden');
      } else if (state.kind === 'slide_switch') {
        const pos = state.switchPosition === 1 ? 1 : 0;
        this.btnSwitchToggle.textContent = `🔀 Положение: ${pos + 1}`;
        this.btnSwitchToggle.classList.toggle('is-pos-2', pos === 1);
        this.btnSwitchToggle.classList.remove('is-hidden');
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
    this.btnSimIconEl.innerHTML = state.running ? TOOLBAR_ICONS.stop : TOOLBAR_ICONS.play;
    this.btnSimLabelEl.textContent = state.running ? 'Стоп' : 'Старт';
    this.btnSimToggle.title = state.running ? 'Остановить симуляцию' : 'Запустить симуляцию';
    this.btnSimToggle.classList.toggle('is-running', state.running);

    this.btnD13LabelEl.textContent = state.d13High ? 'D13: HIGH' : 'D13: LOW';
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
    this.darkTheme = enabled;
    document.documentElement.dataset.theme = enabled ? 'dark' : 'light';
    this.btnThemeIconEl.innerHTML = enabled ? TOOLBAR_ICONS.sun : TOOLBAR_ICONS.moon;
    this.btnThemeToggle.classList.toggle('is-active', enabled);
    this.btnThemeToggle.setAttribute('aria-pressed', String(enabled));
    this.btnThemeToggle.title = enabled
      ? 'Переключить на светлую тему'
      : 'Переключить на тёмную тему';
    this.blocklyPanel?.setTheme(enabled);
  }

  setEmbedMode(enabled: boolean): void {
    document.documentElement.dataset.embed = enabled ? '1' : '';
  }

  setReadonly(enabled: boolean): void {
    this.readonlyMode = enabled;
    document.documentElement.dataset.readonly = enabled ? '1' : '';
    this.codeEditorEl.readOnly = enabled || this.codeMode === 'blocks_text';
    this.codeTemplateSelectEl.disabled = enabled;
    this.blocklyPanel?.setReadonly(enabled);
    this.updateHint();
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

  private requestCodeMode(mode: CodeEditorMode): void {
    if (mode === this.codeMode) {
      this.codeDetachConfirmEl.classList.add('is-hidden');
      return;
    }
    if (mode === 'text' && this.codeMode !== 'text' && !this.readonlyMode) {
      // Warn just like Tinkercad before detaching manual C++ edits from blocks
      this.codeDetachConfirmEl.classList.remove('is-hidden');
      return;
    }
    this.codeDetachConfirmEl.classList.add('is-hidden');
    this.applyCodeMode(mode);
    this.onCodeChangeCb?.();
  }

  private applyCodeMode(mode: CodeEditorMode): void {
    this.codeMode = mode;
    this.codeDetachConfirmEl.classList.add('is-hidden');

    this.codeModeTabEls.forEach((tab) => {
      const active = tab.dataset.codeMode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });

    this.codeDrawerEl.classList.toggle('mode-blocks', mode === 'blocks');
    this.codeDrawerEl.classList.toggle('mode-blocks-text', mode === 'blocks_text');

    const showBlocks = mode !== 'text';
    const showText = mode !== 'blocks';
    this.blocklyHostEl.classList.toggle('is-hidden', !showBlocks);
    this.codeEditorWrapEl.classList.toggle('is-hidden', !showText);
    this.codeReadonlyPillEl.classList.toggle('is-hidden', mode !== 'blocks_text');
    this.codeEditorEl.readOnly = this.readonlyMode || mode === 'blocks_text';

    if (showBlocks) {
      void this.ensureBlocklyLoaded().then((panel) => {
        if (!panel) return;
        panel.setTheme(this.darkTheme);
        panel.setReadonly(this.readonlyMode);
        requestAnimationFrame(() => panel.resize());
      });
    }
  }

  private ensureBlocklyLoaded(): Promise<BlocklyPanel | null> {
    if (this.blocklyPanel) return Promise.resolve(this.blocklyPanel);
    if (this.blocklyLoadPromise) return this.blocklyLoadPromise;

    this.blocklyLoadingEl.classList.remove('is-hidden');
    this.blocklyLoadPromise = import('../blocks/BlocklyPanel')
      .then(({ BlocklyPanel }) => {
        const panel = new BlocklyPanel(this.blocklyCanvasEl, {
          dark: this.darkTheme,
          readonly: this.readonlyMode,
          initialState: this.pendingBlocklyState,
          initialTemplateId: this.codeTemplateSelectEl.value || 'blink',
          onChange: (code, state) => {
            this.pendingBlocklyState = state;
            this.codeEditorEl.value = code;
            this.updateCodeGutter();
            this.onCodeChangeCb?.();
          },
        });
        this.blocklyPanel = panel;
        this.blocklyLoadingEl.classList.add('is-hidden');
        requestAnimationFrame(() => panel.resize());
        return panel;
      })
      .catch((err) => {
        console.error('[HudController] Failed to lazy-load Blockly:', err);
        this.blocklyLoadingEl.textContent = 'Не удалось загрузить редактор блоков.';
        this.blocklyLoadPromise = null;
        return null;
      });
    return this.blocklyLoadPromise;
  }

  getCode(): string {
    return this.codeMode !== 'text' && this.blocklyPanel
      ? this.blocklyPanel.generateCode()
      : this.codeEditorEl.value;
  }

  getCodeMode(): CodeEditorMode {
    return this.codeMode;
  }

  getBlocklyState(): Record<string, unknown> | null {
    return this.blocklyPanel ? this.blocklyPanel.getState() : this.pendingBlocklyState;
  }

  setCode(code: string): void {
    this.codeEditorEl.value = code;
    this.updateCodeGutter();
    this.codeErrorEl.textContent = '';
    this.codeErrorEl.classList.add('is-hidden');
  }

  setProjectCodeState(
    code: string,
    codeMode?: CodeEditorMode,
    blocklyState?: Record<string, unknown> | null,
  ): void {
    this.setCode(code);
    if (blocklyState !== undefined) {
      this.pendingBlocklyState = blocklyState;
      if (this.blocklyPanel && blocklyState) {
        this.blocklyPanel.loadState(blocklyState);
      }
    }
    const targetMode: CodeEditorMode = codeMode ?? 'text';
    this.applyCodeMode(targetMode);
  }

  setHistoryState(canUndo: boolean, canRedo: boolean): void {
    this.btnUndo.disabled = !canUndo;
    this.btnRedo.disabled = !canRedo;
  }

  setSerialOpen(open: boolean): void {
    this.serialOpen = open;
    this.serialOutputEl.classList.toggle('is-hidden', !open || this.serialViewMode !== 'text');
    this.serialPlotWrapEl.classList.toggle('is-hidden', !open || this.serialViewMode !== 'plot');
    this.btnSerialToggle.setAttribute('aria-expanded', String(open));
    this.btnSerialToggle.textContent = open
      ? '📟 Монитор порта ▾'
      : '📟 Монитор порта ▸';
    if (open && this.serialViewMode === 'plot') {
      this.renderSerialPlot();
    }
  }

  setSerialViewMode(mode: 'text' | 'plot'): void {
    this.serialViewMode = mode;
    this.btnSerialModeText.classList.toggle('is-active', mode === 'text');
    this.btnSerialModeText.setAttribute('aria-selected', String(mode === 'text'));
    this.btnSerialModePlot.classList.toggle('is-active', mode === 'plot');
    this.btnSerialModePlot.setAttribute('aria-selected', String(mode === 'plot'));
    this.setSerialOpen(true);
  }

  clearSerial(): void {
    this.serialLines = [''];
    this.serialOutputEl.textContent = '';
    this.serialPlotBuffer.clear();
    if (this.serialOpen && this.serialViewMode === 'plot') {
      this.renderSerialPlot();
    }
  }

  appendSerial(text: string, newline: boolean): void {
    if (!this.serialOpen) {
      this.setSerialOpen(true);
    }
    const parts = text.split('\n');
    let addedPlotSample = false;
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        const finishedLine = this.serialLines[this.serialLines.length - 1];
        if (this.serialPlotBuffer.pushLine(finishedLine) !== null) {
          addedPlotSample = true;
        }
        this.serialLines.push('');
      }
      this.serialLines[this.serialLines.length - 1] += parts[i];
    }
    if (newline) {
      const finishedLine = this.serialLines[this.serialLines.length - 1];
      if (this.serialPlotBuffer.pushLine(finishedLine) !== null) {
        addedPlotSample = true;
      }
      this.serialLines.push('');
    }
    // Cap buffer at 200 lines to keep the browser snappy
    const maxLines = 200;
    if (this.serialLines.length > maxLines) {
      this.serialLines = this.serialLines.slice(this.serialLines.length - maxLines);
    }
    this.serialOutputEl.textContent = this.serialLines.join('\n');
    this.serialOutputEl.scrollTop = this.serialOutputEl.scrollHeight;
    if (addedPlotSample && this.serialViewMode === 'plot') {
      this.renderSerialPlot();
    }
  }

  private renderSerialPlot(): void {
    const canvas = this.serialPlotCanvasEl;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const padL = 38;
    const padR = 8;
    const padT = 8;
    const padB = 10;
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);

    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, w, h);

    const samples = this.serialPlotBuffer.getSamples();
    const { min, max, last } = this.serialPlotBuffer.getRange();

    // Subtle horizontal oscilloscope grid + auto-scaled Y labels
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));
    for (let i = 0; i <= 2; i++) {
      const frac = i / 2;
      const y = padT + frac * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      const labelVal = max - frac * (max - min);
      ctx.fillText(fmt(labelVal), padL - 5, y);
    }

    if (samples.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText('Нет числовых значений', padL + plotW / 2, padT + plotH / 2);
      this.serialPlotMetaEl.textContent = 'Ожидание числовых данных (Serial.println)…';
      return;
    }

    const span = Math.max(1e-6, max - min);
    const stepX = samples.length > 1 ? plotW / (samples.length - 1) : 0;
    const xOf = (i: number) => (samples.length === 1 ? padL + plotW : padL + i * stepX);
    const yOf = (v: number) => padT + ((max - v) / span) * plotH;

    // Subtle fill area under signal line
    ctx.beginPath();
    ctx.moveTo(xOf(0), padT + plotH);
    for (let i = 0; i < samples.length; i++) {
      ctx.lineTo(xOf(i), yOf(samples[i]));
    }
    ctx.lineTo(xOf(samples.length - 1), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fill();

    // Signal polyline
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const x = xOf(i);
      const y = yOf(samples[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Latest sample marker dot
    const lastIdx = samples.length - 1;
    ctx.beginPath();
    ctx.arc(xOf(lastIdx), yOf(samples[lastIdx]), 3, 0, Math.PI * 2);
    ctx.fillStyle = '#4ade80';
    ctx.fill();

    let rawMin = samples[0];
    let rawMax = samples[0];
    for (const v of samples) {
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }
    this.serialPlotMetaEl.textContent = `Последнее: ${fmt(last!)} · Мин: ${fmt(rawMin)} · Макс: ${fmt(rawMax)} (${samples.length}/100)`;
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
    if (this.probeMode) {
      this.hintEl.textContent = 'Режим щупа (V) · Наведите на пин, деталь или провод · Esc / ПКМ — выход';
    } else if (this.readonlyMode) {
      this.hintEl.textContent = 'Режим просмотра · Колёсико — зум · Drag — вращение · V — щуп';
    } else if (this.movingComponent) {
      this.hintEl.textContent = 'Клик — переместить сюда · R — повернуть на 90° · Esc / ПКМ — отмена';
    } else if (this.activeKind) {
      this.hintEl.textContent = 'Клик — установить на макетку · R — повернуть на 90° · Esc — отмена';
    } else if (this.drawingWire) {
      this.hintEl.textContent = 'Клик по столу — точка изгиба · По пину — соединить · Backspace — отменить изгиб · Esc — отмена';
    } else if (this.lastSelection.type === 'component') {
      this.hintEl.textContent = 'M — переместить · R — повернуть на 90° · Delete — удалить · Esc — снять выделение';
    } else {
      this.hintEl.textContent =
        'ЛКМ по пину — провод · Колёсико — зум · Drag — вращение · Delete — удалить';
    }
  }
}
