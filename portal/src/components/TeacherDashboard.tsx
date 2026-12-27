import { useCallback, useEffect, useState } from 'react';
import { FREE_LAB_ID, findMissionById } from '../data/missions';
import { getUserProjects, listAllUsers, setUserVerified } from '../lib/firestoreService';
import type { ProjectDoc, ThemeName, UserProfile } from '../types/models';
import { ArduinoLabEmbed } from './ArduinoLabEmbed';

interface TeacherDashboardProps {
  theme: ThemeName;
}

export function TeacherDashboard({ theme }: TeacherDashboardProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'verified'>('all');

  const [selectedStudent, setSelectedStudent] = useState<UserProfile | null>(null);
  const [studentProjects, setStudentProjects] = useState<ProjectDoc[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [inspectDoc, setInspectDoc] = useState<ProjectDoc | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAllUsers();
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить список учеников.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleToggleVerified = async (u: UserProfile) => {
    try {
      await setUserVerified(u.uid, !u.verified);
      setUsers((prev) =>
        prev.map((item) => (item.uid === u.uid ? { ...item, verified: !u.verified } : item)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить статус доступа.');
    }
  };

  const handleOpenStudent = async (student: UserProfile) => {
    setSelectedStudent(student);
    setProjectsLoading(true);
    try {
      const map = await getUserProjects(student.uid);
      setStudentProjects(
        Object.values(map).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить работы ученика.');
    } finally {
      setProjectsLoading(false);
    }
  };

  if (inspectDoc && selectedStudent) {
    const missionMeta = findMissionById(inspectDoc.missionId);
    const title = missionMeta
      ? `${missionMeta.index}. ${missionMeta.config.title}`
      : inspectDoc.missionId === FREE_LAB_ID
        ? 'Свободная лаборатория'
        : inspectDoc.missionId;
    return (
      <ArduinoLabEmbed
        mission={missionMeta?.config ?? null}
        missionId={inspectDoc.missionId}
        title={title}
        savedProject={inspectDoc.project}
        theme={theme}
        readonly
        studentName={selectedStudent.displayName}
        onBack={() => setInspectDoc(null)}
      />
    );
  }

  const filtered = users.filter((u) => {
    if (filter === 'pending' && u.verified) return false;
    if (filter === 'verified' && !u.verified) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.login.toLowerCase().includes(q)
    );
  });

  return (
    <main className="portal-main">
      <section className="teacher-card">
        <div className="teacher-toolbar">
          <div>
            <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 19 }}>
              👥 Управление учениками
            </h2>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Всего пользователей: {users.length}
            </span>
          </div>
          <div className="teacher-filters">
            <input
              type="search"
              className="field-input teacher-search"
              placeholder="Поиск по имени или логину…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : ''}`}
              onClick={() => setFilter('all')}
            >
              Все
            </button>
            <button
              type="button"
              className={`btn btn-sm ${filter === 'pending' ? 'btn-primary' : ''}`}
              onClick={() => setFilter('pending')}
            >
              Ожидают
            </button>
            <button
              type="button"
              className={`btn btn-sm ${filter === 'verified' ? 'btn-primary' : ''}`}
              onClick={() => setFilter('verified')}
            >
              Подтверждены
            </button>
            <button type="button" className="btn btn-sm" onClick={loadUsers}>
              ↻ Обновить
            </button>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}

        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Загрузка списка…</p>
        ) : (
          <div className="students-table-wrap">
            <table className="students-table">
              <thead>
                <tr>
                  <th>Имя</th>
                  <th>Логин</th>
                  <th>Роль</th>
                  <th>Доступ</th>
                  <th>Действия</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.uid}>
                    <td style={{ fontWeight: 700 }}>{u.displayName}</td>
                    <td className="mono">{u.login}</td>
                    <td>
                      <span
                        className={`role-badge ${u.role === 'teacher' ? 'is-teacher' : 'is-student'}`}
                      >
                        {u.role === 'teacher' ? 'Учитель' : 'Ученик'}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`status-pill ${u.verified ? 'is-passed' : 'is-in_progress'}`}
                      >
                        {u.verified ? 'Подтверждён' : 'Ожидает'}
                      </span>
                    </td>
                    <td>
                      <div className="table-actions">
                        {u.role !== 'teacher' && (
                          <button
                            type="button"
                            className={`btn btn-sm ${u.verified ? 'btn-danger' : 'btn-success'}`}
                            onClick={() => handleToggleVerified(u)}
                          >
                            {u.verified ? '🚫 Заблокировать' : '✅ Подтвердить'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleOpenStudent(u)}
                        >
                          👁️ Работы
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      Пользователи не найдены.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedStudent && (
        <section className="teacher-card">
          <div className="teacher-toolbar">
            <div>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 16 }}>
                Сохранённые схемы: {selectedStudent.displayName}{' '}
                <span className="mono" style={{ color: 'var(--text-muted)' }}>
                  ({selectedStudent.login})
                </span>
              </h3>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedStudent(null)}
            >
              Закрыть
            </button>
          </div>
          {projectsLoading ? (
            <p style={{ color: 'var(--text-muted)' }}>Загрузка проектов…</p>
          ) : studentProjects.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>
              У этого ученика пока нет сохранённых схем.
            </p>
          ) : (
            <div className="mission-grid">
              {studentProjects.map((doc) => {
                const m = findMissionById(doc.missionId);
                const label = m
                  ? `${m.index}. ${m.config.title}`
                  : doc.missionId === FREE_LAB_ID
                    ? '🧪 Свободная лаборатория'
                    : doc.missionId;
                return (
                  <article key={doc.id} className="mission-card">
                    <div className="mission-card-top">
                      <span className={`status-pill is-${doc.status}`}>
                        {doc.status === 'passed' ? '✅ Выполнено' : 'В процессе'}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {new Date(doc.updatedAt).toLocaleString('ru-RU')}
                      </span>
                    </div>
                    <h3>{label}</h3>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setInspectDoc(doc)}
                    >
                      👁️ Открыть в режиме просмотра
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
