import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  AudioLines,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Focus,
  History,
  LayoutDashboard,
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
  formatTime,
  type CheckRecord,
  type DeviceStatus,
  type ModalityResult,
  type Observation,
  type TranslationKey,
} from '@refocus/shared';
import { usePatientData, usePatients, useSession } from '@refocus/shared/react';

function Brand() {
  return (
    <div className="brand">
      <span className="brand-symbol">
        <Focus size={24} strokeWidth={1.6} />
      </span>
      <span>
        ReFocus<span className="brand-dot">.</span>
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
function Login() {
  const { t, login, authError, busy } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await login(username.trim(), password);
    setPassword('');
  };
  return (
    <main className="login-page">
      <div className="login-art">
        <Brand />
        <div className="login-art-content">
          <div className="eyebrow light">
            <span className="small-dot" /> {t('research')}
          </div>
          <h1>{t('welcome')}</h1>
          <p>{t('loginIntro')}</p>
          <div className="orbit-art" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="orbit orbit-three" />
            <div className="orbit-core">
              <Focus size={58} strokeWidth={1} />
            </div>
            <span className="orbit-node one">
              <ScanFace size={22} />
            </span>
            <span className="orbit-node two">
              <AudioLines size={22} />
            </span>
          </div>
        </div>
        <p className="login-art-footer">{t('researchFooter')}</p>
      </div>
      <div className="login-form-side">
        <div className="login-top">
          <Languages />
        </div>
        <form onSubmit={submit} className="login-form">
          <span className="icon-tile">
            <ShieldCheck size={24} />
          </span>
          <div className="eyebrow">{t('workspace')}</div>
          <h2>{t('signIn')}</h2>
          <p>{t('loginHelp')}</p>
          <label>
            {t('username')}
            <input
              type="email"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy}
              placeholder="name@refocus.test"
            />
          </label>
          <label>
            {t('password')}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </label>
          {authError && <Notice>{t(authError)}</Notice>}
          <button className="button primary login-submit" disabled={busy}>
            {busy ? t('loading') : t('signIn')}
            <ArrowRight size={18} />
          </button>
          <p className="session-note">
            <Clock3 size={15} />
            {t('sessionNote')}
          </p>
        </form>
        <p className="login-bottom">{t('explanation')}</p>
      </div>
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
}: {
  patientId: string;
  patientName: string;
  tab: 'overview' | 'history';
}) {
  const { t, language, user } = useSession();
  const data = usePatientData(patientId);
  const [personFilter, setPersonFilter] = useState<Observation | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<'fixture' | 'hardware' | 'all'>('all');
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
          <h1>{t(tab === 'history' ? 'history' : 'observations')}</h1>
          <p>{t(user?.role === 'patient' ? 'patientIntro' : 'overviewIntro')}</p>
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
            <div className="filters">
              <SlidersHorizontal size={17} aria-hidden="true" />
              <label>
                <span className="sr-only">{t('filterResult')}</span>
                <select
                  aria-label={t('filterResult')}
                  value={personFilter}
                  onChange={(event) => setPersonFilter(event.target.value as Observation | 'all')}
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
                  onChange={(event) => setSourceFilter(event.target.value as typeof sourceFilter)}
                >
                  <option value="all">{t('allSources')}</option>
                  <option value="hardware">{t('hardware')}</option>
                  <option value="fixture">{t('fixture')}</option>
                </select>
              </label>
            </div>
            <p className="filters-note">{t('filtersNote')}</p>
            {filtered.length ? (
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
                    {filtered.map((record) => (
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
              {data.nextBeforeId !== null ? (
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
  const { user, t, language, logout } = useSession();
  const { patients, loading, error, retry } = usePatients();
  const [selection, setSelection] = useState('');
  const [tab, setTab] = useState<'overview' | 'history'>('overview');
  const activePatient = patients.find((patient) => patient.id === selection) ?? patients[0];
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <div className="sidebar-label">
          {t(user!.role === 'patient' ? 'patientWorkspace' : 'workspace')}
        </div>
        <nav aria-label={t('workspace')}>
          <button
            className={tab === 'overview' ? 'active' : ''}
            aria-current={tab === 'overview' ? 'page' : undefined}
            onClick={() => setTab('overview')}
          >
            <LayoutDashboard size={19} />
            {t('overview')}
            <span className="nav-dot" />
          </button>
          <button
            className={tab === 'history' ? 'active' : ''}
            aria-current={tab === 'history' ? 'page' : undefined}
            onClick={() => setTab('history')}
          >
            <History size={19} />
            {t('history')}
          </button>
        </nav>
        <div className="sidebar-context">
          <div className="sidebar-label">
            <Users size={14} />
            {t('assignedPatients')}
          </div>
          {patients.map((patient) => (
            <button
              className={`patient-nav ${activePatient?.id === patient.id ? 'selected' : ''}`}
              key={patient.id}
              onClick={() => setSelection(patient.id)}
            >
              <span className="avatar">
                {patient.name
                  .split(' ')
                  .map((word) => word[0])
                  .slice(-2)
                  .join('')}
              </span>
              <span>{patient.name}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="research-label">
            <Activity size={18} />
            <span>{t('research')}</span>
          </div>
          <p>{t('researchFooter')}</p>
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>ReFocus</span>
            <ChevronRight size={14} />
            <strong>{t(user!.role)}</strong>
          </div>
          <div className="topbar-actions">
            <Languages />
            <span className="topbar-divider" />
            <span className="user-name">{user!.name}</span>
            <button
              className="icon-button logout"
              aria-label={t('signOut')}
              onClick={() => void logout()}
            >
              <LogOut size={19} />
            </button>
          </div>
        </header>
        <main className="workspace" lang={language}>
          <div className="mobile-patient-select">
            {activePatient && (
              <label>
                {t('selectPatient')}
                <select
                  value={activePatient.id}
                  onChange={(event) => setSelection(event.target.value)}
                >
                  {patients.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {loading ? (
            <div className="empty-state">{t('loading')}</div>
          ) : error ? (
            <>
              <Notice>{t(error)}</Notice>
              <button className="button secondary" onClick={retry}>
                {t('retry')}
              </button>
            </>
          ) : activePatient ? (
            <PatientWorkspace
              key={activePatient.id}
              patientId={activePatient.id}
              patientName={activePatient.name}
              tab={tab}
            />
          ) : (
            <div className="empty-state">
              <Users size={30} />
              <h2>{t('noPatients')}</h2>
            </div>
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
  return user ? <Dashboard key={user.id} /> : <Login />;
}
