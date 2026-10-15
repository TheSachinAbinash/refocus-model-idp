import { useCallback, useEffect, useRef, useState } from 'react';
import { errorKey, useSession } from '@refocus/shared/react';
export function useNativeResource<T>(loader: () => Promise<T>, scope: string) {
  const { expire } = useSession();
  const [value, setValue] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  const generation = useRef(0);
  const loadRef = useRef(loader);
  loadRef.current = loader;
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    setLoading(true);
    try {
      const result = await loadRef.current();
      if (id === generation.current) {
        setValue(result);
        setError(null);
        return result;
      }
    } catch (failure) {
      if (id === generation.current) {
        const key = errorKey(failure);
        if (key === 'expired') expire();
        else {
          if (key === 'accessError') setValue(null);
          setError(key);
        }
      }
    } finally {
      if (id === generation.current) setLoading(false);
    }
    return null;
  }, [expire]);
  useEffect(() => {
    setValue(null);
    void refresh();
    return () => {
      generation.current++;
    };
  }, [scope, refresh]);
  return { value, setValue, loading, error, refresh };
}
