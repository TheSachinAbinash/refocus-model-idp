import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarDays, RefreshCw, Search, Users } from 'lucide-react';
import { type Patient } from '@refocus/shared';
import { errorKey, useSession } from '@refocus/shared/react';
import { useWebCopy } from './web-copy';
import { PatientRegistrationForm, ProfileEditor } from './CareRecords';

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('');
}
export function PendingPage({ title, children }: { title: string; children: ReactNode }) {
  const w = useWebCopy();
  return (
    <section className="quiet-panel pending-page">
      <span className="pending-label">{w('preparation')}</span>
      <h1>{title}</h1>
      <p>{children}</p>
    </section>
  );
}
export function PatientDirectory({
  patients,
  open,
  onRegistered,
  onRefresh,
}: {
  patients: Patient[];
  open: (id: string) => void;
  onRegistered: (id: string) => void;
  onRefresh: () => void;
}) {
  const { t, user } = useSession();
  const w = useWebCopy();
  const [search, setSearch] = useState('');
  const matches = patients.filter((patient) =>
    `${patient.name} ${patient.id}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <header className="workspace-title">
        <div>
          <div className="eyebrow">{w('careWorkspace')}</div>
          <h1>{w('patients')}</h1>
          <p>{w('directoryIntro')}</p>
        </div>
        <div className="directory-heading-actions"><button className="button secondary" onClick={onRefresh}><RefreshCw size={16} />{t('refresh')}</button><span className="count-badge">
          <Users size={16} />
          {patients.length} {t('assignedPatients')}
        </span></div>
      </header>
      <div className="directory-tools">
        <label className="search-field">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">{w('search')}</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={w('search')}
          />
        </label>
      </div>
      <div className="patient-grid">
        {matches.map((patient) => (
          <article className="quiet-panel patient-card" key={patient.id}>
            <div className="patient-identity">
              <span className="avatar large" aria-hidden="true">
                {initials(patient.name)}
              </span>
              <div>
                <h2>{patient.name}</h2>
                <span className="muted">{w('assigned')}</span>
              </div>
            </div>
            <dl className="identity-fields">
              <div>
                <dt>{w('patientId')}</dt>
                <dd>{patient.id}</dd>
              </div>
              <div>
                <dt>{w('sharedRecords')}</dt>
                <dd>
                  {t('history')} · {t('notes')}
                </dd>
              </div>
            </dl>
            <button className="button secondary" onClick={() => open(patient.id)}>
              {w('openPatient')}
              <ArrowRight size={16} />
            </button>
          </article>
        ))}
      </div>
      {!matches.length && (
        <div className="empty-state">
          <Users size={28} />
          <p>{t(patients.length ? 'noMatches' : 'noPatients')}</p>
          {!!patients.length && <p>{w('noSearch')}</p>}
        </div>
      )}
      {user?.role === 'clinician' && <PatientRegistrationForm onRegistered={onRegistered} />}
    </>
  );
}
export function Profile({ languages }: { languages: ReactNode }) {
  const { user, t } = useSession();
  const w = useWebCopy();
  return (
    <div className="profile-page">
      <header className="workspace-title">
        <div>
          <div className="eyebrow">{w('account')}</div>
          <h1>{w('profile')}</h1>
        </div>
      </header>
      <section className="quiet-panel">
        <div className="patient-identity">
          <span className="avatar large">{initials(user!.name)}</span>
          <div>
            <h2>{user!.name}</h2>
            <p className="muted">{t(user!.role)}</p>
          </div>
        </div>
        <h2 className="profile-section-title">{w('personal')}</h2>
        <dl className="profile-fields">
          <div>
            <dt>{w('name')}</dt>
            <dd>{user!.name}</dd>
          </div>
          <div>
            <dt>{t('username')}</dt>
            <dd>{user!.username}</dd>
          </div>
          <div>
            <dt>{w('role')}</dt>
            <dd>{t(user!.role)}</dd>
          </div>
        </dl>
      </section>
      <ProfileEditor />
      <section className="quiet-panel">
        <h2>{w('preferences')}</h2>
        <div className="setting-row">
          <span>{w('language')}</span>
          {languages}
        </div>
        <p className="muted">{w('settingsSession')}</p>
      </section>
    </div>
  );
}
const DAY = 86_400_000;
export function activityPeriod(now: Date) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = today - (now.getUTCDay() + 77) * DAY;
  return {
    start,
    through: today + DAY,
    days: Array.from({ length: 84 }, (_, index) =>
      new Date(start + index * DAY).toISOString().slice(0, 10),
    ),
  };
}
type Count = { fixture: number; hardware: number };
export function ActivityHeatmap({ patientId, version }: { patientId: string; version?: number }) {
  const { api, expire, t, language } = useSession();
  const w = useWebCopy();
  const period = activityPeriod(new Date());
  const [counts, setCounts] = useState<Record<string, Count> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const { start, through } = period;
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError(false);
    async function load() {
      const next: Record<string, Count> = {};
      const seen = new Set<number>();
      let before: number | undefined;
      try {
        do {
          const page = await api.history(patientId, before, {
            from_utc: new Date(start).toISOString(),
            to_utc: new Date(through).toISOString(),
          });
          if (!active) return;
          for (const record of page.items) {
            if (seen.has(record.record_id)) continue;
            seen.add(record.record_id);
            const date = new Date(record.received_at).toISOString().slice(0, 10);
            const count = (next[date] ??= { fixture: 0, hardware: 0 });
            count[record.data_source]++;
          }
          if (page.next_before_id !== null && before !== undefined && page.next_before_id >= before)
            throw new Error('Non-advancing history cursor');
          before = page.next_before_id ?? undefined;
        } while (before !== undefined);
        if (active) setCounts(next);
      } catch (failure) {
        if (!active) return;
        if (errorKey(failure) === 'expired') expire();
        else setError(true);
      } finally {
        if (active) setBusy(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [api, patientId, start, through, version, retry, expire]);
  const sum = (count?: Count) => (count ? count.fixture + count.hardware : 0);
  const selected = day ? counts?.[day] : undefined;
  const formatDay = (date: string) =>
    new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(date));
  const total = period.days.reduce((value, date) => value + sum(counts?.[date]), 0);
  return (
    <section className="quiet-panel activity-panel" aria-busy={busy}>
      <div className="panel-heading">
        <div>
          <h2>{w('activity')}</h2>
          <p className="muted">{w('activityIntro')}</p>
        </div>
        <button
          className="icon-button"
          aria-label={w('refreshActivity')}
          disabled={busy}
          onClick={() => setRetry((value) => value + 1)}
        >
          <RefreshCw size={17} className={busy ? 'spin' : ''} />
        </button>
      </div>
      {error && (
        <p className="notice" role="alert">
          {w(counts ? 'activityStale' : 'activityFailure')}
        </p>
      )}
      {!counts && busy && (
        <p className="muted" role="status">
          {w('loadingActivity')}
        </p>
      )}
      <div className="activity-range">
        <span>{formatDay(period.days[0])}</span>
        <span>{formatDay(new Date(through - DAY).toISOString().slice(0, 10))}</span>
      </div>
      <div className="heatmap-layout">
        <div className="heat-weekdays" aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <span key={index}>
              {index % 2 === 1
                ? new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-GB', {
                    weekday: 'short',
                    timeZone: 'UTC',
                  }).format(new Date(Date.UTC(2026, 0, 4 + index)))
                : ''}
            </span>
          ))}
        </div>
        <div className="heatmap" aria-label={w('activity')}>
          {period.days.map((date) => {
            const count = sum(counts?.[date]);
            const future = Date.parse(date) >= through;
            return (
              <button
                key={date}
                disabled={!counts || future}
                className={future ? 'future-day' : ''}
                data-level={!counts ? 'unknown' : Math.min(count, 4)}
                aria-label={`${formatDay(date)} · ${counts ? `${count} ${w('checks')}` : t('loading')}`}
                aria-pressed={date === day}
                onClick={() => setDay(date)}
              >
                {!future && counts ? count : '·'}
              </button>
            );
          })}
        </div>
      </div>
      <div className="activity-legend">
        <strong>
          {w('completePeriod')}: {counts ? total : '—'} {w('checks')}
        </strong>
        <span>{w('less')}</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i key={level} data-level={level} aria-hidden="true" />
        ))}
        <span>{w('more')}</span>
      </div>
      <p className="activity-selection" role="status">
        {day && counts
          ? `${formatDay(day)} · ${sum(selected)} ${w('checks')} · ${t('fixture')}: ${selected?.fixture ?? 0} · ${t('hardware')}: ${selected?.hardware ?? 0}`
          : w('noDay')}
      </p>
      <p className="muted">{w('activityHelp')}</p>
    </section>
  );
}
export function CalendarPending() {
  const w = useWebCopy();
  return (
    <PendingPage title={w('calendar')}>
      <CalendarDays size={24} aria-hidden="true" /> {w('calendarPending')}
    </PendingPage>
  );
}
