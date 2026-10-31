import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';
import type { CareSubmission, Command, Note, SupportRequest } from './contracts';
import { errorKey, useSession } from './react';
import type { TranslationKey } from './i18n';

export function newRequestId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
  );
}
function merge<T extends { id: number }>(newer: T[], older: T[]) {
  return [...new Map([...older, ...newer].map((item) => [item.id, item])).values()].sort(
    (a, b) => b.id - a.id,
  );
}
export async function loadedPages<T extends { id: number }>(
  loader: (cursor?: number) => Promise<{ items: T[]; next_before_id: number | null }>,
  oldestId?: number,
) {
  let page = await loader();
  let items = page.items;
  while (
    page.next_before_id !== null &&
    oldestId !== undefined &&
    (items.at(-1)?.id ?? Infinity) > oldestId
  ) {
    page = await loader(page.next_before_id);
    items = merge(items, page.items);
  }
  return { items, next_before_id: page.next_before_id };
}
export function useCareData(patientId: string) {
  const { api, expire } = useSession();
  const [notes, setNotes] = useState<Note[]>([]);
  const [support, setSupport] = useState<SupportRequest[]>([]);
  const [commands, setCommands] = useState<Command[]>([]);
  const [nextNote, setNextNote] = useState<number | null>(null);
  const [nextSupport, setNextSupport] = useState<number | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [loading, setLoading] = useState(true);
  const [paging, setPaging] = useState(false);
  const generation = useRef(0);
  const refreshAction = useRef<() => Promise<void>>(async () => {});
  const revision = useRef(0);
  const pagingLock = useRef(false);
  const bounds = useRef<{ notes?: number; support?: number }>({});
  bounds.current = { notes: notes.at(-1)?.id, support: support.at(-1)?.id };
  useEffect(() => {
    const scope = ++generation.current;
    let busy = false;
    setNotes([]);
    setSupport([]);
    setCommands([]);
    setError(null);
    setLoading(true);
    setNextNote(null);
    setNextSupport(null);
    setPaging(false);
    const refresh = async () => {
      if (busy || pagingLock.current || scope !== generation.current) return;
      busy = true;
      const readRevision = revision.current;
      try {
        const [notesPage, supportPage, commandItems] = await Promise.all([
          loadedPages((cursor) => api.notes(patientId, cursor), bounds.current.notes),
          loadedPages((cursor) => api.support(patientId, cursor), bounds.current.support),
          api.commands(patientId),
        ]);
        if (scope !== generation.current || readRevision !== revision.current) return;
        setNotes((previous) => merge(notesPage.items, previous));
        setSupport((previous) => merge(supportPage.items, previous));
        setCommands(commandItems);
        setNextNote(notesPage.next_before_id);
        setNextSupport(supportPage.next_before_id);
        setError(null);
      } catch (error) {
        if (scope !== generation.current) return;
        if (error instanceof ApiError && error.status === 401) expire();
        else {
          if (errorKey(error) === 'accessError') {
            setNotes([]);
            setSupport([]);
            setCommands([]);
            setNextNote(null);
            setNextSupport(null);
          }
          setError(errorKey(error));
        }
      } finally {
        busy = false;
        if (scope === generation.current) setLoading(false);
      }
    };
    refreshAction.current = refresh;
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => {
      generation.current++;
      clearInterval(timer);
    };
  }, [api, patientId, expire]);
  const older = async (kind: 'notes' | 'support') => {
    const cursor = kind === 'notes' ? nextNote : nextSupport;
    if (cursor === null || pagingLock.current) return;
    const scope = generation.current;
    revision.current++;
    pagingLock.current = true;
    setPaging(true);
    try {
      if (kind === 'notes') {
        const page = await api.notes(patientId, cursor);
        if (scope === generation.current) {
          setNotes((previous) => merge(page.items, previous));
          setNextNote(page.next_before_id);
        }
      } else {
        const page = await api.support(patientId, cursor);
        if (scope === generation.current) {
          setSupport((previous) => merge(page.items, previous));
          setNextSupport(page.next_before_id);
        }
      }
    } catch (error) {
      if (scope === generation.current) {
        if (error instanceof ApiError && error.status === 401) expire();
        else setError(errorKey(error));
      }
    } finally {
      if (scope === generation.current) {
        pagingLock.current = false;
        setPaging(false);
      }
    }
  };
  return {
    notes,
    support,
    commands,
    nextNote,
    nextSupport,
    error,
    loading,
    paging,
    older,
    refresh: () => refreshAction.current(),
  };
}

export function useCareSubmission(
  patientId: string,
  kind: 'note' | 'support',
  onSaved: () => Promise<void>,
  supportOptions?: { request_type: 'check_in' | 'special_request'; urgent: boolean },
) {
  const { api, expire } = useSession();
  const [text, setText] = useState('');
  const [checkId, setCheckId] = useState<number | null>(null);
  const [pending, setPending] = useState<CareSubmission | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const submit = async () => {
    if (busy || !text.trim()) return;
    const body = pending ?? {
      request_id: newRequestId(),
      text: text.trim(),
      check_record_id: checkId,
      ...(kind === 'support' ? supportOptions : {}),
    };
    setPending(body);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (kind === 'note') await api.createNote(patientId, body);
      else await api.createSupport(patientId, body);
      if (!mounted.current) return;
      setPending(null);
      setText('');
      setCheckId(null);
      setSaved(true);
      await onSaved();
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 401) expire();
      else {
        setError(errorKey(error));
        if (error instanceof ApiError && error.kind === 'http' && error.status < 500)
          setPending(null);
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return {
    text,
    setText: (value: string) => {
      setText(value);
      setSaved(false);
    },
    checkId,
    setCheckId,
    busy,
    locked: pending !== null,
    error,
    saved,
    submit,
  };
}

export function useWorkflowAction() {
  const { expire } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (error) {
        if (mounted.current) {
          if (error instanceof ApiError && error.status === 401) expire();
          else setError(errorKey(error));
        }
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [expire],
  );
  const clearError = useCallback(() => setError(null), []);
  return { busy, error, run, clearError };
}

export function useCommandRequest(patientId: string, refresh: () => Promise<void>, commands: Command[] = []) {
  const { api } = useSession();
  const action = useWorkflowAction();
  const pending = useRef(new Map<string, string>());
  useEffect(() => {
    for (const command of commands) {
      if (pending.current.get(command.device_id) === command.request_id) {
        pending.current.delete(command.device_id);
        action.clearError();
      }
    }
  }, [commands, action.clearError]);
  return {
    ...action,
    request: (deviceId: string) =>
      action.run(async () => {
        const requestId = pending.current.get(deviceId) ?? newRequestId();
        pending.current.set(deviceId, requestId);
        await api.createCommand(patientId, deviceId, requestId);
        pending.current.delete(deviceId);
        await refresh();
      }),
  };
}
