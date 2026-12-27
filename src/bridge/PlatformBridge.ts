import { parseProjectJson } from '../core/ProjectSerializer';
import type { ArduinoProjectFile } from '../core/types';
import type { MissionConfig } from '../missions/types';

/**
 * Pure headless postMessage bridge for embedding the 3D Arduino Simulator
 * inside an external educational platform iframe. Zero Three.js imports.
 */

export const BRIDGE_SOURCE = 'arduino-sim' as const;

export type ThemeName = 'dark' | 'light';

export interface BrandingConfig {
  primaryColor?: string;
  accentColor?: string;
  schoolName?: string;
  logoUrl?: string;
}

const SAFE_COLOR_RE =
  /^(#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\(\s*[\d.\s,%+-]+\))$/;

export function sanitizeBranding(raw: unknown): BrandingConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: BrandingConfig = {};
  let hasField = false;

  if (typeof obj.primaryColor === 'string') {
    const c = obj.primaryColor.trim();
    if (SAFE_COLOR_RE.test(c)) {
      out.primaryColor = c;
      hasField = true;
    }
  }
  if (typeof obj.accentColor === 'string') {
    const c = obj.accentColor.trim();
    if (SAFE_COLOR_RE.test(c)) {
      out.accentColor = c;
      hasField = true;
    }
  }
  if (typeof obj.schoolName === 'string') {
    const name = obj.schoolName.trim().slice(0, 48);
    if (name.length > 0) {
      out.schoolName = name;
      hasField = true;
    }
  }
  if (typeof obj.logoUrl === 'string') {
    const url = obj.logoUrl.trim();
    if (
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      url.startsWith('/') ||
      url.startsWith('./') ||
      url.startsWith('data:image/')
    ) {
      out.logoUrl = url;
      hasField = true;
    }
  }
  return hasField ? out : null;
}

export interface LaunchOptions {
  embed: boolean;
  readonly: boolean;
  presenter: boolean;
  theme: ThemeName | null;
}

export function parseLaunchOptions(search: string): LaunchOptions {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const truthy = (val: string | null) => val === '1' || val === 'true';
  const rawTheme = params.get('theme');
  const theme: ThemeName | null =
    rawTheme === 'dark' || rawTheme === 'light' ? rawTheme : null;
  return {
    embed: truthy(params.get('embed')),
    readonly: truthy(params.get('readonly')),
    presenter: truthy(params.get('presenter')),
    theme,
  };
}

export type OutgoingBridgeMessage =
  | { source: typeof BRIDGE_SOURCE; type: 'SIM_READY' }
  | { source: typeof BRIDGE_SOURCE; type: 'PROJECT_SNAPSHOT'; project: ArduinoProjectFile }
  | {
      source: typeof BRIDGE_SOURCE;
      type: 'MISSION_PASSED';
      missionId: string;
      project: ArduinoProjectFile;
    }
  | { source: typeof BRIDGE_SOURCE; type: 'STATE_CHANGED'; project: ArduinoProjectFile };

export type IncomingBridgeMessage =
  | { type: 'LOAD_MISSION'; mission: MissionConfig }
  | { type: 'LOAD_PROJECT'; project: ArduinoProjectFile | string }
  | { type: 'SET_THEME'; theme: ThemeName }
  | {
      type: 'SET_BRANDING';
      primaryColor?: string;
      accentColor?: string;
      schoolName?: string;
      logoUrl?: string;
      branding?: BrandingConfig;
    }
  | { type: 'REQUEST_PROJECT' };

export interface PostTargetLike {
  postMessage: (message: unknown, targetOrigin: string) => void;
}

export interface MessageEventSourceLike {
  addEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
  removeEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
}

export interface PlatformBridgeHandlers {
  onLoadMission: (mission: MissionConfig) => void;
  onLoadProject: (project: ArduinoProjectFile) => void;
  onSetTheme: (theme: ThemeName) => void;
  onSetBranding?: (branding: BrandingConfig) => void;
  getProjectSnapshot: () => ArduinoProjectFile;
}

export interface PlatformBridgeOptions {
  parentWindow?: PostTargetLike | null;
  listenWindow?: MessageEventSourceLike | null;
  targetOrigin?: string;
  stateDebounceMs?: number;
}

function isMissionConfigLike(value: unknown): value is MissionConfig {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.objectiveType === 'string' &&
    Array.isArray(obj.allowedComponents)
  );
}

export class PlatformBridge {
  private readonly parentWindow: PostTargetLike | null;
  private readonly listenWindow: MessageEventSourceLike | null;
  private readonly targetOrigin: string;
  private readonly stateDebounceMs: number;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onMessageBound: (ev: { data: unknown }) => void;

  constructor(
    private readonly handlers: PlatformBridgeHandlers,
    options?: PlatformBridgeOptions,
  ) {
    if (options?.parentWindow !== undefined) {
      this.parentWindow = options.parentWindow;
    } else if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      this.parentWindow = window.parent;
    } else {
      this.parentWindow = null;
    }

    if (options?.listenWindow !== undefined) {
      this.listenWindow = options.listenWindow;
    } else if (typeof window !== 'undefined') {
      this.listenWindow = window;
    } else {
      this.listenWindow = null;
    }

    this.targetOrigin = options?.targetOrigin ?? '*';
    this.stateDebounceMs = options?.stateDebounceMs ?? 1500;

    this.onMessageBound = (ev) => this.handleIncoming(ev.data);
    this.listenWindow?.addEventListener('message', this.onMessageBound);
  }

  private post(message: OutgoingBridgeMessage): void {
    if (!this.parentWindow) return;
    this.parentWindow.postMessage(message, this.targetOrigin);
  }

  notifyReady(): void {
    this.post({ source: BRIDGE_SOURCE, type: 'SIM_READY' });
  }

  sendProjectSnapshot(): void {
    this.post({
      source: BRIDGE_SOURCE,
      type: 'PROJECT_SNAPSHOT',
      project: this.handlers.getProjectSnapshot(),
    });
  }

  notifyMissionPassed(missionId: string): void {
    this.post({
      source: BRIDGE_SOURCE,
      type: 'MISSION_PASSED',
      missionId,
      project: this.handlers.getProjectSnapshot(),
    });
  }

  notifyStateChanged(): void {
    if (!this.parentWindow) return;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.post({
        source: BRIDGE_SOURCE,
        type: 'STATE_CHANGED',
        project: this.handlers.getProjectSnapshot(),
      });
    }, this.stateDebounceMs);
  }

  handleIncoming(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const msg = data as Record<string, unknown>;
    if (msg.source === BRIDGE_SOURCE) return;
    if (typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'LOAD_MISSION': {
        if (isMissionConfigLike(msg.mission)) {
          this.handlers.onLoadMission(msg.mission);
        }
        break;
      }
      case 'LOAD_PROJECT': {
        try {
          const raw =
            typeof msg.project === 'string'
              ? msg.project
              : JSON.stringify(msg.project);
          if (!raw) return;
          const parsed = parseProjectJson(raw);
          this.handlers.onLoadProject(parsed);
        } catch {
          // Ignore malformed external project payload
        }
        break;
      }
      case 'SET_THEME': {
        if (msg.theme === 'dark' || msg.theme === 'light') {
          this.handlers.onSetTheme(msg.theme);
        }
        break;
      }
      case 'SET_BRANDING': {
        const source =
          msg.branding && typeof msg.branding === 'object' ? msg.branding : msg;
        const clean = sanitizeBranding(source);
        if (clean) {
          this.handlers.onSetBranding?.(clean);
        }
        break;
      }
      case 'REQUEST_PROJECT': {
        this.sendProjectSnapshot();
        break;
      }
      default:
        break;
    }
  }

  dispose(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.listenWindow?.removeEventListener('message', this.onMessageBound);
  }
}
