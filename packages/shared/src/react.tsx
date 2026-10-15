import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiClient, ApiError } from './api';
import type { CheckRecord, DeviceStatus, Patient, User } from './contracts';
import { mergeRecords, reconcileHistory } from './format';
import { translate, type Language, type TranslationKey } from './i18n';

export function errorKey(error: unknown, login = false): TranslationKey {
  if (!(error instanceof ApiError)) return 'requestError';
  if (error.kind === 'network') return 'networkError';
  if (error.kind === 'contract') return 'contractError';
  if (error.status === 401) return login ? 'loginError' : 'expired';
  if (error.status === 429) return 'rateError';
  if (error.status === 409) return 'conflictError';
  if (error.status === 413) return 'exportLimit';
  if (error.status === 403 || error.status === 404) return 'accessError';
  if (error.status === 422) return 'validationError';
  return 'requestError';
}
function useSessionState(baseUrl: string, patientOnly: boolean, staffOnly: boolean) {
  const api = useMemo(() => new ApiClient(baseUrl), [baseUrl]);
  const [user, setUser] = useState<User | null>(null);
  const [language, setLanguageState] = useState<Language>('en');
  const languageEpoch = useRef(0);
  const setLanguage = useCallback((value: Language) => {
    languageEpoch.current++;
    setLanguageState(value);
  }, []);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<TranslationKey | null>(null);
  const epoch = useRef(0);
  const expire = useCallback(() => {
    epoch.current++;
    api.clearSession();
    setUser(null);
    setAuthError('expired');
    setBusy(false);
  }, [api]);
  const login = async (username: string, password: string) => {
    const attempt = ++epoch.current;
    setBusy(true);
    setAuthError(null);
    try {
      const result = await api.login(username, password);
      if (attempt !== epoch.current) {
        api.clearSession();
        return;
      }
      if (patientOnly && result.role !== 'patient') {
        await api.logout();
        setAuthError('patientOnly');
        return;
      }
      if (staffOnly && result.role === 'patient') {
        await api.logout();
        setAuthError('staffOnly');
        return;
      }
      setUser(result);
      const languageAttempt = languageEpoch.current;
      void api
        .profile()
        .then((profile) => {
          if (
            attempt === epoch.current &&
            languageAttempt === languageEpoch.current &&
            profile.version > 0
          )
            setLanguageState(profile.data.language);
        })
        .catch(() => {
          /* Preference loading must not turn a successful sign-in into a failure. */
        });
    } catch (error) {
      if (attempt === epoch.current) setAuthError(errorKey(error, true));
    } finally {
      if (attempt === epoch.current) setBusy(false);
    }
  };
  const logout = async () => {
    const attempt = ++epoch.current;
    setUser(null);
    setAuthError(null);
    try {
      await api.logout();
    } catch (error) {
      if (attempt === epoch.current) setAuthError(errorKey(error));
    }
  };
  const refreshIdentity = async () => {
    const attempt = epoch.current;
    const identity = await api.me();
    if (attempt === epoch.current)
      setUser((current) => (current?.id === identity.id ? identity : current));
  };
  return {
    api,
    user,
    language,
    setLanguage,
    busy,
    authError,
    login,
    logout,
    expire,
    refreshIdentity,
    t: (key: TranslationKey) => translate(language, key),
  };
}
type Session = ReturnType<typeof useSessionState>;
const SessionContext = createContext<Session | null>(null);
export function SessionProvider({
  baseUrl,
  patientOnly = false,
  staffOnly = false,
  children,
}: {
  baseUrl: string;
  patientOnly?: boolean;
  staffOnly?: boolean;
  children: ReactNode;
}) {
  const session = useSessionState(baseUrl, patientOnly, staffOnly);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('SessionProvider is required');
  return session;
}
export function usePatients() {
  const { api, user, expire } = useSession();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [retry, setRetry] = useState(0);
  const userId = user?.id;
  const userRole = user?.role;
  useEffect(() => {
    let active = true;
    setPatients([]);
    setLoading(true);
    setError(null);
    if (!user) {
      setLoading(false);
      return;
    }
    api
      .patients()
      .then((items) => {
        if (active) setPatients(items);
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) expire();
        else setError(errorKey(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, userId, userRole, expire, retry]);
  return {
    patients,
    loading,
    error,
    retry: () => {
      setLoading(true);
      setRetry((value) => value + 1);
    },
  };
}
type Snapshot = {
  records: CheckRecord[];
  devices: DeviceStatus[];
  nextBeforeId: number | null;
  updatedAt: string | null;
};
const emptySnapshot: Snapshot = { records: [], devices: [], nextBeforeId: null, updatedAt: null };
export function usePatientData(
  patientId: string,
  filters: import('./contracts').CheckFilters = {},
) {
  const { api, expire } = useSession();
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [tick, setTick] = useState(0);
  const generation = useRef(0);
  const refreshAction = useRef<() => Promise<void>>(async () => {});
  const pageBusy = useRef(false);
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    const scope = ++generation.current;
    let inFlight = false;
    let initialized = false;
    setSnapshot(emptySnapshot);
    setLoading(true);
    setError(null);
    setLoadingMore(false);
    pageBusy.current = false;
    const handleError = (error: unknown) => {
      if (scope !== generation.current) return;
      if (error instanceof ApiError && error.status === 401) expire();
      else {
        if (errorKey(error) === 'accessError') setSnapshot(emptySnapshot);
        setError(errorKey(error));
      }
    };
    const refresh = async () => {
      if (inFlight || scope !== generation.current) return;
      inFlight = true;
      setRefreshing(true);
      try {
        const [page, devices] = await Promise.all([
          api.history(patientId, undefined, JSON.parse(filterKey)),
          api.devices(patientId),
        ]);
        if (scope !== generation.current) return;
        const firstPage = !initialized;
        setSnapshot((previous) => {
          const history = firstPage
            ? page
            : reconcileHistory(page, {
                items: previous.records,
                next_before_id: previous.nextBeforeId,
              });
          return {
            records: history.items,
            devices,
            nextBeforeId: history.next_before_id,
            updatedAt: new Date().toISOString(),
          };
        });
        initialized = true;
        setError(null);
      } catch (error) {
        handleError(error);
      } finally {
        inFlight = false;
        if (scope === generation.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    refreshAction.current = refresh;
    void refresh();
    const interval = setInterval(() => {
      setTick((value) => value + 1);
      void refresh();
    }, 10_000);
    return () => {
      generation.current++;
      clearInterval(interval);
    };
  }, [api, patientId, expire, filterKey]);
  const loadMore = async () => {
    if (snapshot.nextBeforeId === null || pageBusy.current) return;
    const scope = generation.current;
    pageBusy.current = true;
    setLoadingMore(true);
    try {
      const page = await api.history(patientId, snapshot.nextBeforeId, JSON.parse(filterKey));
      if (scope !== generation.current) return;
      setSnapshot((previous) => ({
        ...previous,
        records: mergeRecords(page.items, previous.records),
        nextBeforeId: page.next_before_id,
      }));
      setError(null);
    } catch (error) {
      if (scope === generation.current) {
        if (error instanceof ApiError && error.status === 401) expire();
        else {
          if (errorKey(error) === 'accessError') setSnapshot(emptySnapshot);
          setError(errorKey(error));
        }
      }
    } finally {
      if (scope === generation.current) {
        pageBusy.current = false;
        setLoadingMore(false);
      }
    }
  };
  return {
    ...snapshot,
    loading,
    refreshing,
    loadingMore,
    error,
    tick,
    loadMore,
    refresh: () => refreshAction.current(),
  };
}
