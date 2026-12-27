import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as RuLocale from 'blockly/msg/ru';
import { ARDUINO_TOOLBOX, registerArduinoBlocks } from './arduinoBlocks';
import { generateArduinoCode } from './arduinoGenerator';
import { BLOCKLY_PRESETS } from './blocklyPresets';

// Apply Russian localization once on lazy module load
Blockly.setLocale(RuLocale as unknown as Record<string, string>);
registerArduinoBlocks();

const ARDUINO_LIGHT_THEME = Blockly.Theme.defineTheme('arduino_light', {
  name: 'arduino_light',
  base: Blockly.Themes.Classic,
  componentStyles: {
    workspaceBackgroundColour: '#f6f5fa',
    toolboxBackgroundColour: '#eeebf7',
    toolboxForegroundColour: '#1a162b',
    flyoutBackgroundColour: '#ffffff',
    flyoutForegroundColour: '#1a162b',
    flyoutOpacity: 0.96,
    scrollbarColour: '#b7aed4',
    insertionMarkerColour: '#833ae0',
    insertionMarkerOpacity: 0.45,
    scrollbarOpacity: 0.6,
    cursorColour: '#833ae0',
  },
});

const ARDUINO_DARK_THEME = Blockly.Theme.defineTheme('arduino_dark', {
  name: 'arduino_dark',
  base: Blockly.Themes.Classic,
  componentStyles: {
    workspaceBackgroundColour: '#161522',
    toolboxBackgroundColour: '#1e1c2e',
    toolboxForegroundColour: '#f3f2fa',
    flyoutBackgroundColour: '#252339',
    flyoutForegroundColour: '#f3f2fa',
    flyoutOpacity: 0.96,
    scrollbarColour: '#5b547d',
    insertionMarkerColour: '#a78bfa',
    insertionMarkerOpacity: 0.5,
    scrollbarOpacity: 0.65,
    cursorColour: '#a78bfa',
  },
});

export interface BlocklyPanelOptions {
  dark: boolean;
  readonly: boolean;
  initialState?: Record<string, unknown> | null;
  initialTemplateId?: string;
  onChange: (code: string, state: Record<string, unknown>) => void;
}

const RELEVANT_EVENTS = new Set<string>([
  Blockly.Events.BLOCK_CREATE,
  Blockly.Events.BLOCK_DELETE,
  Blockly.Events.BLOCK_MOVE,
  Blockly.Events.BLOCK_CHANGE,
  Blockly.Events.VAR_CREATE,
  Blockly.Events.VAR_DELETE,
  Blockly.Events.VAR_RENAME,
]);

/**
 * Lazy-loaded browser Blockly workspace panel (never statically imported by main entry).
 */
export class BlocklyPanel {
  private workspace!: Blockly.WorkspaceSvg;
  private dark: boolean;
  private readonlyMode: boolean;
  private suppressEvents = false;
  private readonly onChange: (code: string, state: Record<string, unknown>) => void;
  private readonly changeListener = (ev: Blockly.Events.Abstract) => {
    if (this.suppressEvents) return;
    if (ev.isUiEvent || !ev.type || !RELEVANT_EVENTS.has(ev.type)) return;
    this.emitCurrent();
  };

  constructor(
    private readonly container: HTMLElement,
    options: BlocklyPanelOptions,
  ) {
    this.dark = options.dark;
    this.readonlyMode = options.readonly;
    this.onChange = options.onChange;

    this.injectWorkspace();
    const stateToLoad =
      options.initialState ??
      BLOCKLY_PRESETS[options.initialTemplateId ?? 'blink'] ??
      BLOCKLY_PRESETS.blink;
    this.loadState(stateToLoad);
  }

  private injectWorkspace(): void {
    this.container.innerHTML = '';
    this.workspace = Blockly.inject(this.container, {
      renderer: 'zelos',
      theme: this.dark ? ARDUINO_DARK_THEME : ARDUINO_LIGHT_THEME,
      toolbox: this.readonlyMode ? undefined : ARDUINO_TOOLBOX,
      readOnly: this.readonlyMode,
      trashcan: !this.readonlyMode,
      sounds: false,
      grid: {
        spacing: 20,
        length: 2,
        colour: this.dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(100, 116, 139, 0.22)',
        snap: true,
      },
      zoom: {
        controls: true,
        wheel: true,
        startScale: 0.82,
        maxScale: 1.6,
        minScale: 0.45,
        scaleSpeed: 1.15,
      },
      move: {
        scrollbars: true,
        drag: true,
        wheel: false,
      },
    });
    this.workspace.addChangeListener(this.changeListener);
  }

  private emitCurrent(): void {
    const code = this.generateCode();
    const state = this.getState();
    this.onChange(code, state);
  }

  generateCode(): string {
    return generateArduinoCode(this.workspace);
  }

  getState(): Record<string, unknown> {
    return Blockly.serialization.workspaces.save(this.workspace) as Record<string, unknown>;
  }

  loadState(state: Record<string, unknown>): void {
    this.suppressEvents = true;
    try {
      this.workspace.clear();
      Blockly.serialization.workspaces.load(state, this.workspace);
      this.workspace.scrollCenter();
    } catch (err) {
      console.warn('[BlocklyPanel] Failed to load workspace state, falling back to blink:', err);
      this.workspace.clear();
      Blockly.serialization.workspaces.load(BLOCKLY_PRESETS.blink, this.workspace);
    } finally {
      this.suppressEvents = false;
    }
    this.emitCurrent();
  }

  loadPreset(templateId: string): void {
    const preset = BLOCKLY_PRESETS[templateId] ?? BLOCKLY_PRESETS.empty;
    this.loadState(preset);
  }

  setTheme(dark: boolean): void {
    if (this.dark === dark) return;
    this.dark = dark;
    this.workspace.setTheme(dark ? ARDUINO_DARK_THEME : ARDUINO_LIGHT_THEME);
    this.resize();
  }

  setReadonly(readonly: boolean): void {
    if (this.readonlyMode === readonly) return;
    const saved = this.getState();
    this.readonlyMode = readonly;
    this.workspace.removeChangeListener(this.changeListener);
    this.workspace.dispose();
    this.injectWorkspace();
    this.loadState(saved);
  }

  resize(): void {
    Blockly.svgResize(this.workspace);
  }

  dispose(): void {
    this.workspace.removeChangeListener(this.changeListener);
    this.workspace.dispose();
    this.container.innerHTML = '';
  }
}
