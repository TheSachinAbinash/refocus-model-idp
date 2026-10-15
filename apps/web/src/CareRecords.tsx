import {
  createContext,
  cloneElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Plus, Save } from 'lucide-react';
import {
  ApiError,
  formatTime,
  type CareChange,
  type ClinicalData,
  type PatientDetails,
  type PatientRegistration,
  type ProfileData,
  type TreatmentData,
  type Versioned,
  type CaregiverData,
} from '@refocus/shared';
import { errorKey, useSession } from '@refocus/shared/react';
import { newRequestId } from '@refocus/shared/workflows';
import { useCareCopy } from './care-copy';

type Draft<T> = {
  data: T;
  version: number;
  reason: string;
  requestId: string;
  locked: boolean;
  conflict: boolean;
  review: boolean;
};
type DraftStore = { values: Record<string, unknown>; put: (key: string, value: unknown) => void };
const Drafts = createContext<DraftStore | null>(null);
export function CareDraftProvider({ children }: { children: ReactNode }) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const put = useCallback(
    (key: string, value: unknown) =>
      setValues((old) => {
        const next = { ...old };
        if (value === null) delete next[key];
        else next[key] = value;
        return next;
      }),
    [],
  );
  return <Drafts.Provider value={{ values, put }}>{children}</Drafts.Provider>;
}
function useDraft<T>(key: string) {
  const store = useContext(Drafts);
  if (!store) throw new Error('CareDraftProvider required');
  return [
    store.values[key] as Draft<T> | undefined,
    (value: Draft<T> | null) => store.put(key, value),
  ] as const;
}
export function useCareDraftValue<T>(key: string) {
  const store = useContext(Drafts)!;
  return [store.values[key] as T | undefined, (value: T | null) => store.put(key, value)] as const;
}
export function useCareResource<T>(loader: () => Promise<T>, scope: string, enabled = true) {
  const { expire } = useSession();
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const loadRef = useRef(loader);
  loadRef.current = loader;
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    setBusy(true);
    setError(null);
    try {
      const result = await loadRef.current();
      if (generation.current === id) {
        setValue(result);
        return result;
      }
    } catch (failure) {
      if (generation.current === id) {
        if (errorKey(failure) === 'expired') expire();
        else {
          if (errorKey(failure) === 'accessError') setValue(null);
          setError(errorKey(failure));
        }
      }
    } finally {
      if (generation.current === id) setBusy(false);
    }
    return null;
  }, [expire]);
  useEffect(() => {
    if (!enabled) {
      setBusy(false);
      return;
    }
    setValue(null);
    void refresh();
    return () => {
      generation.current++;
    };
  }, [scope, refresh, enabled]);
  return { value, setValue, error, busy, refresh };
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="care-field">
      <span>{label}</span>
      {isValidElement<{ 'aria-label'?: string }>(children)
        ? cloneElement(children, { 'aria-label': label })
        : children}
    </label>
  );
}
function SummaryField({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value || '—'}</dd>
    </div>
  );
}
export function DetailsFields({
  value,
  change,
  caregiver = false,
}: {
  value: PatientDetails;
  change: (data: PatientDetails) => void;
  caregiver?: boolean;
}) {
  const c = useCareCopy();
  return (
    <div className="editor-stack">
      <div className="editor-grid">
        <Field label={c('name')}>
          <input
            required
            maxLength={160}
            value={value.name}
            readOnly={caregiver}
            onChange={(e) => change({ ...value, name: e.target.value })}
          />
        </Field>
        <Field label={c('dob')}>
          <input
            type="date"
            value={value.date_of_birth ?? ''}
            readOnly={caregiver}
            onChange={(e) => change({ ...value, date_of_birth: e.target.value || null })}
          />
        </Field>
        <Field label={c('phone')}>
          <input
            type="tel"
            maxLength={80}
            value={value.phone}
            onChange={(e) => change({ ...value, phone: e.target.value })}
          />
        </Field>
      </div>
      {caregiver && <p className="muted">{c('caregiverHelp')}</p>}
      <h3>{c('contacts')}</h3>
      {value.contacts.map((contact, index) => (
        <div className="care-row" key={index}>
          <div className="editor-grid">
            {(['name', 'relationship', 'phone'] as const).map((key) => (
              <Field key={key} label={c(key === 'name' ? 'contactName' : key)}>
                <input
                  required
                  type={key === 'phone' ? 'tel' : 'text'}
                  maxLength={key === 'name' ? 160 : 80}
                  value={contact[key]}
                  onChange={(e) =>
                    change({
                      ...value,
                      contacts: value.contacts.map((item, i) =>
                        i === index ? { ...item, [key]: e.target.value } : item,
                      ),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <label className="check-field">
            <input
              type="checkbox"
              checked={contact.emergency}
              onChange={(e) =>
                change({
                  ...value,
                  contacts: value.contacts.map((item, i) =>
                    i === index ? { ...item, emergency: e.target.checked } : item,
                  ),
                })
              }
            />
            {c('emergency')}
          </label>
          <button
            type="button"
            className="text-button"
            onClick={() =>
              change({ ...value, contacts: value.contacts.filter((_, i) => i !== index) })
            }
          >
            {c('remove')}
          </button>
        </div>
      ))}
      <button
        className="button secondary"
        type="button"
        disabled={value.contacts.length >= 12}
        onClick={() =>
          change({
            ...value,
            contacts: [
              ...value.contacts,
              { name: '', relationship: '', phone: '', emergency: false },
            ],
          })
        }
      >
        <Plus size={16} />
        {c('addContact')}
      </button>
    </div>
  );
}
function DetailsView({ value }: { value: PatientDetails }) {
  const c = useCareCopy();
  return (
    <>
      <dl className="record-fields">
        <SummaryField label={c('name')} value={value.name} />
        <SummaryField label={c('dob')} value={value.date_of_birth} />
        <SummaryField label={c('phone')} value={value.phone} />
      </dl>
      <h3>{c('contacts')}</h3>
      {!value.contacts.length && <p className="muted">—</p>}
      {value.contacts.map((contact, index) => (
        <article className="care-row" key={index}>
          <strong>{contact.name}</strong>
          <p>
            {contact.relationship} ·{' '}
            <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>{contact.phone}</a>
          </p>
          {contact.emergency && <span className="source-pill fixture">{c('emergency')}</span>}
        </article>
      ))}
    </>
  );
}
function TreatmentFields({
  value,
  change,
}: {
  value: TreatmentData;
  change: (value: TreatmentData) => void;
}) {
  const c = useCareCopy();
  return (
    <div className="editor-stack">
      <Field label={c('plan')}>
        <textarea
          rows={5}
          maxLength={6000}
          value={value.plan}
          onChange={(e) => change({ ...value, plan: e.target.value })}
        />
      </Field>
      <h3>{c('medications')}</h3>
      {value.medications.map((med, index) => (
        <div className="care-row" key={index}>
          <div className="editor-grid">
            {(['name', 'dose', 'instructions'] as const).map((key) => (
              <Field key={key} label={c(key === 'name' ? 'medicine' : key)}>
                <input
                  required={key === 'name'}
                  maxLength={key === 'instructions' ? 1000 : 160}
                  value={med[key]}
                  onChange={(e) =>
                    change({
                      ...value,
                      medications: value.medications.map((item, i) =>
                        i === index ? { ...item, [key]: e.target.value } : item,
                      ),
                    })
                  }
                />
              </Field>
            ))}
            <Field label={c('status')}>
              <select
                value={med.status}
                onChange={(e) =>
                  change({
                    ...value,
                    medications: value.medications.map((item, i) =>
                      i === index
                        ? { ...item, status: e.target.value as 'active' | 'stopped' }
                        : item,
                    ),
                  })
                }
              >
                <option value="active">{c('active')}</option>
                <option value="stopped">{c('stopped')}</option>
              </select>
            </Field>
            {(['start_date', 'end_date'] as const).map((key) => (
              <Field key={key} label={c(key === 'start_date' ? 'start' : 'end')}>
                <input
                  type="date"
                  value={med[key] ?? ''}
                  onChange={(e) =>
                    change({
                      ...value,
                      medications: value.medications.map((item, i) =>
                        i === index ? { ...item, [key]: e.target.value || null } : item,
                      ),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() =>
              change({ ...value, medications: value.medications.filter((_, i) => i !== index) })
            }
          >
            {c('remove')}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={value.medications.length >= 30}
        onClick={() =>
          change({
            ...value,
            medications: [
              ...value.medications,
              {
                name: '',
                dose: '',
                instructions: '',
                status: 'active',
                start_date: null,
                end_date: null,
              },
            ],
          })
        }
      >
        <Plus size={16} />
        {c('addMedication')}
      </button>
    </div>
  );
}
function TreatmentView({ value }: { value: TreatmentData }) {
  const c = useCareCopy();
  return (
    <>
      <h3>{c('plan')}</h3>
      <p className="record-text">{value.plan || '—'}</p>
      <h3>{c('medications')}</h3>
      {!value.medications.length && <p className="muted">—</p>}
      {value.medications.map((med, index) => (
        <article key={index} className="care-row">
          <strong>{med.name}</strong>
          <span className="source-pill hardware">{c(med.status)}</span>
          <dl className="record-fields">
            <SummaryField label={c('dose')} value={med.dose} />
            <SummaryField label={c('instructions')} value={med.instructions} />
            <SummaryField label={c('start')} value={med.start_date} />
            <SummaryField label={c('end')} value={med.end_date} />
          </dl>
        </article>
      ))}
    </>
  );
}
function localDate(value: string) {
  const parsed = new Date(value);
  return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function ClinicalFields({
  value,
  change,
}: {
  value: ClinicalData;
  change: (value: ClinicalData) => void;
}) {
  const c = useCareCopy();
  return (
    <div className="editor-stack">
      <Field label={c('observedAt')}>
        <input
          required
          type="datetime-local"
          value={localDate(value.observed_at)}
          onChange={(e) => {
            if (e.target.value)
              change({ ...value, observed_at: new Date(e.target.value).toISOString() });
          }}
        />
      </Field>
      <p className="muted">
        {c('localTime')} {Intl.DateTimeFormat().resolvedOptions().timeZone}
      </p>
      <Field label={c('observation')}>
        <textarea
          required
          rows={6}
          maxLength={6000}
          value={value.text}
          onChange={(e) => change({ ...value, text: e.target.value })}
        />
      </Field>
    </div>
  );
}
function ClinicalView({ value }: { value: ClinicalData }) {
  const c = useCareCopy();
  const { language } = useSession();
  return (
    <>
      <span className="source-pill hardware">{c('clinicianSource')}</span>
      <p className="record-text">{value.text}</p>
      <p className="muted">
        {c('observedAt')}: {formatTime(value.observed_at, language)}
      </p>
    </>
  );
}
function ProfileFields({
  value,
  change,
}: {
  value: ProfileData;
  change: (value: ProfileData) => void;
}) {
  const c = useCareCopy();
  return (
    <div className="editor-grid">
      <Field label={c('name')}>
        <input
          required
          maxLength={160}
          value={value.name}
          onChange={(e) => change({ ...value, name: e.target.value })}
        />
      </Field>
      <Field label={c('phone')}>
        <input
          type="tel"
          maxLength={80}
          value={value.phone}
          onChange={(e) => change({ ...value, phone: e.target.value })}
        />
      </Field>
      <Field label={c('language')}>
        <select
          value={value.language}
          onChange={(e) => change({ ...value, language: e.target.value as 'en' | 'ta' })}
        >
          <option value="en">English</option>
          <option value="ta">தமிழ்</option>
        </select>
      </Field>
      <Field label={c('timezone')}>
        <input
          required
          maxLength={80}
          value={value.timezone}
          placeholder="Asia/Kolkata"
          onChange={(e) => change({ ...value, timezone: e.target.value })}
        />
      </Field>
    </div>
  );
}
function ProfileView({ value }: { value: ProfileData }) {
  const c = useCareCopy();
  return (
    <dl className="record-fields">
      <SummaryField label={c('name')} value={value.name} />
      <SummaryField label={c('phone')} value={value.phone} />
      <SummaryField label={c('language')} value={value.language === 'ta' ? 'தமிழ்' : 'English'} />
      <SummaryField label={c('timezone')} value={value.timezone} />
    </dl>
  );
}
function Metadata({ record }: { record: Versioned<unknown> }) {
  const { language } = useSession();
  const c = useCareCopy();
  return record.created_at ? (
    <p className="record-metadata">
      {c('version')} {record.version} · {record.author_name} ·{' '}
      {formatTime(record.created_at, language)}
      <span>{record.change_reason}</span>
    </p>
  ) : null;
}

export function RecordEditor<T>({
  scope,
  title,
  load,
  save,
  fields,
  view,
  canEdit,
  onSaved,
  startEditing = false,
  onDiscard,
}: {
  scope: string;
  title: string;
  load: () => Promise<Versioned<T>>;
  save: (body: CareChange<T>) => Promise<Versioned<T>>;
  fields: (value: T, change: (data: T) => void) => ReactNode;
  view: (value: T) => ReactNode;
  canEdit: boolean;
  onSaved?: () => void | Promise<void>;
  startEditing?: boolean;
  onDiscard?: () => void;
}) {
  const { t, expire } = useSession();
  const c = useCareCopy();
  const resource = useCareResource(load, scope);
  const [draft, put] = useDraft<T>(scope);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reviewedLatest, setReviewedLatest] = useState(false);
  const saving = useRef(false);
  const active = useRef(true);
  const started = useRef(false);
  useEffect(() => {
    if (startEditing && canEdit && !started.current && resource.value && !draft) {
      started.current = true;
      put({
        data: structuredClone(resource.value.data),
        version: resource.value.version,
        reason: '',
        requestId: newRequestId(),
        locked: false,
        conflict: false,
        review: false,
      });
    }
  }, [startEditing, canEdit, resource.value, draft, put]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function submit() {
    if (!draft || saving.current || draft.conflict) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    put({ ...draft, locked: true });
    try {
      const result = await save({
        data: draft.data,
        request_id: draft.requestId,
        expected_version: draft.version,
        change_reason: draft.reason,
      });
      put(null);
      if (active.current) {
        resource.setValue(result);
        setSaved(true);
      }
      if (onSaved)
        void Promise.resolve()
          .then(onSaved)
          .catch((failure) => {
            if (active.current) setError(errorKey(failure));
          });
    } catch (failure) {
      const confirmed =
        failure instanceof ApiError && failure.kind === 'http' && failure.status < 500;
      put({
        ...draft,
        locked: !confirmed,
        conflict: failure instanceof ApiError && failure.status === 409,
      });
      if (errorKey(failure) === 'expired') expire();
      else if (active.current) setError(errorKey(failure));
    } finally {
      saving.current = false;
      if (active.current) setBusy(false);
    }
  }
  return (
    <section className="quiet-panel record-editor" aria-busy={busy || resource.busy}>
      <div className="panel-heading">
        <h2>{title}</h2>
        {canEdit && !draft && resource.value && (
          <button
            className="button secondary"
            onClick={() => {
              put({
                data: structuredClone(resource.value!.data),
                version: resource.value!.version,
                reason: '',
                requestId: newRequestId(),
                locked: false,
                conflict: false,
                review: false,
              });
              setSaved(false);
            }}
          >
            <Plus size={16} />
            {c('edit')}
          </button>
        )}
      </div>
      {resource.error && (
        <div className="notice" role="alert">
          {t(resource.error)}
          <button className="text-button" onClick={() => void resource.refresh()}>
            {t('retry')}
          </button>
        </div>
      )}
      {!resource.value && resource.busy && <p role="status">{t('loading')}</p>}
      {saved && (
        <p className="success-message" role="status">
          {c('saved')}
        </p>
      )}
      {!draft && resource.value && (
        <>
          {view(resource.value.data)}
          <Metadata record={resource.value} />
        </>
      )}
      {draft && resource.error !== 'accessError' && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.locked) void submit();
            else put({ ...draft, review: true });
          }}
        >
          {draft.conflict && (
            <div className="conflict-review">
              <p role="alert">{c('conflict')}</p>
              <button
                type="button"
                className="button secondary"
                disabled={resource.busy}
                onClick={async () => {
                  setReviewedLatest(Boolean(await resource.refresh()));
                }}
              >
                {c('latest')}
              </button>
              {reviewedLatest && resource.value && (
                <>
                  <Metadata record={resource.value} />
                  {view(resource.value.data)}
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      put({
                        ...draft,
                        version: resource.value!.version,
                        requestId: newRequestId(),
                        conflict: false,
                        review: false,
                      });
                      setError(null);
                      setReviewedLatest(false);
                    }}
                  >
                    {c('useDraft')}
                  </button>
                </>
              )}
            </div>
          )}
          <fieldset disabled={busy || draft.locked || draft.review || draft.conflict}>
            {fields(draft.data, (data) => put({ ...draft, data }))}
            <Field label={c('reason')}>
              <input
                required
                maxLength={300}
                value={draft.reason}
                onChange={(e) => put({ ...draft, reason: e.target.value })}
              />
            </Field>
          </fieldset>
          {draft.review && !draft.locked && !draft.conflict && (
            <div className="review-changes">
              <p>{c('reviewHelp')}</p>
              {view(draft.data)}
              <p className="record-text">
                {c('reason')}: {draft.reason}
              </p>
            </div>
          )}
          {draft.locked && !busy && (
            <p className="notice" role="status">
              {c('pending')}
            </p>
          )}
          {error && (
            <p className="notice" role="alert">
              {t(error)}
            </p>
          )}
          <div className="editor-actions">
            {draft.review && !draft.locked ? (
              <>
                <button
                  type="button"
                  className="button primary"
                  disabled={busy || draft.conflict || !draft.reason.trim()}
                  onClick={() => void submit()}
                >
                  <Save size={16} />
                  {c('confirm')}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => put({ ...draft, review: false })}
                >
                  {c('back')}
                </button>
              </>
            ) : (
              <button className="button primary" disabled={busy || draft.conflict}>
                {busy ? t('loading') : c(draft.locked ? 'retrySave' : 'review')}
              </button>
            )}
            {!draft.locked && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => {
                  put(null);
                  setError(null);
                  onDiscard?.();
                }}
              >
                {c('discard')}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
export function VersionHistory({
  patientId,
  kind,
  recordId = 'current',
  renderRecord,
}: {
  patientId: string;
  kind: 'details' | 'treatment' | 'observation' | 'appointment' | 'caregiver';
  recordId?: string;
  renderRecord?: (data: unknown) => ReactNode;
}) {
  const { api, t, expire } = useSession();
  const c = useCareCopy();
  const [open, setOpen] = useState(false);
  const resource = useCareResource(
    () => api.careVersions(patientId, kind, recordId),
    `${patientId}:${kind}:${recordId}`,
    open,
  );
  const [moreBusy, setMoreBusy] = useState(false);
  const [pageError, setPageError] = useState<ReturnType<typeof errorKey> | null>(null);
  async function more() {
    if (!resource.value?.next_before_version || moreBusy) return;
    setMoreBusy(true);
    setPageError(null);
    try {
      const next = await api.careVersions(
        patientId,
        kind,
        recordId,
        resource.value.next_before_version,
      );
      resource.setValue({
        items: [...resource.value.items, ...next.items],
        next_before_version: next.next_before_version,
      });
    } catch (failure) {
      if (errorKey(failure) === 'expired') expire();
      else setPageError(errorKey(failure));
    } finally {
      setMoreBusy(false);
    }
  }
  return (
    <section className="quiet-panel version-history">
      <button
        type="button"
        className="text-button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {c('history')}
      </button>
      {open && (
        <>
          {resource.busy && <p role="status">{t('loading')}</p>}
          {(resource.error || pageError) && (
            <p className="notice" role="alert">
              {t(resource.error ?? pageError!)}
            </p>
          )}
          {!resource.busy && !resource.error && !resource.value?.items.length && (
            <p>{c('noHistory')}</p>
          )}
          {resource.value?.items.map((record) => (
            <article className="care-row" key={record.version}>
              <Metadata record={record} />
              {renderRecord ? (
                renderRecord(record.data)
              ) : kind === 'details' ? (
                <DetailsView value={record.data as PatientDetails} />
              ) : kind === 'treatment' ? (
                <TreatmentView value={record.data as TreatmentData} />
              ) : (
                <ClinicalView value={record.data as ClinicalData} />
              )}
            </article>
          ))}
          {resource.value?.next_before_version && (
            <button className="button secondary" disabled={moreBusy} onClick={() => void more()}>
              {c('more')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
export function PatientDetailsPage({
  patientId,
  onSaved,
}: {
  patientId: string;
  onSaved: () => void;
}) {
  const { api, user } = useSession();
  const c = useCareCopy();
  return (
    <div className="care-page">
      <RecordEditor
        scope={`${patientId}:details`}
        title={c('contacts')}
        load={() => api.details(patientId)}
        save={(body) => api.saveDetails(patientId, body)}
        canEdit={user?.role !== 'patient'}
        fields={(value, change) => (
          <DetailsFields value={value} change={change} caregiver={user?.role === 'caregiver'} />
        )}
        view={(value) => <DetailsView value={value} />}
        onSaved={onSaved}
      />
      <VersionHistory patientId={patientId} kind="details" />
      <RecordEditor
        scope={`${patientId}:caregiver`}
        title={c('assignedCaregiver')}
        load={() => api.caregiverAssignment(patientId)}
        save={(body) => api.saveCaregiverAssignment(patientId, body)}
        canEdit={user?.role === 'clinician'}
        fields={(value, change) => (
          <>
            <p className="muted">{c('caregiverGrant')}</p>
            <Field label={c('caregiverEmail')}>
              <input
                type="email"
                maxLength={128}
                value={value.username ?? ''}
                onChange={(event) => change({ username: event.target.value || null })}
              />
            </Field>
          </>
        )}
        view={(value) => (
          <>
            <p className="record-text">{value.username || '—'}</p>
            <p className="muted">{c('caregiverGrant')}</p>
          </>
        )}
      />
      <VersionHistory
        patientId={patientId}
        kind="caregiver"
        renderRecord={(data) => <p>{(data as CaregiverData).username || '—'}</p>}
      />
    </div>
  );
}
export function TreatmentPage({ patientId }: { patientId: string }) {
  const { api, user } = useSession();
  const c = useCareCopy();
  return (
    <div className="care-page">
      <RecordEditor
        scope={`${patientId}:treatment`}
        title={c('plan')}
        load={() => api.treatment(patientId)}
        save={(body) => api.saveTreatment(patientId, body)}
        canEdit={user?.role === 'clinician'}
        fields={(value, change) => <TreatmentFields value={value} change={change} />}
        view={(value) => <TreatmentView value={value} />}
      />
      <VersionHistory patientId={patientId} kind="treatment" />
    </div>
  );
}
export function ProfileEditor() {
  const { api, refreshIdentity, setLanguage } = useSession();
  const c = useCareCopy();
  return (
    <RecordEditor
      scope="profile"
      title={c('profile')}
      load={() => api.profile()}
      save={async (body) => {
        const result = await api.saveProfile(body);
        setLanguage(result.data.language);
        return result;
      }}
      canEdit
      fields={(value, change) => <ProfileFields value={value} change={change} />}
      view={(value) => <ProfileView value={value} />}
      onSaved={refreshIdentity}
    />
  );
}
export function ClinicalObservations({ patientId }: { patientId: string }) {
  const { api, t, user, expire } = useSession();
  const c = useCareCopy();
  const resource = useCareResource(() => api.clinicalObservations(patientId), patientId);
  const drafts = useContext(Drafts)!;
  const creating = drafts.values[`${patientId}:new-observation`] as string | undefined;
  const setCreating = (value: string | null) => drafts.put(`${patientId}:new-observation`, value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  async function older() {
    if (!resource.value?.next_before_id || busy) return;
    setBusy(true);
    try {
      const next = await api.clinicalObservations(patientId, resource.value.next_before_id);
      resource.setValue({
        items: [
          ...new Map(
            [...resource.value.items, ...next.items].map((item) => [item.record_id, item]),
          ).values(),
        ],
        next_before_id: next.next_before_id,
      });
    } catch (failure) {
      if (errorKey(failure) === 'expired') expire();
      else setError(errorKey(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="care-page">
      <div className="panel-heading">
        <h1>{c('observations')}</h1>
        {user?.role === 'clinician' && !creating && (
          <button className="button primary" onClick={() => setCreating(newRequestId())}>
            <Plus size={16} />
            {c('addObservation')}
          </button>
        )}
      </div>
      {(resource.error || error) && (
        <p className="notice" role="alert">
          {t(resource.error ?? error!)}
        </p>
      )}
      {resource.busy && <p role="status">{t('loading')}</p>}
      {creating && (
        <RecordEditor
          key={creating}
          scope={`${patientId}:observation:${creating}`}
          title={c('addObservation')}
          startEditing
          onDiscard={() => setCreating(null)}
          load={async () => ({
            record_id: creating,
            version: 0,
            data: { text: '', observed_at: new Date().toISOString() },
            author_id: null,
            author_name: null,
            created_at: null,
            change_reason: null,
          })}
          save={(body) => api.saveClinicalObservation(patientId, creating, body)}
          fields={(value, change) => <ClinicalFields value={value} change={change} />}
          view={(value) => <ClinicalView value={value} />}
          canEdit
          onSaved={async () => {
            setCreating(null);
            await resource.refresh();
          }}
        />
      )}
      {!resource.busy && !resource.error && !resource.value?.items.length && !creating && (
        <p className="quiet-panel">{c('empty')}</p>
      )}
      {resource.value?.items.map((record) => (
        <div key={record.record_id} className="care-page">
          <RecordEditor
            scope={`${patientId}:observation:${record.record_id}`}
            title={c('observation')}
            load={() => api.clinicalObservation(patientId, record.record_id)}
            save={(body) => api.saveClinicalObservation(patientId, record.record_id, body)}
            canEdit={user?.role === 'clinician'}
            fields={(value, change) => <ClinicalFields value={value} change={change} />}
            view={(value) => <ClinicalView value={value} />}
          />
          <VersionHistory patientId={patientId} kind="observation" recordId={record.record_id} />
        </div>
      ))}
      {resource.value?.next_before_id && (
        <button className="button secondary" disabled={busy} onClick={() => void older()}>
          {c('olderObservations')}
        </button>
      )}
    </div>
  );
}
export function PatientRegistrationForm({
  onRegistered,
}: {
  onRegistered: (patientId: string) => void;
}) {
  const { api, t, expire } = useSession();
  const c = useCareCopy();
  const [draft, put] = useDraft<Omit<PatientRegistration, 'request_id'>>('registration');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  const lock = useRef(false);
  async function save() {
    if (!draft || lock.current) return;
    lock.current = true;
    setBusy(true);
    put({ ...draft, locked: true });
    try {
      const patient = await api.registerPatient({ ...draft.data, request_id: draft.requestId });
      put(null);
      onRegistered(patient.id);
    } catch (failure) {
      put({
        ...draft,
        locked: !(failure instanceof ApiError && failure.kind === 'http' && failure.status < 500),
      });
      if (errorKey(failure) === 'expired') expire();
      else setError(errorKey(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="quiet-panel registration-form">
      <div className="panel-heading">
        <h2>{c('register')}</h2>
        {!draft && (
          <button
            className="button primary"
            onClick={() =>
              put({
                data: {
                  username: '',
                  password: '',
                  details: { name: '', date_of_birth: null, phone: '', contacts: [] },
                },
                version: 0,
                reason: '',
                requestId: newRequestId(),
                locked: false,
                conflict: false,
                review: false,
              })
            }
          >
            <Plus size={16} />
            {c('register')}
          </button>
        )}
      </div>
      <p className="muted">{c('registrationHelp')}</p>
      {draft && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.locked) void save();
            else put({ ...draft, review: true });
          }}
        >
          <fieldset disabled={busy || draft.locked || draft.review}>
            <div className="editor-grid">
              <Field label={c('accountEmail')}>
                <input
                  type="email"
                  autoComplete="off"
                  required
                  maxLength={128}
                  value={draft.data.username}
                  onChange={(e) =>
                    put({ ...draft, data: { ...draft.data, username: e.target.value } })
                  }
                />
              </Field>
              <Field label={c('password')}>
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  maxLength={256}
                  value={draft.data.password}
                  onChange={(e) =>
                    put({ ...draft, data: { ...draft.data, password: e.target.value } })
                  }
                />
              </Field>
            </div>
            <DetailsFields
              value={draft.data.details}
              change={(details) => put({ ...draft, data: { ...draft.data, details } })}
            />
          </fieldset>
          {draft.review && (
            <div className="review-changes">
              <DetailsView value={draft.data.details} />
              <p>
                {c('accountEmail')}: {draft.data.username}
              </p>
            </div>
          )}
          {draft.locked && !busy && <p className="notice">{c('pending')}</p>}
          {error && (
            <p className="notice" role="alert">
              {t(error)}
            </p>
          )}
          <div className="editor-actions">
            {draft.review && !draft.locked ? (
              <>
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {c('confirm')}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => put({ ...draft, review: false })}
                >
                  {c('back')}
                </button>
              </>
            ) : (
              <button className="button primary" disabled={busy}>
                {busy ? t('loading') : c(draft.locked ? 'retrySave' : 'review')}
              </button>
            )}
            {!draft.locked && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => put(null)}
              >
                {c('discard')}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
