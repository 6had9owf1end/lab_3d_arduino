import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function PendingApprovalPage() {
  const { profile, refreshProfile, signOut } = useAuth();
  const [checking, setChecking] = useState(false);

  const handleCheck = async () => {
    setChecking(true);
    try {
      await refreshProfile();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="center-page">
      <div className="auth-card" style={{ textAlign: 'center' }}>
        <div className="pending-icon" aria-hidden="true">
          ⏳
        </div>
        <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 20 }}>
          Ожидание подтверждения преподавателем
        </h1>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.5 }}>
          Аккаунт <strong>{profile?.displayName}</strong> (<span className="mono">{profile?.login}</span>)
          создан, но ещё не подтверждён. Попросите преподавателя активировать доступ во вкладке
          «Ученики».
        </p>
        <div className="pending-actions">
          <button type="button" className="btn btn-primary" onClick={handleCheck} disabled={checking}>
            {checking ? 'Проверяем…' : '🔄 Проверить статус'}
          </button>
          <button type="button" className="btn" onClick={signOut}>
            Выйти
          </button>
        </div>
      </div>
    </div>
  );
}
