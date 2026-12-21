import { useCallback, useEffect, useRef, useState } from 'react';

/* Loads data and exposes the four states every region needs: loading, error (with reload), empty (caller decides)
   and success. A counter drops answers that arrive out of order. */
export function useResource(fetcher, deps, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, loading: enabled, error: null });
  const seq = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(async () => {
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fetcher();
      if (id === seq.current) setState({ data, loading: false, error: null });
    } catch (error) {
      if (id === seq.current) setState({ data: null, loading: false, error });
    }
  }, deps);

  useEffect(() => {
    if (enabled) run();
    else setState({ data: null, loading: false, error: null });
  }, [run, enabled]);

  return { ...state, reload: run };
}

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
