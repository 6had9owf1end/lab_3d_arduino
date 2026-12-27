import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import type { ThemeName } from '../types/models';
import { BrandLogo } from './Header';

interface AuthPageProps {
  theme: ThemeName;
  onToggleTheme: () => void;
}

export function AuthPage({ theme, onToggleTheme }: AuthPageProps) {
  const { signIn, register, configured } = useAuth();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (tab === 'login') {
        await signIn(login, password);
      } else {
        await register({ login, password, displayName, schoolCode });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка авторизации.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page">
      <div className="auth-card">
        <div className="auth-brand" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BrandLogo size={36} />
            <h1>ArduinoLab</h1>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onToggleTheme}
            aria-label="Переключить тему"
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </div>
        <p className="auth-sub">Образовательная платформа 3D-электроники и робототехники</p>

        {!configured && (
          <div className="notice notice-warn">
            ⚠️ Ключи Firebase ещё не заполнены. Скопируйте <code>.env.example</code> в{' '}
            <code>.env</code> и укажите настройки вашего проекта Firebase (подробнее в{' '}
            <code>README.md</code>).
          </div>
        )}

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            className={`auth-tab ${tab === 'login' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('login');
              setError(null);
            }}
          >
            Вход
          </button>
          <button
            type="button"
            className={`auth-tab ${tab === 'register' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('register');
              setError(null);
            }}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'register' && (
            <label className="field">
              <span className="field-label">Имя и фамилия</span>
              <input
                type="text"
                className="field-input"
                placeholder="Артём Соколов"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </label>
          )}

          <label className="field">
            <span className="field-label">Логин</span>
            <input
              type="text"
              className="field-input"
              placeholder="obibkom"
              autoComplete="username"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Пароль</span>
            <input
              type="password"
              className="field-input"
              placeholder="0000"
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {tab === 'register' && (
              <span className="field-hint">Можно использовать короткий пароль (от 2 символов).</span>
            )}
          </label>

          {tab === 'register' && (
            <label className="field">
              <span className="field-label">Код доступа школы</span>
              <input
                type="text"
                className="field-input"
                placeholder="ALGO2025"
                value={schoolCode}
                onChange={(e) => setSchoolCode(e.target.value)}
              />
              <span className="field-hint">
                С верным кодом доступ откроется сразу; без него потребуется подтверждение учителя.
              </span>
            </label>
          )}

          {error && <div className="notice notice-error">{error}</div>}

          <button type="submit" className="btn btn-primary" disabled={busy || !configured}>
            {busy ? 'Подождите…' : tab === 'login' ? 'Войти в лабораторию' : 'Создать аккаунт'}
          </button>
        </form>
      </div>
    </div>
  );
}
