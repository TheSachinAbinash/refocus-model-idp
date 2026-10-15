import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import {
  type AppointmentData,
  type AppointmentRecord,
  type Patient,
  type Versioned,
} from '@refocus/shared';
import { useSession } from '@refocus/shared/react';
import { newRequestId } from '@refocus/shared/workflows';
import { RecordEditor, useCareDraftValue, useCareResource, VersionHistory } from './CareRecords';
import { useScheduleCopy } from './schedule-copy';

const DAY = 86400000;
function dateKey(when: string | Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(when));
  return ['year', 'month', 'day']
    .map((key) => parts.find((part) => part.type === key)!.value)
    .join('-');
}
function localInput(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function AppointmentFields({
  value,
  change,
}: {
  value: AppointmentData;
  change: (value: AppointmentData) => void;
}) {
  const c = useScheduleCopy();
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="editor-stack">
      <label className="care-field">
        <span>{c('title')}</span>
        <input
          aria-label={c('title')}
          required
          maxLength={160}
          value={value.title}
          onChange={(e) => change({ ...value, title: e.target.value })}
        />
      </label>
      <div className="editor-grid">
        {(['start_at', 'end_at'] as const).map((key) => (
          <label className="care-field" key={key}>
            <span>{c(key === 'start_at' ? 'start' : 'end')}</span>
            <input
              aria-label={c(key === 'start_at' ? 'start' : 'end')}
              required
              type="datetime-local"
              value={localInput(value[key])}
              onChange={(e) => {
                if (e.target.value)
                  change({
                    ...value,
                    [key]: new Date(e.target.value).toISOString(),
                    timezone: browserZone,
                  });
              }}
            />
          </label>
        ))}
      </div>
      <p className="muted">
        {c('browserTime')} {browserZone}
      </p>
      <label className="care-field">
        <span>{c('status')}</span>
        <select
          aria-label={c('status')}
          value={value.status}
          onChange={(e) =>
            change({ ...value, status: e.target.value as AppointmentData['status'] })
          }
        >
          {(['scheduled', 'completed', 'cancelled', 'missed'] as const).map((status) => (
            <option value={status} key={status}>
              {c(status)}
            </option>
          ))}
        </select>
      </label>
      <label className="care-field">
        <span>{c('notes')}</span>
        <textarea
          aria-label={c('notes')}
          rows={3}
          maxLength={2000}
          value={value.notes}
          onChange={(e) => change({ ...value, notes: e.target.value })}
        />
      </label>
    </div>
  );
}
function AppointmentView({ value, zone }: { value: AppointmentData; zone: string }) {
  const c = useScheduleCopy();
  const { language } = useSession();
  const format = (date: string) =>
    new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-GB', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone: zone,
    }).format(new Date(date));
  return (
    <div className="appointment-summary">
      <h3>{value.title}</h3>
      <span className={`appointment-status ${value.status}`}>{c(value.status)}</span>
      <p>
        {format(value.start_at)} – {format(value.end_at)}
      </p>
      <p className="muted">{zone}</p>
      <p className="record-text">{value.notes}</p>
    </div>
  );
}
type Selection = { patientId: string; id: string; isNew: boolean; start: string };
export function Appointments({ patients, patientId }: { patients: Patient[]; patientId?: string }) {
  const { api, user, t, language } = useSession();
  const c = useScheduleCopy();
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [anchor, setAnchor] = useState(() => dateKey(new Date(), zone));
  const [mode, setMode] = useState<'month' | 'week' | 'agenda'>(() =>
    window.innerWidth <= 760 ? 'agenda' : 'month',
  );
  const [newPatient, setNewPatient] = useState(patientId ?? patients[0]?.id ?? '');
  const [selection, select] = useCareDraftValue<Selection>(
    `appointment-selection:${patientId ?? 'all'}`,
  );
  const profile = useCareResource(() => api.profile(), 'calendar-profile');
  useEffect(() => {
    if (profile.value && profile.value.version > 0) {
      setZone(profile.value.data.timezone);
    }
  }, [profile.value]);
  const [year, month, day] = anchor.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1, mode === 'week' ? day : 1));
  first.setUTCDate(first.getUTCDate() - first.getUTCDay());
  const days = Array.from({ length: mode === 'week' ? 7 : 42 }, (_, index) =>
    new Date(first.getTime() + index * DAY).toISOString().slice(0, 10),
  );
  const from = new Date(first.getTime() - 2 * DAY).toISOString();
  const through = new Date(first.getTime() + (days.length + 2) * DAY).toISOString();
  const resource = useCareResource(
    async () => {
      const items: AppointmentRecord[] = [];
      let after: number | undefined;
      do {
        const page = await api.appointments(from, through, patientId, after);
        items.push(...page.items);
        if (page.next_after_id !== null && after !== undefined && page.next_after_id <= after)
          throw new Error('Non-advancing appointment cursor');
        after = page.next_after_id ?? undefined;
      } while (after !== undefined);
      return [...new Map(items.map((item) => [item.record_id, item])).values()].sort(
        (a, b) => Date.parse(a.data.start_at) - Date.parse(b.data.start_at),
      );
    },
    `${patientId ?? 'all'}:${from}:${through}`,
  );
  const visible = (resource.value ?? []).filter(
    (event) =>
      days.includes(dateKey(event.data.start_at, zone)) ||
      days.includes(dateKey(new Date(Date.parse(event.data.end_at) - 1), zone)),
  );
  const selectedEvent = resource.value?.find(
    (event) => event.record_id === selection?.id && event.patient_id === selection.patientId,
  );
  const owner = selection?.isNew || selectedEvent?.data.clinician_id === user!.id;
  const formatter = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-GB', { ...options, timeZone: zone });
  function move(amount: number) {
    const date =
      mode === 'week'
        ? new Date(Date.UTC(year, month - 1, day + amount * 7))
        : new Date(Date.UTC(year, month - 1 + amount, 1));
    setAnchor(date.toISOString().slice(0, 10));
  }
  const eventButton = (event: AppointmentRecord) => (
    <button
      className={`calendar-event ${event.data.status}`}
      key={event.record_id}
      onClick={() =>
        select({
          patientId: event.patient_id,
          id: event.record_id,
          isNew: false,
          start: event.data.start_at,
        })
      }
    >
      <strong>{event.patient_name}</strong>
      <span>
        {formatter({ hour: 'numeric', minute: '2-digit' }).format(new Date(event.data.start_at))}–
        {formatter({ hour: 'numeric', minute: '2-digit' }).format(new Date(event.data.end_at))}
      </span>
      <span>{event.data.title}</span>
      <small>{c(event.data.status)}</small>
    </button>
  );
  async function selectedLoad(): Promise<Versioned<AppointmentData>> {
    if (!selection) throw new Error('No appointment selected');
    if (!selection.isNew) return api.appointment(selection.patientId, selection.id);
    return {
      record_id: selection.id,
      version: 0,
      data: {
        title: '',
        start_at: selection.start,
        end_at: new Date(Date.parse(selection.start) + 1800000).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        clinician_id: user!.id,
        status: 'scheduled',
        notes: '',
      },
      author_id: null,
      author_name: null,
      created_at: null,
      change_reason: null,
    };
  }
  return (
    <div className="care-page">
      <header className="workspace-title">
        <div>
          <h1>{c(patientId ? 'appointments' : 'calendar')}</h1>
          <p>
            {c('zone')}: {zone}
          </p>
        </div>
        {user?.role === 'clinician' && (
          <div className="appointment-create">
            {!patientId && (
              <label className="care-field">
                <span className="sr-only">{c('selectPatient')}</span>
                <select
                  aria-label={c('selectPatient')}
                  value={newPatient}
                  onChange={(e) => setNewPatient(e.target.value)}
                >
                  {patients.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              className="button primary"
              disabled={!newPatient || !!selection}
              onClick={() => {
                const start = new Date(Date.now() + 3600000);
                start.setMinutes(0, 0, 0);
                select({
                  patientId: newPatient,
                  id: newRequestId(),
                  isNew: true,
                  start: start.toISOString(),
                });
              }}
            >
              <Plus size={16} />
              {c('add')}
            </button>
          </div>
        )}
      </header>
      {selection && (
        <div className="care-page">
          <div className="selected-appointment-heading">
            <h2>{patients.find((patient) => patient.id === selection.patientId)?.name}</h2>
            <button className="icon-button" aria-label={c('close')} onClick={() => select(null)}>
              <X size={20} />
            </button>
          </div>
          <RecordEditor
            key={`${selection.patientId}:${selection.id}`}
            scope={`${selection.patientId}:appointment:${selection.id}`}
            title={c('appointment')}
            load={selectedLoad}
            save={(body) => api.saveAppointment(selection.patientId, selection.id, body)}
            canEdit={user?.role === 'clinician' && !!owner}
            startEditing={selection.isNew}
            onDiscard={() => {
              if (selection.isNew) select(null);
            }}
            onSaved={async () => {
              select(null);
              await resource.refresh();
            }}
            fields={(value, change) => <AppointmentFields value={value} change={change} />}
            view={(value) => <AppointmentView value={value} zone={zone} />}
          />
          {!selection.isNew && (
            <VersionHistory
              key={selection.id}
              patientId={selection.patientId}
              kind="appointment"
              recordId={selection.id}
              renderRecord={(data) => (
                <AppointmentView value={data as AppointmentData} zone={zone} />
              )}
            />
          )}
        </div>
      )}
      <section className="quiet-panel calendar-panel">
        <div className="calendar-toolbar">
          <div className="calendar-period">
            <button className="icon-button" aria-label={c('previous')} onClick={() => move(-1)}>
              <ChevronLeft size={18} />
            </button>
            <h2>
              {formatter({ month: 'long', year: 'numeric' }).format(
                new Date(`${anchor}T12:00:00Z`),
              )}
            </h2>
            <button className="icon-button" aria-label={c('next')} onClick={() => move(1)}>
              <ChevronRight size={18} />
            </button>
            <button
              className="button secondary"
              onClick={() => setAnchor(dateKey(new Date(), zone))}
            >
              {c('today')}
            </button>
          </div>
          <div className="calendar-modes">
            {(['month', 'week', 'agenda'] as const).map((view) => (
              <button key={view} aria-pressed={mode === view} onClick={() => setMode(view)}>
                {c(view)}
              </button>
            ))}
          </div>
        </div>
        {resource.error && (
          <div className="notice" role="alert">
            {t(resource.error)}
            <button className="text-button" onClick={() => void resource.refresh()}>
              {t('retry')}
            </button>
          </div>
        )}
        {resource.busy && (
          <p className="calendar-loading" role="status">
            {t('loading')}
          </p>
        )}
        {mode === 'agenda' ? (
          <div className="calendar-agenda">
            {!resource.busy && !resource.error && !visible.length && (
              <p className="empty-state">{c('empty')}</p>
            )}
            {visible.map((event) => (
              <article key={event.record_id}>
                <h3>{formatter({ dateStyle: 'full' }).format(new Date(event.data.start_at))}</h3>
                {eventButton(event)}
              </article>
            ))}
          </div>
        ) : (
          <div className="calendar-scroll">
            <div className="calendar-weekdays">
              {days.slice(0, 7).map((date) => (
                <span key={date}>
                  {new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-GB', {
                    weekday: 'short',
                    timeZone: 'UTC',
                  }).format(new Date(date))}
                </span>
              ))}
            </div>
            <div className={`calendar-grid ${mode}`}>
              {days.map((date) => (
                <div
                  className={`calendar-day ${date.slice(0, 7) !== anchor.slice(0, 7) ? 'outside-month' : ''} ${date === dateKey(new Date(), zone) ? 'today' : ''}`}
                  key={date}
                >
                  <span className="calendar-day-number">{Number(date.slice(-2))}</span>
                  {visible
                    .filter(
                      (event) =>
                        dateKey(event.data.start_at, zone) <= date &&
                        dateKey(new Date(Date.parse(event.data.end_at) - 1), zone) >= date,
                    )
                    .map(eventButton)}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
