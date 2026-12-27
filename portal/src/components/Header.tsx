import type { ThemeName, UserProfile } from '../types/models';

export type PortalTab = 'catalog' | 'free_lab' | 'teacher';

interface HeaderProps {
  profile: UserProfile;
  activeTab: PortalTab;
  theme: ThemeName;
  onSelectTab: (tab: PortalTab) => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
}

export function BrandLogo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="24" height="24" rx="7" fill="var(--brand-primary)" />
      <rect
        x="6.5"
        y="6.5"
        width="11"
        height="11"
        rx="3"
        stroke="#FFFFFF"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="12" r="2.6" fill="var(--brand-accent)" />
      <path
        d="M9.5 4V6.5M14.5 4V6.5M9.5 17.5V20M14.5 17.5V20M4 9.5H6.5M4 14.5H6.5M17.5 9.5H20M17.5 14.5H20"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Header({
  profile,
  activeTab,
  theme,
  onSelectTab,
  onToggleTheme,
  onSignOut,
}: HeaderProps) {
  return (
    <header className="portal-header">
      <button type="button" className="brand-btn" onClick={() => onSelectTab('catalog')}>
        <BrandLogo size={28} />
        <span className="brand-title">ArduinoLab</span>
      </button>

      <nav className="header-nav" aria-label="Основная навигация">
        <button
          type="button"
          className={`nav-pill ${activeTab === 'catalog' ? 'is-active' : ''}`}
          onClick={() => onSelectTab('catalog')}
        >
          🎯 Задания
        </button>
        <button
          type="button"
          className={`nav-pill ${activeTab === 'free_lab' ? 'is-active' : ''}`}
          onClick={() => onSelectTab('free_lab')}
        >
          🧪 Свободная лаборатория
        </button>
        {profile.role === 'teacher' && (
          <button
            type="button"
            className={`nav-pill ${activeTab === 'teacher' ? 'is-active' : ''}`}
            onClick={() => onSelectTab('teacher')}
          >
            👥 Ученики
          </button>
        )}
      </nav>

      <div className="header-right">
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
          aria-label="Переключить тему"
        >
          {theme === 'dark' ? '☀️' : '🌙'}
        </button>
        <div className="user-chip">
          <span className="user-chip-name">{profile.displayName}</span>
          <span className={`role-badge ${profile.role === 'teacher' ? 'is-teacher' : 'is-student'}`}>
            {profile.role === 'teacher' ? 'Учитель' : 'Ученик'}
          </span>
        </div>
        <button type="button" className="btn btn-sm" onClick={onSignOut}>
          Выйти
        </button>
      </div>
    </header>
  );
}
