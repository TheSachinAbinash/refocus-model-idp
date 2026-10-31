import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowRight,
  AudioLines,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Bell,
  CalendarDays,
  Eye,
  EyeOff,
  History,
  LockKeyhole,
  Mail,
  Menu,
  LogOut,
  Radio,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  effectiveConnection,
  ApiError,
  formatTime,
  translate,
  type CheckRecord,
  type CheckFilters,
  type DeviceStatus,
  type ModalityResult,
  type Observation,
  type TranslationKey,
} from '@refocus/shared';
import { usePatientData, usePatients, useSession } from '@refocus/shared/react';
import { CarePanel, Reports } from './Workflows';
import {
  ActivityHeatmap,
  initials,
  PatientDirectory,
  PendingPage,
  Profile,
} from './WorkspacePages';
import { parseRoute, patientPages, patientPath, type PatientPage } from './navigation';
import { useWebCopy } from './web-copy';
import reframe from '../../../design/branding/reframe-symbol.svg';
import landscape from '../../../design/login/pastel-woodland-v1.webp';
import { Appointments } from './Appointments';
import { Notifications } from './Notifications';
import {
  CareDraftProvider,
  ClinicalObservations,
  PatientDetailsPage,
  TreatmentPage,
} from './CareRecords';

function Brand() {
  return (
    <div className="brand" aria-label="re:Focus">
      <img src={reframe} alt="" className="brand-symbol" />
      <span className="wordmark" aria-hidden="true">
        re<span className="brand-colon">:</span>
        <strong>Focus</strong>
      </span>
    </div>
  );
}
function Languages() {
  const { language, setLanguage } = useSession();
  return (
    <div className="language-switch" aria-label="Interface language">
      <button type="button" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>
        EN
      </button>
      <button type="button" aria-pressed={language === 'ta'} onClick={() => setLanguage('ta')}>
        தமிழ்
      </button>
    </div>
  );
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice" role="alert">
      <CircleHelp size={18} />
      <span>{children}</span>
    </div>
  );
}
// Both translations contribute to layout; only the selected one is visible or announced.
// This keeps the form stable without fixed text heights that clip larger type.
function LoginText({ en, ta }: { en: string; ta: string }) {
  const { language } = useSession();
  return (
    <span className="login-copy">
      <span
        lang="en"
        aria-hidden={language !== 'en'}
        className={language !== 'en' ? 'inactive-copy' : undefined}
      >
        {en}
      </span>
      <span
        lang="ta"
        aria-hidden={language !== 'ta'}
        className={language !== 'ta' ? 'inactive-copy' : undefined}
      >
        {ta}
      </span>
    </span>
  );
}
function Login() {
  const { t, login, authError, busy } = useSession();
  const w = useWebCopy();
  const en = useWebCopy('en');
  const ta = useWebCopy('ta');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await login(username.trim(), password);
    setPassword('');
  };
  return (
    <main className="pastel-login">
      <img className="login-landscape" src={landscape} alt="" fetchPriority="high" />
      <header className="login-brand">
        <Brand />
      </header>
      <div className="login-placement">
        <section className="pastel-panel" aria-labelledby="login-title">
          <h1 id="login-title">
            <LoginText en={en('welcome')} ta={ta('welcome')} />
          </h1>
          <p className="login-intro">
            <LoginText en={en('loginIntro')} ta={ta('loginIntro')} />
          </p>
          <form onSubmit={submit} className="pastel-form" aria-busy={busy}>
            <label className="login-field">
              <span className="sr-only">{t('username')}</span>
              <Mail size={16} aria-hidden="true" />
              <input
                type="email"
                autoComplete="username"
                name="email"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={busy}
                placeholder={t('username')}
              />
            </label>
            <div className="login-field">
              <label className="sr-only" htmlFor="password">
                {t('password')}
              </label>
              <LockKeyhole size={16} aria-hidden="true" />
              <input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder={t('password')}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={w(visible ? 'hidePassword' : 'showPassword')}
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {authError && (
              <Notice>
                <LoginText en={translate('en', authError)} ta={translate('ta', authError)} />
              </Notice>
            )}
            <button className="button primary pastel-submit" disabled={busy}>
              {busy ? t('loading') : t('signIn')}
            </button>
          </form>
          <footer className="pastel-footer">
            <p>
              <LoginText en={en('access')} ta={ta('access')} />
            </p>
            <Languages />
          </footer>
        </section>
      </div>
      <aside className="scene-caption">
        <p>{w('tagline')}</p>
        <span>re:Focus</span>
      </aside>
    </main>
  );
}
function ObservationPill({ value }: { value: Observation }) {
  const { t } = useSession();
  return (
    <span className={`pill observation-${value}`}>
      <span className="small-dot" />
      {t(value)}
    </span>
  );
}
function SourcePill({ source }: { source: 'fixture' | 'hardware' }) {
  const { t } = useSession();
  return <span className={`source-pill ${source}`}>{t(source)}</span>;
}
function DeviceCard({ device }: { device: DeviceStatus }) {
  const { t, language } = useSession();
  const connection = effectiveConnection(device);
  return (
    <div className="device-item">
      <div className="device-item-head">
        <div className="device-icon">
          <Radio size={21} />
        </div>
        <div>
          <strong>{device.device_id}</strong>
          <div className={`connection ${connection}`}>
            <span className="small-dot" />
            {t(connection)}
          </div>
        </div>
        <SourcePill source={device.data_source} />
      </div>
      <div className="device-time">
        <Clock3 size={14} />
        {t('lastSeen')}
        <span>{formatTime(device.last_seen_at, language)}</span>
      </div>
      {device.heartbeat && (
        <>
          <div className="sensor-row">
            <span>{t('camera')}</span>
            <span>{t(device.heartbeat.sensors.vision)}</span>
          </div>
          <div className="sensor-row">
            <span>{t('microphone')}</span>
            <span>{t(device.heartbeat.sensors.audio)}</span>
          </div>
          {connection === 'online' && (
            <div className="device-idle">{t(device.heartbeat.busy ? 'busy' : 'ready')}</div>
          )}
        </>
      )}
    </div>
  );
}
function ModalityCard({
  modality,
  result,
}: {
  modality: 'person' | 'speech';
  result?: ModalityResult;
}) {
  const { t } = useSession();
  const Icon = modality === 'person' ? ScanFace : AudioLines;
  return (
    <article className="modality-card">
      <div className="modality-heading">
        <span className="icon-tile">
          <Icon size={24} strokeWidth={1.6} />
        </span>
        <span>{t(modality)}</span>
        <span className="modality-index">{modality === 'person' ? '01' : '02'}</span>
      </div>
      {result ? (
        <>
          <h3>{t(result.observation)}</h3>
          <div className={`score-bar observation-${result.observation}`}>
            <span style={{ width: `${(result.score ?? 0) * 100}%` }} />
          </div>
          <div className="score-line">
            <span>{t('modelScore')}</span>
            <strong>{result.score === null ? '—' : result.score.toFixed(2)}</strong>
          </div>
          {result.error_code && (
            <p className="reason">
              <span>{t('errorReason')}: </span>
              {result.error_code}
            </p>
          )}
        </>
      ) : (
        <>
          <h3 className="no-result">—</h3>
          <p>{t('noChecks')}</p>
        </>
      )}
    </article>
  );
}
function DetailDialog({ record, onClose }: { record: CheckRecord; onClose: () => void }) {
  const { t, language } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const field = (label: TranslationKey, value: ReactNode) => (
    <div className="detail-field">
      <dt>{t(label)}</dt>
      <dd>{value ?? '—'}</dd>
    </div>
  );
  return (
    <dialog
      ref={dialog}
      className="detail-dialog"
      aria-labelledby="detail-title"
      onCancel={onClose}
    >
      <header>
        <div>
          <div className="eyebrow">{t('checkDetails')}</div>
          <h2 id="detail-title">{record.check.check_id}</h2>
        </div>
        <button className="icon-button" aria-label={t('close')} onClick={onClose}>
          <X size={22} />
        </button>
      </header>
      <p>{t('detailsIntro')}</p>
      <SourcePill source={record.data_source} />
      <dl className="detail-grid">
        {field('deviceId', record.check.device_id)}
        {field('origin', t(record.check.origin))}
        {field('received', formatTime(record.received_at, language))}
        {field('captured', formatTime(record.check.captured_at_utc, language))}
        {field('firmware', record.check.firmware_version)}
        {field('policy', record.check.policy_version)}
        {field('latency', `${record.check.total_latency_ms} ms`)}
      </dl>
      {record.check.clock_status === 'unsynced' && <p className="muted">{t('unsynced')}</p>}
      <div className="details-modalities">
        {(['vision', 'audio'] as const).map((branch) => {
          const result = record.check[branch];
          return (
            <section key={branch}>
              <h3>{t(branch === 'vision' ? 'person' : 'speech')}</h3>
              <ObservationPill value={result.observation} />
              <dl>
                {field('captureStatus', t(result.capture_status))}
                {field('modelScore', result.score === null ? '—' : result.score.toFixed(2))}
                {field('model', result.model_version)}
                {field('preprocessing', result.preprocessing_version)}
                {field(
                  'inference',
                  result.inference_ms === null ? '—' : `${result.inference_ms} ms`,
                )}
                {field(
                  'capturedWindow',
                  result.window_start_uptime_ms === null
                    ? '—'
                    : `${result.window_start_uptime_ms} – ${result.window_end_uptime_ms} ms`,
                )}
                {field('errorReason', result.error_code ?? t('none'))}
                {field('quality', result.quality_flags.join(', ') || t('none'))}
              </dl>
            </section>
          );
        })}
      </div>
      <p className="muted">{t('scoreHelp')}</p>
      <button className="button primary" onClick={onClose}>
        {t('close')}
      </button>
    </dialog>
  );
}
function PatientWorkspace({
  patientId,
  patientName,
  tab,
  filters,
  setFilters,
  onHistory,
}: {
  patientId: string;
  patientName: string;
  tab: 'overview' | 'history';
  filters: { person: Observation | 'all'; source: 'fixture' | 'hardware' | 'all' };
  setFilters: (filters: {
    person: Observation | 'all';
    source: 'fixture' | 'hardware' | 'all';
  }) => void;
  onHistory: () => void;
}) {
  const { t, language } = useSession();
  const w = useWebCopy();
  const data = usePatientData(patientId);
  const { person: personFilter, source: sourceFilter } = filters;
  const [selected, setSelected] = useState<CheckRecord | null>(null);
  const latest = data.records[0];
  const filtered = data.records.filter(
    (record) =>
      (personFilter === 'all' || record.check.vision.observation === personFilter) &&
      (sourceFilter === 'all' || record.data_source === sourceFilter),
  );
  return (
    <>
      <header className="workspace-title">
        <div>
          <div className="eyebrow">
            {patientName} <span className="eyebrow-divider">/</span> {t(tab)}
          </div>
          <h1>{tab === 'history' ? t('history') : w('overview')}</h1>
          <p>{t('overviewIntro')}</p>
        </div>
        <button
          className="button secondary"
          disabled={data.refreshing}
          onClick={() => void data.refresh()}
        >
          <RefreshCw size={16} className={data.refreshing ? 'spin' : ''} />
          {t(data.refreshing ? 'refreshing' : 'refresh')}
        </button>
      </header>
      <div className="refresh-line">
        <span className="small-dot" />
        {t('lastUpdated')}: {formatTime(data.updatedAt, language)}
      </div>
      {data.error && (
        <Notice>
          {data.updatedAt && <>{t('staleData')} </>}
          {t(data.error)}
        </Notice>
      )}
      {data.loading ? (
        <div className="empty-state">{t('loading')}</div>
      ) : (
        <>
          {tab === 'overview' && (
            <div className="overview-grid">
              <section className="latest-panel">
                <div className="section-heading">
                  <h2>{t('latestCheck')}</h2>
                  {latest && <SourcePill source={latest.data_source} />}
                </div>
                {latest?.data_source === 'fixture' && (
                  <div className="fixture-banner">
                    <CircleHelp size={15} />
                    {t('fixtureNotice')}
                  </div>
                )}
                <div className="modalities">
                  <ModalityCard modality="person" result={latest?.check.vision} />
                  <ModalityCard modality="speech" result={latest?.check.audio} />
                </div>
                <div className="latest-footer">
                  <span>
                    <Clock3 size={15} />
                    {latest
                      ? `${t('received')}: ${formatTime(latest.received_at, language)}`
                      : t('noChecksHelp')}
                  </span>
                  {latest && (
                    <button className="text-button" onClick={() => setSelected(latest)}>
                      {t('viewDetails')}
                      <ArrowRight size={16} />
                    </button>
                  )}
                </div>
                <p className="score-help">{t('scoreHelp')}</p>
              </section>
              <section className="device-panel">
                <div className="section-heading">
                  <h2>{t('deviceStatus')}</h2>
                  <Wifi size={18} />
                </div>
                {data.devices.length ? (
                  data.devices.map((device) => (
                    <DeviceCard key={device.device_id} device={device} />
                  ))
                ) : (
                  <div className="device-empty">
                    <Radio size={28} />
                    <h3>{t('noDevices')}</h3>
                    <p>{t('noDevicesHelp')}</p>
                  </div>
                )}
                <p className="device-note">{t('readOnly')}</p>
              </section>
            </div>
          )}
          {tab === 'overview' && (
            <ActivityHeatmap patientId={patientId} version={latest?.record_id} />
          )}
          <section className="history-panel">
            <div className="section-heading">
              <div>
                <h2>{t(tab === 'history' ? 'history' : 'recentChecks')}</h2>
                <p className="muted">
                  {data.records.length} {t('loadedChecks').toLowerCase()}
                </p>
              </div>
              <span className="history-icon">
                <History size={20} />
              </span>
            </div>
            {tab === 'history' && (
              <>
                <div className="filters">
                  <SlidersHorizontal size={17} aria-hidden="true" />
                  <label>
                    <span className="sr-only">{t('filterResult')}</span>
                    <select
                      aria-label={t('filterResult')}
                      value={personFilter}
                      onChange={(event) =>
                        setFilters({
                          ...filters,
                          person: event.target.value as Observation | 'all',
                        })
                      }
                    >
                      <option value="all">{t('allResults')}</option>
                      {(
                        [
                          'detected',
                          'not_detected',
                          'uncertain',
                          'unable_to_assess',
                          'not_requested',
                        ] as const
                      ).map((value) => (
                        <option key={value} value={value}>
                          {t(value)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">{t('filterSource')}</span>
                    <select
                      aria-label={t('filterSource')}
                      value={sourceFilter}
                      onChange={(event) =>
                        setFilters({
                          ...filters,
                          source: event.target.value as typeof sourceFilter,
                        })
                      }
                    >
                      <option value="all">{t('allSources')}</option>
                      <option value="hardware">{t('hardware')}</option>
                      <option value="fixture">{t('fixture')}</option>
                    </select>
                  </label>
                </div>
                <p className="filters-note">{t('filtersNote')}</p>
              </>
            )}
            {(tab === 'overview' ? data.records : filtered).length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t('received')}</th>
                      <th>{t('person')}</th>
                      <th>{t('speech')}</th>
                      <th>{t('source')}</th>
                      <th>
                        <span className="sr-only">{t('viewDetails')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(tab === 'overview' ? data.records.slice(0, 3) : filtered).map((record) => (
                      <tr key={record.record_id}>
                        <td>
                          <span className="table-date">
                            {formatTime(record.received_at, language)}
                          </span>
                          <span className="table-sub">
                            {record.check.device_id} · #{record.record_id}
                          </span>
                        </td>
                        <td>
                          <ObservationPill value={record.check.vision.observation} />
                        </td>
                        <td>
                          <ObservationPill value={record.check.audio.observation} />
                        </td>
                        <td>
                          <SourcePill source={record.data_source} />
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`${t('viewDetails')} #${record.record_id}`}
                            onClick={() => setSelected(record)}
                          >
                            <ChevronRight size={19} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <History size={28} />
                <h3>{t(data.records.length ? 'noMatches' : 'noChecks')}</h3>
                {!data.records.length && <p>{t('noChecksHelp')}</p>}
              </div>
            )}
            <div className="history-footer">
              {tab === 'overview' ? (
                <button className="text-button" onClick={onHistory}>
                  {w('historyLink')}
                  <ArrowRight size={15} />
                </button>
              ) : data.nextBeforeId !== null ? (
                <button
                  className="button secondary"
                  disabled={data.loadingMore}
                  onClick={() => void data.loadMore()}
                >
                  <ArrowDown size={15} />
                  {t(data.loadingMore ? 'loading' : 'older')}
                </button>
              ) : (
                data.records.length > 0 && (
                  <span>
                    <Check size={14} />
                    {t('endHistory')}
                  </span>
                )
              )}
            </div>
          </section>
          <footer className="workspace-footer">
            <ShieldCheck size={17} />
            <p>{t('explanation')}</p>
          </footer>
        </>
      )}
      {selected && <DetailDialog record={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
function Dashboard() {
  const { user, t, language, logout, api, expire } = useSession();
  const w = useWebCopy();
  const { patients, loading, error, retry } = usePatients();
  const [hash, setHash] = useState(window.location.hash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    let busy = false;
    const refreshUnread = async () => {
      if (busy || !active) return;
      busy = true;
      try {
        const page = await api.notifications(
          { state: 'unread', source: 'all', query: '' },
          undefined,
          1,
        );
        if (active) setUnread(page.unread_total);
      } catch (failure) {
        if (active) {
          setUnread(null);
          if (failure instanceof ApiError && failure.status === 401) expire();
        }
      } finally {
        busy = false;
      }
    };
    void refreshUnread();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshUnread();
    }, 15000);
    window.addEventListener('focus', refreshUnread);
    window.addEventListener('refocus:inbox-changed', refreshUnread);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refreshUnread);
      window.removeEventListener('refocus:inbox-changed', refreshUnread);
    };
  }, [api, expire]);
  const [historyFilters, setHistoryFilters] = useState<{
    person: Observation | 'all';
    source: 'fixture' | 'hardware' | 'all';
  }>({ person: 'all', source: 'all' });
  const [reportFilters, setReportFilters] = useState<CheckFilters>({});
  const content = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const route = parseRoute(hash);
  const caregiver = user!.role === 'caregiver';
  const activePatient =
    route.page === 'patient'
      ? patients.find((patient) => patient.id === route.patientId)
      : undefined;
  const navigate = (path: string, replace = false) => {
    if (replace) {
      window.history.replaceState(null, '', `#${path}`);
      setHash(window.location.hash);
    } else {
      window.location.hash = path;
      setHash(window.location.hash);
    }
    setMenuOpen(false);
  };
  useEffect(() => {
    const changed = () => {
      setHash(window.location.hash);
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  useEffect(() => {
    content.current?.focus();
  }, [hash]);
  useEffect(() => {
    if (caregiver && !loading && !error && route.page === 'patients' && patients.length === 1)
      navigate(patientPath(patients[0].id), true);
  }, [caregiver, loading, error, patients, route.page]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuOpen]);
  const pageTitle =
    route.page === 'patient'
      ? (activePatient?.name ?? w('patients'))
      : route.page === 'missing'
        ? w('careWorkspace')
        : w(route.page);
  const tabLabel = (tab: PatientPage) => (tab === 'history' || tab === 'reports' ? t(tab) : w(tab));
  function patientContent() {
    if (!activePatient || route.page !== 'patient') return null;
    const id = activePatient.id;
    switch (route.tab) {
      case 'overview':
      case 'history':
        return (
          <>
            <PatientWorkspace
              key={id}
              patientId={id}
              patientName={activePatient.name}
              tab={route.tab}
              filters={historyFilters}
              setFilters={setHistoryFilters}
              onHistory={() => navigate(patientPath(id, 'history'))}
            />
            {route.tab === 'history' && (
              <CarePanel key={`commands-${id}`} patientId={id} mode="commands" />
            )}
          </>
        );
      case 'reports':
        return caregiver ? (
          <PendingPage title={t('reports')}>{w('reportsPermission')}</PendingPage>
        ) : (
          <Reports key={id} patientId={id} filters={reportFilters} setFilters={setReportFilters} />
        );
      case 'support':
        return (
          <>
            <header className="workspace-title">
              <div>
                <h1>{w('support')}</h1>
                <p>{w('supportIntro')}</p>
              </div>
            </header>
            <CarePanel key={`support-${id}`} patientId={id} mode="support" />
          </>
        );
      case 'observations':
        return (
          <>
            <ClinicalObservations key={id} patientId={id} />
            <CarePanel key={`notes-${id}`} patientId={id} mode="notes" />
          </>
        );
      case 'treatment':
        return <TreatmentPage key={id} patientId={id} />;
      case 'appointments':
        return <Appointments key={id} patientId={id} patients={patients} />;
      case 'details':
        return <PatientDetailsPage key={id} patientId={id} onSaved={retry} />;
    }
  }
  return (
    <div className={`app-shell quiet-care ${menuOpen ? 'navigation-open' : ''}`}>
      <a
        className="skip-link"
        href="#workspace-content"
        onClick={(event) => {
          event.preventDefault();
          content.current?.focus();
        }}
      >
        {w('skip')}
      </a>
      <aside className="sidebar" id="workspace-navigation" aria-label={w('careWorkspace')}>
        <Brand />
        <div className="sidebar-label">{w('careWorkspace')}</div>
        <nav aria-label={w('careWorkspace')}>
          <button
            className={['patient', 'patients'].includes(route.page) ? 'active' : ''}
            aria-current={['patient', 'patients'].includes(route.page) ? 'page' : undefined}
            onClick={() => {
              if (caregiver) retry();
              navigate('/patients');
            }}
          >
            <Users size={19} />
            {caregiver ? w('sharedRecords') : w('patients')}
          </button>
          <button
            className={route.page === 'calendar' ? 'active' : ''}
            aria-current={route.page === 'calendar' ? 'page' : undefined}
            onClick={() => navigate('/calendar')}
          >
            <CalendarDays size={19} />
            {w('calendar')}
          </button>
          <button
            className={route.page === 'notifications' ? 'active' : ''}
            aria-current={route.page === 'notifications' ? 'page' : undefined}
            onClick={() => navigate('/notifications')}
          >
            <Bell size={19} />
            {w('notifications')}
            {unread !== null && unread > 0 && (
              <span className="notification-count" aria-label={`${unread} ${w('notifications')}`}>
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button
            className={`account-link ${route.page === 'profile' ? 'active' : ''}`}
            aria-current={route.page === 'profile' ? 'page' : undefined}
            onClick={() => navigate('/profile')}
          >
            <span className="avatar" aria-hidden="true">
              {initials(user!.name)}
            </span>
            <span className="account-name">
              {user!.name}
              <small>{w('profile')}</small>
            </span>
          </button>
          <button
            className="signout-link"
            onClick={() => {
              window.history.replaceState(
                null,
                '',
                window.location.pathname + window.location.search,
              );
              void logout();
            }}
          >
            <LogOut size={18} />
            {t('signOut')}
          </button>
          <p>{t('research')}</p>
        </div>
      </aside>
      {menuOpen && (
        <button
          className="navigation-scrim"
          aria-label={w('closeMenu')}
          onClick={() => {
            setMenuOpen(false);
            menuButton.current?.focus();
          }}
        />
      )}
      <div className="main-area">
        <header className="topbar">
          <button
            ref={menuButton}
            className="icon-button menu-button"
            aria-label={w(menuOpen ? 'closeMenu' : 'menu')}
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <div className="breadcrumb">
            <span>{w('careWorkspace')}</span>
            <ChevronRight size={14} />
            <strong>{pageTitle}</strong>
          </div>
          <Languages />
        </header>
        <main
          ref={content}
          id="workspace-content"
          tabIndex={-1}
          className="workspace"
          lang={language}
        >
          {route.page === 'profile' ? (
            <Profile languages={<Languages />} />
          ) : loading ? (
            <div className="empty-state" role="status">
              {t('loading')}
            </div>
          ) : error ? (
            <>
              <Notice>{t(error)}</Notice>
              <button className="button secondary" onClick={retry}>
                {t('retry')}
              </button>
            </>
          ) : route.page === 'patients' ? (
            <PatientDirectory
              onRefresh={retry}
              patients={patients}
              open={(id) => navigate(patientPath(id))}
              onRegistered={(id) => {
                retry();
                navigate(patientPath(id, 'details'));
              }}
            />
          ) : route.page === 'calendar' ? (
            <Appointments patients={patients} />
          ) : route.page === 'notifications' ? (
            <Notifications navigate={navigate} />
          ) : activePatient && route.page === 'patient' ? (
            <>
              <section className="patient-context" aria-label={w('sharedRecords')}>
                <div className="patient-identity">
                  <span className="avatar large" aria-hidden="true">
                    {initials(activePatient.name)}
                  </span>
                  <div>
                    {!caregiver ? (
                      <label className="context-selector">
                        <span className="sr-only">{t('selectPatient')}</span>
                        <select
                          aria-label={t('selectPatient')}
                          value={activePatient.id}
                          onChange={(event) => navigate(patientPath(event.target.value, route.tab))}
                        >
                          {patients.map((patient) => (
                            <option key={patient.id} value={patient.id}>
                              {patient.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <h2>{activePatient.name}</h2>
                    )}
                    <p className="muted">
                      {w('patientId')}: {activePatient.id}
                    </p>
                  </div>
                </div>
                <div className="patient-context-actions">
                  {!caregiver && (
                    <button className="text-button" onClick={() => navigate('/patients')}>
                      {w('backPatients')}
                    </button>
                  )}
                  <button
                    className="button secondary"
                    onClick={() => navigate(patientPath(activePatient.id, 'details'))}
                  >
                    {w('contacts')}
                  </button>
                </div>
              </section>
              <nav className="patient-tabs" aria-label={w('sharedRecords')}>
                {patientPages
                  .filter((tab) => !caregiver || tab !== 'reports')
                  .map((tab) => (
                    <button
                      key={tab}
                      className={tab === route.tab ? 'active' : ''}
                      aria-current={tab === route.tab ? 'page' : undefined}
                      onClick={() => navigate(patientPath(activePatient.id, tab))}
                    >
                      {tabLabel(tab)}
                    </button>
                  ))}
              </nav>
              {patientContent()}
            </>
          ) : (
            <Notice>{route.page === 'patient' ? w('notAssigned') : w('unavailablePage')}</Notice>
          )}
        </main>
      </div>
    </div>
  );
}
export default function App() {
  const { user, language } = useSession();
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return user ? (
    <CareDraftProvider key={user.id}>
      <Dashboard key={user.id} />
    </CareDraftProvider>
  ) : (
    <Login />
  );
}
