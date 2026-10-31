import { useEffect, useState } from 'react';
import { ArrowDown, Download, MessageCircle, Radio } from 'lucide-react';
import { formatTime, type CheckFilters, type Observation, type Report } from '@refocus/shared';
import { errorKey, usePatientData, useSession } from '@refocus/shared/react';
import { useCareData, useWorkflowAction } from '@refocus/shared/workflows';
export function CarePanel({
  patientId,
  mode,
}: {
  patientId: string;
  mode: 'notes' | 'support' | 'commands';
}) {
  const { t, language, user, api } = useSession();
  const data = useCareData(patientId);
  const ack = useWorkflowAction();
  const statusKey = (status: string) =>
    status === 'expired'
      ? 'expiredCommand'
      : status === 'failed'
        ? 'failedCommand'
        : (status as 'queued' | 'accepted' | 'completed' | 'rejected');
  return (
    <>
      {mode !== 'commands' && (
        <section className={`workflow-panel care-mode-${mode}`}>
          <div className="section-heading">
            <h2>{t(mode === 'notes' ? 'notes' : 'supportRequests')}</h2>
            <MessageCircle size={19} />
          </div>
          <p className="workflow-intro">{t('selfReportHelp')}</p>
          {data.error && (
            <p role="alert" className="notice">
              {t(data.error)}
            </p>
          )}
          {data.loading ? (
            <p className="workflow-intro">{t('loading')}</p>
          ) : (
            <div className="care-grid">
              {mode === 'notes' && (
                <section className="care-list">
                  <h3>{t('notes')}</h3>
                  {!data.error && data.notes.length === 0 && (
                    <p className="muted">{t('noNotes')}</p>
                  )}
                  {data.notes.map((note) => (
                    <article className="care-record" key={note.id}>
                      <span className="source-pill hardware">{t('selfReport')}</span>
                      <p className="care-text">{note.text}</p>
                      <p className="muted">
                        {formatTime(note.created_at, language)}
                        {note.check_record_id !== null && ` · #${note.check_record_id}`}
                      </p>
                    </article>
                  ))}
                  {data.nextNote !== null && (
                    <button
                      className="button secondary"
                      disabled={data.paging}
                      onClick={() => void data.older('notes')}
                    >
                      <ArrowDown size={14} />
                      {t('moreNotes')}
                    </button>
                  )}
                </section>
              )}
              {mode === 'support' && (
                <section className="care-list">
                  <h3>{t('supportRequests')}</h3>
                  {!data.error && data.support.length === 0 && (
                    <p className="muted">{t('noSupport')}</p>
                  )}
                  {ack.error && (
                    <p role="alert" className="notice">
                      {t(ack.error)}
                    </p>
                  )}
                  {data.support.map((request) => (
                    <article className="care-record" key={request.id}>
                      <span
                        className={`source-pill ${request.status === 'open' ? 'fixture' : 'hardware'}`}
                      >
                        {t(request.status)}
                      </span>
                      <p className="care-text">{request.text}</p>
                      <span className="source-pill hardware">
                        {t(
                          request.request_type === 'special_request' ? 'specialRequest' : 'checkIn',
                        )}
                      </span>
                      {request.urgent && <span className="urgent-label">{t('patientUrgent')}</span>}
                      <p className="muted">
                        {formatTime(request.created_at, language)}
                        {request.check_record_id !== null && ` · #${request.check_record_id}`}
                      </p>
                      {request.acknowledged_at && (
                        <p className="muted">
                          {t('acknowledgedAt')}: {formatTime(request.acknowledged_at, language)}
                          {request.acknowledged_by && ` · ${request.acknowledged_by}`}
                        </p>
                      )}
                      {user?.role === 'caregiver' && request.status === 'open' && (
                        <button
                          className="button secondary"
                          disabled={ack.busy}
                          onClick={() =>
                            void ack.run(async () => {
                              await api.acknowledgeSupport(patientId, request.id);
                              await data.refresh();
                            })
                          }
                        >
                          {t('acknowledge')}
                        </button>
                      )}
                    </article>
                  ))}
                  {data.nextSupport !== null && (
                    <button
                      className="button secondary"
                      disabled={data.paging}
                      onClick={() => void data.older('support')}
                    >
                      <ArrowDown size={14} />
                      {t('moreSupport')}
                    </button>
                  )}
                </section>
              )}
            </div>
          )}
        </section>
      )}
      {mode === 'commands' && (
        <section className="workflow-panel">
          {data.error && (
            <p className="notice" role="alert">
              {t(data.error)}
            </p>
          )}
          {data.loading && (
            <p className="workflow-intro" role="status">
              {t('loading')}
            </p>
          )}
          <div className="section-heading">
            <h2>{t('remoteChecks')}</h2>
            <Radio size={19} />
          </div>
          <p className="workflow-intro">
            {t('remoteHelp')} {t('remoteExpiry')}
          </p>
          <p className="workflow-intro muted">{t('recentCommands')}</p>
          {!data.loading && !data.error && data.commands.length === 0 && (
            <p className="workflow-intro muted">{t('noCommands')}</p>
          )}
          {data.commands.map((item) => (
            <article className="command-record" key={item.command_id}>
              <div>
                <strong>{item.device_id}</strong>
                <span className={`source-pill ${item.data_source}`}>{t(item.data_source)}</span>
                <p className="muted">
                  {formatTime(item.created_at, language)} · {item.command_id}
                </p>
              </div>
              <div className="command-state">
                <strong>{t(statusKey(item.status))}</strong>
                {item.record_id !== null && <p className="muted">#{item.record_id}</p>}
                {item.reason_code && <p className="muted">{item.reason_code}</p>}
                {item.late_completion && <p className="muted">{t('lateCompletion')}</p>}
              </div>
            </article>
          ))}
        </section>
      )}
    </>
  );
}

export function Reports({
  patientId,
  filters,
  setFilters,
}: {
  patientId: string;
  filters: CheckFilters;
  setFilters: (filters: CheckFilters) => void;
}) {
  const { t, api, language, expire } = useSession();
  const [from, setFrom] = useState(filters.from_utc?.slice(0, 10) ?? '');
  const [through, setThrough] = useState(
    filters.to_utc
      ? new Date(Date.parse(filters.to_utc) - 86400000).toISOString().slice(0, 10)
      : '',
  );
  const [vision, setVision] = useState<Observation | ''>(filters.vision ?? '');
  const [audio, setAudio] = useState<Observation | ''>(filters.audio ?? '');
  const [source, setSource] = useState<'fixture' | 'hardware' | ''>(filters.source ?? '');
  const [invalid, setInvalid] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [reportError, setReportError] = useState<ReturnType<typeof errorKey> | null>(null);
  const data = usePatientData(patientId, filters);
  const download = useWorkflowAction();
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    let active = true;
    setReport(null);
    setReportError(null);
    api
      .report(patientId, JSON.parse(filterKey))
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((error) => {
        if (active) {
          const key = errorKey(error);
          if (key === 'expired') expire();
          else setReportError(key);
        }
      });
    return () => {
      active = false;
    };
  }, [api, patientId, filterKey, expire, data.updatedAt]);
  const apply = () => {
    if (from && through && through < from) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setFilters({
      ...(from ? { from_utc: `${from}T00:00:00Z` } : {}),
      ...(through
        ? { to_utc: new Date(Date.parse(`${through}T00:00:00Z`) + 86400000).toISOString() }
        : {}),
      ...(vision ? { vision } : {}),
      ...(audio ? { audio } : {}),
      ...(source ? { source } : {}),
    });
  };
  const observations: Observation[] = [
    'detected',
    'not_detected',
    'uncertain',
    'unable_to_assess',
    'not_requested',
  ];
  return (
    <>
      <header className="workspace-title">
        <div>
          <div className="eyebrow">{t('reports')}</div>
          <h1>{t('reports')}</h1>
          <p>{t('reportIntro')}</p>
        </div>
      </header>
      <section className="workflow-panel report-panel">
        <form
          className="report-filters"
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <label>
            {t('fromDate')}
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            {t('toDate')}
            <input
              type="date"
              value={through}
              onChange={(event) => setThrough(event.target.value)}
            />
          </label>
          <label>
            {t('person')}
            <select
              aria-label={t('person')}
              value={vision}
              onChange={(event) => setVision(event.target.value as typeof vision)}
            >
              <option value="">{t('allResults')}</option>
              {observations.map((value) => (
                <option key={value} value={value}>
                  {t(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('speech')}
            <select
              aria-label={t('speech')}
              value={audio}
              onChange={(event) => setAudio(event.target.value as typeof audio)}
            >
              <option value="">{t('allSpeech')}</option>
              {observations.map((value) => (
                <option key={value} value={value}>
                  {t(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('source')}
            <select
              aria-label={t('source')}
              value={source}
              onChange={(event) => setSource(event.target.value as typeof source)}
            >
              <option value="">{t('allSources')}</option>
              <option value="fixture">{t('fixture')}</option>
              <option value="hardware">{t('hardware')}</option>
            </select>
          </label>
          <button className="button primary">{t('applyFilters')}</button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setFrom('');
              setThrough('');
              setVision('');
              setAudio('');
              setSource('');
              setFilters({});
              setInvalid(false);
            }}
          >
            {t('clearFilters')}
          </button>
        </form>
        <p className="muted">{t('filterBasis')}</p>
        {invalid && (
          <p role="alert" className="notice">
            {t('invalidDates')}
          </p>
        )}
        {(reportError || data.error) && (
          <p role="alert" className="notice">
            {t(reportError ?? data.error!)}
          </p>
        )}
        <div className="report-total">
          <span>{t('matchingChecks')}</span>
          <strong>{report?.total ?? '—'}</strong>
          <button
            className="button secondary"
            disabled={download.busy || !report}
            onClick={() =>
              void download.run(async () => {
                const csv = await api.exportCsv(patientId, filters);
                const url = URL.createObjectURL(
                  new Blob([csv], { type: 'text/csv;charset=utf-8' }),
                );
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = 'refocus-checks.csv';
                anchor.click();
                setTimeout(() => URL.revokeObjectURL(url), 2000);
              })
            }
          >
            <Download size={15} />
            {t('exportCsv')}
          </button>
        </div>
        {download.error && (
          <p role="alert" className="notice">
            {t(download.error)}
          </p>
        )}
        <div className="care-grid">
          {(['vision', 'audio'] as const).map((branch) => (
            <div className="report-counts" key={branch}>
              <h3>{t(branch === 'vision' ? 'person' : 'speech')}</h3>
              {observations.map((value) => (
                <div className="sensor-row" key={value}>
                  <span>{t(value)}</span>
                  <strong>{report ? (report[branch][value] ?? 0) : '—'}</strong>
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="muted">
          {t('fixture')}: {report ? (report.sources.fixture ?? 0) : '—'} · {t('hardware')}:{' '}
          {report ? (report.sources.hardware ?? 0) : '—'}
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('received')}</th>
                <th>{t('person')}</th>
                <th>{t('speech')}</th>
                <th>{t('source')}</th>
              </tr>
            </thead>
            <tbody>
              {data.records.map((record) => (
                <tr key={record.record_id}>
                  <td>
                    {formatTime(record.received_at, language)} · #{record.record_id}
                  </td>
                  <td>{t(record.check.vision.observation)}</td>
                  <td>{t(record.check.audio.observation)}</td>
                  <td>{t(record.data_source)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.loading && <p>{t('loading')}</p>}
        {data.nextBeforeId !== null && (
          <button
            className="button secondary"
            disabled={data.loadingMore}
            onClick={() => void data.loadMore()}
          >
            {t('older')}
          </button>
        )}
      </section>
    </>
  );
}
