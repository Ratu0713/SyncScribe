// frontend/src/hooks/usePermissions.js
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchAccess, getCachedAccess } from '../services/accessService';
import { subscribeProjectEvents } from '../services/projectEvents';

const EMPTY = { items: {}, skew: 0, loaded: false, offline: false, cached: false };

// Knows what you may do with every file in the project, and keeps it up to date:
// live from the server, from a saved copy when offline, and by the clock when access ends.
export function usePermissions(projectId) {
  const [state, setState] = useState(EMPTY);
  const [tick, setTick] = useState(0);
  const loadRef = useRef(null);

  useEffect(() => {
    if (!projectId) {
      setState(EMPTY);
      loadRef.current = null;
      return undefined;
    }

    const cached = getCachedAccess(projectId);
    setState({ ...EMPTY, items: cached?.items ?? {}, cached: Boolean(cached) });

    let cancelled = false;
    let timer = null;

    const load = async () => {
      try {
        const data = await fetchAccess(projectId);
        if (cancelled) return;
        setState({
          items: data.items,
          skew: data.serverTime - Date.now(), // server clock minus this browser's clock
          loaded: true,
          offline: false,
          cached: true,
        });
      } catch (err) {
        if (cancelled || err.response) return; // a server error: keep what we have
        setState((s) => ({ ...s, loaded: true, offline: true })); // no connection
      }
    };
    loadRef.current = load;

    const refreshSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 200);
    };

    load();
    const unsubscribe = subscribeProjectEvents(projectId, {
      access: refreshSoon,
      tree: refreshSoon, // new files need an entry too
      reconnected: refreshSoon,
    });
    const poll = setInterval(load, 60000);
    window.addEventListener('online', refreshSoon);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener('online', refreshSoon);
      unsubscribe();
    };
  }, [projectId]);

  const refresh = useCallback(() => loadRef.current?.(), []);
  const now = () => Date.now() + state.skew;

  // The next moment some temporary access ends, so we can switch to read-only exactly then
  const nextExpiry = useMemo(() => {
    const current = Date.now() + state.skew;
    let next = null;
    for (const e of Object.values(state.items)) {
      if (e.via === 'grant' && e.expiresAt) {
        const t = new Date(e.expiresAt).getTime();
        if (t > current && (next === null || t < next)) next = t;
      }
    }
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, tick]);

  useEffect(() => {
    if (nextExpiry === null) return undefined;
    const delay = Math.min(Math.max(nextExpiry - (Date.now() + state.skew), 0) + 300, 2 ** 31 - 1);
    const timer = setTimeout(() => {
      setTick((n) => n + 1);
      loadRef.current?.();
    }, delay);
    return () => clearTimeout(timer);
  }, [nextExpiry, state.skew]);

  const entry = (id) => state.items[id] ?? null;

  const canEdit = (id) => {
    const e = entry(id);
    if (!e) return state.loaded && state.offline; // unknown while offline: allow, the server decides later
    if (e.via === 'host') return true;
    return e.via === 'grant' && e.expiresAt != null && new Date(e.expiresAt).getTime() > now();
  };

  return {
    known: state.loaded || state.cached, // do we know anything yet?
    loaded: state.loaded,
    offline: state.offline,
    now,
    refresh,
    entry,
    hasEntry: (id) => Boolean(state.items[id]),
    canEdit,
    isHost: (id) => Boolean(entry(id)?.isHost),
    viaGrant: (id) => entry(id)?.via === 'grant' && canEdit(id),
    hostName: (id) => entry(id)?.hostName ?? 'its host',
    requestPending: (id) => Boolean(entry(id)?.requestPending),
  };
}