import { FREE_LAB_ID, MISSIONS } from '../data/missions';
import type { MissionStatus, PortalMission, ProjectDoc } from '../types/models';

interface MissionCatalogProps {
  projects: Record<string, ProjectDoc>;
  onOpenMission: (mission: PortalMission) => void;
  onOpenFreeLab: () => void;
}

function getStatus(doc?: ProjectDoc): MissionStatus {
  if (!doc) return 'not_started';
  return doc.status === 'passed' ? 'passed' : 'in_progress';
}

function statusLabel(status: MissionStatus): string {
  if (status === 'passed') return '✅ Выполнено';
  if (status === 'in_progress') return 'В процессе';
  return 'Не начато';
}

export function MissionCatalog({
  projects,
  onOpenMission,
  onOpenFreeLab,
}: MissionCatalogProps) {
  const passedCount = MISSIONS.filter((m) => projects[m.id]?.status === 'passed').length;
  const pct = Math.round((passedCount / MISSIONS.length) * 100);
  const freeLabDoc = projects[FREE_LAB_ID];

  return (
    <main className="portal-main">
      <section className="catalog-hero">
        <div>
          <h2>Курс 3D-электроники Arduino</h2>
          <p>Выбирай миссию, собирай схему в 3D-симуляторе — прогресс сохраняется автоматически.</p>
        </div>
        <div className="progress-box">
          <div className="progress-label">
            <span>Прогресс курса</span>
            <span>
              {passedCount} / {MISSIONS.length} ({pct}%)
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </section>

      <section className="lab-banner">
        <div>
          <span
            className="status-pill"
            style={{ background: 'rgba(255,255,255,0.2)', color: '#ffffff' }}
          >
            {freeLabDoc ? 'Есть сохранённая схема' : 'Свободный режим'}
          </span>
          <h3>🧪 Свободная лаборатория</h3>
          <p>Полный доступ ко всем компонентам (батарейка 9V, DC-мотор, NeoPixel, Blockly и код).</p>
        </div>
        <button type="button" className="btn lab-banner-cta" onClick={onOpenFreeLab}>
          {freeLabDoc ? 'Продолжить схему →' : 'Открыть лабораторию →'}
        </button>
      </section>

      <section className="mission-grid" aria-label="Учебные миссии">
        {MISSIONS.map((mission) => {
          const status = getStatus(projects[mission.id]);
          return (
            <article key={mission.id} className="mission-card">
              <div className="mission-card-top">
                <div className="mission-icon" aria-hidden="true">
                  {mission.icon}
                </div>
                <span className={`status-pill is-${status}`}>{statusLabel(status)}</span>
              </div>
              <h3>
                {mission.index}. {mission.config.title}
              </h3>
              <p>{mission.config.description}</p>
              <div className="mission-meta">
                <span>🎯 {mission.difficulty}</span>
                <span>⏱ ~{mission.durationMin} мин</span>
              </div>
              <button
                type="button"
                className={`btn ${status === 'passed' ? 'btn-success' : 'btn-primary'}`}
                onClick={() => onOpenMission(mission)}
              >
                {status === 'passed'
                  ? 'Открыть решение'
                  : status === 'in_progress'
                    ? 'Продолжить'
                    : 'Начать миссию →'}
              </button>
            </article>
          );
        })}
      </section>
    </main>
  );
}
