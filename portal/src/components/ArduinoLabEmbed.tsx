import { useEffect, useMemo, useRef, useState } from 'react';
import { EMPTY_PROJECT } from '../data/missions';
import { SIMULATOR_URL } from '../lib/firebase';
import type { ArduinoProjectFile, MissionConfig, ThemeName } from '../types/models';

export interface ArduinoLabEmbedProps {
  mission?: MissionConfig | null;
  missionId: string;
  title: string;
  savedProject?: ArduinoProjectFile | null;
  theme: ThemeName;
  readonly?: boolean;
  studentName?: string;
  onBack: () => void;
  onStateChanged?: (project: ArduinoProjectFile) => Promise<void>;
  onMissionPassed?: (missionId: string, project: ArduinoProjectFile) => Promise<void>;
}

type SaveBadgeState = 'idle' | 'saving' | 'saved' | 'passed' | 'error';

export function ArduinoLabEmbed({
  mission,
  missionId,
  title,
  savedProject,
  theme,
  readonly = false,
  studentName,
  onBack,
  onStateChanged,
  onMissionPassed,
}: ArduinoLabEmbedProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const readyRef = useRef(false);
  const lastSavedJsonRef = useRef<string>(
    savedProject ? JSON.stringify(savedProject) : '',
  );
  // Keep initial theme constant in iframe URL so toggling theme never reloads the 3D scene
  const initialThemeRef = useRef<ThemeName>(theme);
  const [saveState, setSaveState] = useState<SaveBadgeState>('idle');

  const missionRef = useRef(mission);
  missionRef.current = mission;
  const savedProjectRef = useRef(savedProject);
  savedProjectRef.current = savedProject;
  const missionIdRef = useRef(missionId);
  missionIdRef.current = missionId;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const onStateChangedRef = useRef(onStateChanged);
  onStateChangedRef.current = onStateChanged;
  const onMissionPassedRef = useRef(onMissionPassed);
  onMissionPassedRef.current = onMissionPassed;

  const iframeSrc = useMemo(() => {
    const params = new URLSearchParams({
      embed: '1',
      theme: initialThemeRef.current,
    });
    if (readonly) {
      params.set('readonly', '1');
    }
    return `${SIMULATOR_URL}?${params.toString()}`;
  }, [readonly]);

  const postToSim = (message: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(message, '*');
  };

  useEffect(() => {
    const handleMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as {
        source?: string;
        type?: string;
        missionId?: string;
        project?: ArduinoProjectFile;
      } | null;
      if (!data || data.source !== 'arduino-sim' || typeof data.type !== 'string') return;

      if (data.type === 'SIM_READY') {
        readyRef.current = true;
        // 1. Apply school branding
        postToSim({
          type: 'SET_BRANDING',
          primaryColor: '#833AE0',
          accentColor: '#FFD600',
          schoolName: 'ArduinoLab',
        });
        // Sync current theme if it changed while iframe was loading
        postToSim({ type: 'SET_THEME', theme: themeRef.current });

        // 2. Load mission config if opened from a mission card
        const activeMission = missionRef.current;
        if (activeMission) {
          postToSim({ type: 'LOAD_MISSION', mission: activeMission });
        }

        // 3. Load saved progress (or empty Free Lab project so simulator switches out of default Mission 1)
        const existingProject = savedProjectRef.current;
        if (existingProject) {
          lastSavedJsonRef.current = JSON.stringify(existingProject);
          postToSim({ type: 'LOAD_PROJECT', project: existingProject });
        } else if (!activeMission) {
          postToSim({ type: 'LOAD_PROJECT', project: EMPTY_PROJECT });
        }
        return;
      }

      if (readonly) return;

      if (data.type === 'STATE_CHANGED' && data.project) {
        const serialized = JSON.stringify({
          components: data.project.components,
          wires: data.project.wires,
          code: data.project.code,
          codeMode: data.project.codeMode,
          blocklyState: data.project.blocklyState,
        });
        if (serialized === lastSavedJsonRef.current) return;
        lastSavedJsonRef.current = serialized;

        setSaveState('saving');
        onStateChangedRef.current?.(data.project)
          .then(() => setSaveState('saved'))
          .catch((err) => {
            console.error('[ArduinoLabEmbed] Save failed:', err);
            setSaveState('error');
          });
        return;
      }

      if (data.type === 'MISSION_PASSED' && data.project) {
        const targetId = data.missionId || missionIdRef.current;
        setSaveState('saving');
        onMissionPassedRef.current?.(targetId, data.project)
          .then(() => setSaveState('passed'))
          .catch((err) => {
            console.error('[ArduinoLabEmbed] Mission pass save failed:', err);
            setSaveState('error');
          });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      readyRef.current = false;
    };
  }, [readonly]);

  useEffect(() => {
    if (!readyRef.current) return;
    postToSim({ type: 'SET_THEME', theme });
  }, [theme]);

  return (
    <section className="embed-workspace">
      <div className="embed-toolbar">
        <button type="button" className="btn btn-sm" onClick={onBack}>
          ← Назад
        </button>
        <span className="embed-title">{title}</span>
        {readonly && (
          <span className="readonly-tag">
            👁️ Просмотр работы{studentName ? `: ${studentName}` : ''} (readonly)
          </span>
        )}
        {!readonly && saveState === 'saving' && (
          <span className="save-badge">⏳ Сохранение…</span>
        )}
        {!readonly && saveState === 'saved' && (
          <span className="save-badge is-saved">☁️ Сохранено</span>
        )}
        {!readonly && saveState === 'passed' && (
          <span className="save-badge is-passed">✅ Миссия засчитана!</span>
        )}
        {!readonly && saveState === 'error' && (
          <span className="save-badge is-error">⚠️ Ошибка сохранения</span>
        )}
      </div>
      <iframe
        ref={iframeRef}
        src={iframeSrc}
        title={title}
        className="embed-frame"
        allow="clipboard-read; clipboard-write"
      />
    </section>
  );
}
