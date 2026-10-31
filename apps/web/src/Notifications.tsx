import { useEffect, useState } from 'react';
import { Mail, RefreshCw, Star } from 'lucide-react';
import { formatTime, type InboxFilters, type InboxItem } from '@refocus/shared';
import { errorKey, useSession } from '@refocus/shared/react';
import { useCareResource } from './CareRecords';
import { useScheduleCopy } from './schedule-copy';
import { patientPath } from './navigation';
export function Notifications({ navigate }: { navigate: (path: string) => void }) {
  const { api, t, language, expire } = useSession();
  const c = useScheduleCopy();
  const [filters, setFilters] = useState<InboxFilters>({ state: 'all', source: 'all', query: '' });
  const [query, setQuery] = useState('');
  const resource = useCareResource(() => api.notifications(filters), JSON.stringify(filters));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  useEffect(() => {
    setSelected(new Set());
  }, [filters]);
  const items = resource.value?.items ?? [];
  const selectable = items.slice(0, 100);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!busy && !selected.size && items.length <= 40 && document.visibilityState === 'visible')
        void resource.refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [busy, selected.size, items.length, resource.refresh]);
  async function update(
    ids: string[],
    action: { read?: boolean; important?: boolean },
    open?: InboxItem,
  ) {
    if (!ids.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateNotifications(ids, action);
      window.dispatchEvent(new Event('refocus:inbox-changed'));
      if (open) navigate(patientPath(open.patient_id, open.target));
      else {
        setSelected(new Set());
        await resource.refresh();
      }
    } catch (failure) {
      if (errorKey(failure) === 'expired') expire();
      else setError(errorKey(failure));
    } finally {
      setBusy(false);
    }
  }
  async function older() {
    if (!resource.value?.next_cursor || busy) return;
    setBusy(true);
    setError(null);
    try {
      const page = await api.notifications(filters, resource.value.next_cursor);
      resource.setValue({
        unread_total: page.unread_total,
        items: [
          ...new Map(
            [...resource.value.items, ...page.items].map((item) => [item.id, item]),
          ).values(),
        ],
        next_cursor: page.next_cursor,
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
      <header className="workspace-title">
        <div>
          <h1>{c('inbox')}</h1>
          <p>{c('inboxHelp')}</p>
        </div>
        <button
          className="button secondary"
          disabled={resource.busy || busy}
          onClick={() => {
            setSelected(new Set());
            void resource.refresh();
          }}
        >
          <RefreshCw size={17} />
          {c('refresh')}
        </button>
      </header>
      <section className="quiet-panel inbox-panel">
        <form
          className="inbox-filters"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({ ...filters, query });
          }}
        >
          <label className="care-field">
            <span className="sr-only">{c('all')}</span>
            <select
              aria-label={c('all')}
              value={filters.state}
              onChange={(e) =>
                setFilters({ ...filters, state: e.target.value as InboxFilters['state'] })
              }
            >
              {(['all', 'unread', 'important'] as const).map((state) => (
                <option key={state} value={state}>
                  {c(state)}
                </option>
              ))}
            </select>
          </label>
          <label className="care-field">
            <span className="sr-only">{c('allSources')}</span>
            <select
              aria-label={c('allSources')}
              value={filters.source}
              onChange={(e) =>
                setFilters({ ...filters, source: e.target.value as InboxFilters['source'] })
              }
            >
              {(['all', 'support', 'appointment', 'care_update'] as const).map((source) => (
                <option key={source} value={source}>
                  {c(source === 'all' ? 'allSources' : source)}
                </option>
              ))}
            </select>
          </label>
          <label className="care-field inbox-search">
            <span className="sr-only">{c('search')}</span>
            <input
              aria-label={c('search')}
              type="search"
              value={query}
              maxLength={160}
              placeholder={c('search')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button className="button secondary">{c('apply')}</button>
        </form>
        <div className="inbox-bulk">
          <label className="check-field">
            <input
              type="checkbox"
              aria-label={c('selectAll')}
              disabled={!items.length || busy}
              checked={selectable.length > 0 && selectable.every((item) => selected.has(item.id))}
              onChange={(e) =>
                setSelected(
                  e.target.checked ? new Set(selectable.map((item) => item.id)) : new Set(),
                )
              }
            />
            {selected.size} {c('selected')}
          </label>
          {(['markRead', 'markUnread', 'markImportant', 'clearImportant'] as const).map(
            (action) => (
              <button
                className="button secondary"
                key={action}
                disabled={!selected.size || busy}
                onClick={() =>
                  void update(
                    [...selected],
                    action === 'markRead'
                      ? { read: true }
                      : action === 'markUnread'
                        ? { read: false }
                        : { important: action === 'markImportant' },
                  )
                }
              >
                {c(action)}
              </button>
            ),
          )}
        </div>
        {items.length > 100 && <p className="muted">{c('selectionLimit')}</p>}
        {(resource.error || error) && (
          <p className="notice" role="alert">
            {t(resource.error ?? error!)}
          </p>
        )}
        {resource.busy && (
          <p role="status" className="calendar-loading">
            {t('loading')}
          </p>
        )}
        {!resource.busy && !resource.error && !items.length && (
          <div className="empty-state">
            <Mail size={28} />
            <p>{c('noMessages')}</p>
          </div>
        )}
        <div className="inbox-list">
          {items.map((item) => (
            <article className={`inbox-message ${item.read ? 'read' : 'unread'}`} key={item.id}>
              <input
                type="checkbox"
                aria-label={`${c('select')} · ${item.patient_name} · ${item.text}`}
                checked={selected.has(item.id)}
                disabled={busy || (!selected.has(item.id) && selected.size >= 100)}
                onChange={(e) =>
                  setSelected((old) => {
                    const next = new Set(old);
                    if (e.target.checked) next.add(item.id);
                    else next.delete(item.id);
                    return next;
                  })
                }
              />
              <button
                className="icon-button importance-button"
                aria-label={`${c(item.important ? 'clearImportant' : 'markImportant')} · ${item.patient_name}`}
                aria-pressed={item.important}
                disabled={busy}
                onClick={() => void update([item.id], { important: !item.important })}
              >
                <Star size={18} fill={item.important ? 'currentColor' : 'none'} />
              </button>
              <button
                className="inbox-open"
                disabled={busy}
                onClick={() => void update([item.id], { read: true }, item)}
              >
                <span className="inbox-identity">
                  <strong>{item.patient_name}</strong>
                  <span className="source-pill hardware">
                    {item.id.startsWith('reminder:') ? c('upcoming') : c(item.source)}
                  </span>
                  {!item.read && <span className="unread-label">{c('unread')}</span>}
                </span>
                <span className="inbox-text">{item.text}</span>
                {item.appointment_status && (
                  <span className={`appointment-status ${item.appointment_status}`}>
                    {c(item.appointment_status)}
                  </span>
                )}
                {item.appointment_at && (
                  <span>
                    {c('start')}: {formatTime(item.appointment_at, language)}
                  </span>
                )}
                {item.urgent && <span className="urgent-label">{c('urgent')}</span>}
                <time dateTime={item.created_at}>{formatTime(item.created_at, language)}</time>
              </button>
            </article>
          ))}
        </div>
        {resource.value?.next_cursor && (
          <button className="button secondary" disabled={busy} onClick={() => void older()}>
            {c('more')}
          </button>
        )}
      </section>
    </div>
  );
}
