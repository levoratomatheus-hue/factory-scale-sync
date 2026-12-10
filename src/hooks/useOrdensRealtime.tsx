import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';

// ── Types ──────────────────────────────────────────────────────────────────────

export type OrdensRealtimeEvent = {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: any;
  old: any;
};

export type OrdensRealtimePayload = { type: 'RESYNC' } | OrdensRealtimeEvent;

// ── TabIsActiveCtx ─────────────────────────────────────────────────────────────

/** Provided by Index.tsx inside each KeepAlive tab. Default: true (always active). */
export const TabIsActiveCtx = createContext<boolean>(true);

// ── Internal context ──────────────────────────────────────────────────────────

type InvokerFn = (payload: OrdensRealtimePayload) => void;

const OrdensRealtimeCtx = createContext<{
  _subscribe: (fn: InvokerFn) => () => void;
}>({
  _subscribe: () => () => {},
});

// ── OrdensRealtimeProvider ─────────────────────────────────────────────────────

/**
 * Opens ONE Supabase Realtime channel for the `ordens` table.
 * - Auth-aware: channel only opens when a session exists; closes on sign-out.
 * - On reconnect after CHANNEL_ERROR / TIMED_OUT / CLOSED, broadcasts RESYNC to
 *   all subscribers so they trigger a full refetch.
 */
export function OrdensRealtimeProvider({ children }: { children: ReactNode }) {
  const subscribersRef = useRef<Set<InvokerFn>>(new Set());

  const broadcast = useCallback((payload: OrdensRealtimePayload) => {
    subscribersRef.current.forEach((fn) => fn(payload));
  }, []);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let wasErrored = false;

    const openChannel = () => {
      if (channel) return;
      channel = supabase
        .channel('ordens-global-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ordens' }, (payload: any) => {
          broadcast({
            type: payload.eventType,
            eventType: payload.eventType,
            new: payload.new,
            old: payload.old,
          } as OrdensRealtimeEvent);
        })
        .subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            if (wasErrored) broadcast({ type: 'RESYNC' });
            wasErrored = false;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            wasErrored = true;
          }
        });
    };

    const closeChannel = () => {
      if (channel) { supabase.removeChannel(channel); channel = null; }
    };

    // Open immediately if already authenticated
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) openChannel();
    });

    // React to sign-in / sign-out
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') openChannel();
      else if (event === 'SIGNED_OUT') closeChannel();
    });

    return () => {
      closeChannel();
      subscription.unsubscribe();
    };
  }, [broadcast]);

  const _subscribe = useCallback((fn: InvokerFn) => {
    subscribersRef.current.add(fn);
    return () => { subscribersRef.current.delete(fn); };
  }, []);

  return (
    <OrdensRealtimeCtx.Provider value={{ _subscribe }}>
      {children}
    </OrdensRealtimeCtx.Provider>
  );
}

// ── useOrdensRealtimeSubscription ──────────────────────────────────────────────

/**
 * Subscribe to global ordens realtime events.
 *
 * - `callback` receives each matching event or `{ type: 'RESYNC' }`.
 * - `filter` is applied only to regular events (not RESYNC). Return true to pass.
 * - Respects `TabIsActiveCtx`: when the tab is hidden, events are queued.
 *   On activation, one RESYNC is sent instead of replaying individual events.
 * - RESYNC bypasses the filter but is still queued when the tab is hidden.
 */
export function useOrdensRealtimeSubscription(
  callback: (payload: OrdensRealtimePayload) => void,
  filter?: (payload: OrdensRealtimeEvent) => boolean,
) {
  const { _subscribe } = useContext(OrdensRealtimeCtx);
  const isActive = useContext(TabIsActiveCtx);

  // Always-current refs — updated every render
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  const hasQueuedRef = useRef(false);

  // Flush queued events when tab becomes visible
  useEffect(() => {
    if (isActive && hasQueuedRef.current) {
      hasQueuedRef.current = false;
      callbackRef.current({ type: 'RESYNC' });
    }
  }, [isActive]);

  // Stable invoker — created once, reads latest values through refs
  const invoker = useCallback<InvokerFn>((payload) => {
    if (payload.type === 'RESYNC') {
      if (!isActiveRef.current) { hasQueuedRef.current = true; return; }
      callbackRef.current(payload);
      return;
    }
    if (!isActiveRef.current) { hasQueuedRef.current = true; return; }
    if (!filterRef.current || filterRef.current(payload)) {
      callbackRef.current(payload);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => _subscribe(invoker), [_subscribe, invoker]);
}
