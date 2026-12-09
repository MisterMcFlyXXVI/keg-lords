// Supabase connection with a graceful solo fallback.
//
//   • No VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY at build time -> ONLINE = false and the game runs
//     exactly as before on localStorage (the supabase-js library is never even downloaded).
//   • Keys present -> the library is lazy-loaded, the device signs in anonymously (one invisible
//     account per device, no email), and crewSync.js keeps the crew in step via Realtime + heartbeats.
//
// A test harness may inject a fake backend as window.__kegBackend (same small interface as below).

const URL = import.meta.env.VITE_SUPABASE_URL || '';
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const ONLINE = !!(URL && KEY) || (typeof window !== 'undefined' && !!window.__kegBackend);

let backendPromise = null;

/**
 * The narrow backend interface the game uses:
 *   userId, rpc(fn, args), select(table, {eq, order, limit}), update(table, values, eq),
 *   upsert(table, row, onConflict), insert(table, row), remove(table, eq), subscribe(specs, onChange)
 */
export function getBackend() {
  if (!ONLINE) return Promise.resolve(null);
  if (window.__kegBackend) return Promise.resolve(window.__kegBackend);
  backendPromise ||= (async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const sb = createClient(URL, KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'keglords.auth' },
      realtime: { params: { eventsPerSecond: 10 } },
    });
    let { data: { session } } = await sb.auth.getSession();
    if (!session) {
      const { data, error } = await sb.auth.signInAnonymously();
      if (error) throw new Error(`Supabase sign-in failed: ${error.message}. Is "Allow anonymous sign-ins" switched on?`);
      session = data.session;
    }
    const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    const applyEq = (q, eq = {}) => { for (const [k, v] of Object.entries(eq)) q = q.eq(k, v); return q; };
    return {
      userId: session.user.id,
      rpc: async (fn, args = {}) => must(await sb.rpc(fn, args)),
      select: async (table, { eq, order, limit, gt } = {}) => {
        let q = applyEq(sb.from(table).select('*'), eq);
        if (gt) for (const [k, v] of Object.entries(gt)) q = q.gt(k, v);
        if (order) q = q.order(order.column, { ascending: !!order.ascending });
        if (limit) q = q.limit(limit);
        return must(await q);
      },
      update: async (table, values, eq) => must(await applyEq(sb.from(table).update(values), eq)),
      upsert: async (table, row, onConflict) => must(await sb.from(table).upsert(row, { onConflict })),
      insert: async (table, row) => must(await sb.from(table).insert(row)),
      remove: async (table, eq) => must(await applyEq(sb.from(table).delete(), eq)),
      /** specs: [{table, filter?}] -> onChange(table, eventType, newRow, oldRow). Returns unsubscribe. */
      subscribe(name, specs, onChange, onStatus = () => {}) {
        let ch = sb.channel(name);
        for (const s of specs) {
          ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: s.table, ...(s.filter ? { filter: s.filter } : {}) },
            (p) => onChange(s.table, p.eventType, p.new, p.old));
        }
        ch.subscribe((status) => onStatus(status));
        return () => sb.removeChannel(ch);
      },
    };
  })();
  return backendPromise;
}
