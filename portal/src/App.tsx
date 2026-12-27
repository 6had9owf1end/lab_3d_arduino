import { useCallback, useEffect, useState } from 'react';
import { ArduinoLabEmbed } from './components/ArduinoLabEmbed';
import { AuthPage } from './components/AuthPage';
import { Header, type PortalTab } from './components/Header';
import { MissionCatalog } from './components/MissionCatalog';
import { PendingApprovalPage } from './components/PendingApprovalPage';
import { TeacherDashboard } from './components/TeacherDashboard';
import { useAuth } from './context/AuthContext';
import { FREE_LAB_ID } from './data/missions';
import {
  getUserProjects,
  markMissionPassed,
  saveProjectProgress,
} from './lib/firestoreService';
import type {
  ArduinoProjectFile,
  PortalMission,
  ProjectDoc,
  ThemeName,
} from './types/models';

const THEME_KEY = 'arduinolab_portal_theme';

function readInitialTheme(): ThemeName {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function App() {
  const { user, profile, loading, signOut } = useAuth();
  const [theme, setTheme] = useState<ThemeName>(readInitialTheme);
  const [activeTab, setActiveTab] = useState<PortalTab>('catalog');
  const [activeMission, setActiveMission] = useState<PortalMission | null>(null);
  const [projects, setProjects] = useState<Record<string, ProjectDoc>>({});

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const loadProjects = useCallback(async (uid: string) => {
    try {
      const map = await getUserProjects(uid);
      setProjects(map);
    } catch (err) {
      console.error('[App] Failed to load projects:', err);
    }
  }, []);

  useEffect(() => {
    if (user && profile?.verified) {
      void loadProjects(user.uid);
    } else {
      setProjects({});
    }
  }, [user, profile?.verified, loadProjects]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const handleStateChanged = useCallback(
    async (missionId: string, project: ArduinoProjectFile) => {
      if (!user) return;
      const existingStatus = projects[missionId]?.status;
      const saved = await saveProjectProgress(user.uid, missionId, project, existingStatus);
      setProjects((prev) => ({ ...prev, [missionId]: saved }));
    },
    [user, projects],
  );

  const handleMissionPassed = useCallback(
    async (missionId: string, project: ArduinoProjectFile) => {
      if (!user) return;
      const saved = await markMissionPassed(user.uid, missionId, project);
      setProjects((prev) => ({ ...prev, [missionId]: saved }));
    },
    [user],
  );

  if (loading) {
    return (
      <div className="center-page">
        <span style={{ fontWeight: 700, color: 'var(--text-muted)' }}>Загрузка платформы…</span>
      </div>
    );
  }

  if (!user || !profile) {
    return <AuthPage theme={theme} onToggleTheme={toggleTheme} />;
  }

  if (!profile.verified) {
    return <PendingApprovalPage />;
  }

  const openMission = (mission: PortalMission) => {
    setActiveMission(mission);
    setActiveTab('catalog');
  };

  const handleSelectTab = (tab: PortalTab) => {
    setActiveMission(null);
    setActiveTab(tab);
  };

  return (
    <div className="app-shell">
      <Header
        profile={profile}
        activeTab={activeTab}
        theme={theme}
        onSelectTab={handleSelectTab}
        onToggleTheme={toggleTheme}
        onSignOut={signOut}
      />

      {activeMission ? (
        <ArduinoLabEmbed
          key={activeMission.id}
          mission={activeMission.config}
          missionId={activeMission.id}
          title={`${activeMission.index}. ${activeMission.config.title}`}
          savedProject={projects[activeMission.id]?.project ?? null}
          theme={theme}
          onBack={() => setActiveMission(null)}
          onStateChanged={(proj) => handleStateChanged(activeMission.id, proj)}
          onMissionPassed={handleMissionPassed}
        />
      ) : activeTab === 'free_lab' ? (
        <ArduinoLabEmbed
          key={FREE_LAB_ID}
          mission={null}
          missionId={FREE_LAB_ID}
          title="🧪 Свободная лаборатория"
          savedProject={projects[FREE_LAB_ID]?.project ?? null}
          theme={theme}
          onBack={() => setActiveTab('catalog')}
          onStateChanged={(proj) => handleStateChanged(FREE_LAB_ID, proj)}
        />
      ) : activeTab === 'teacher' && profile.role === 'teacher' ? (
        <TeacherDashboard theme={theme} />
      ) : (
        <MissionCatalog
          projects={projects}
          onOpenMission={openMission}
          onOpenFreeLab={() => setActiveTab('free_lab')}
        />
      )}
    </div>
  );
}
