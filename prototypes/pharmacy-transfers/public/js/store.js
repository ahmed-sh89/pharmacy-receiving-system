/* PROTOTYPE — local persistence under a unique namespace. Atomic operations:
 * each action runs on a copy and is committed only if it succeeds. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  const NS = 'pharmflow.prototype.pharmacyTransfers.';
  const KEY = NS + 'state.v' + PFT.SCHEMA;
  const UI_KEY = NS + 'ui.v1';
  PFT.STORAGE_NAMESPACE = NS;

  const storage = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

  function createStore(opts) {
    opts = opts || {};
    const clock = opts.clock || (() => new Date().toISOString());
    const ls = opts.storage === undefined ? storage() : opts.storage;
    let state = null;
    const listeners = new Set();

    function read() {
      if (!ls) return null;
      try { const s = JSON.parse(ls.getItem(KEY) || 'null'); return s && s.schema === PFT.SCHEMA ? s : null; } catch (e) { return null; }
    }
    function write() { if (ls) ls.setItem(KEY, JSON.stringify(state)); }
    function emit(info) { listeners.forEach(fn => fn(state, info || {})); }

    const api = {
      load() {
        // Safe model versioning: older prototype schemas are discarded (namespaced keys only).
        if (ls) Object.keys(ls).filter(k => k.startsWith(NS + 'state.') && k !== KEY).forEach(k => ls.removeItem(k));
        state = read() || PFT.createSeedState(clock()); write(); api.sweep(); return state;
      },
      get state() { return state; },
      now: clock,
      /** Runs one domain operation atomically for the given account. */
      run(op, accountId, input) {
        const draft = clone(state);
        const now = clock();
        if (PFT.expireReservations) PFT.expireReservations(draft, { accountId: 'SYSTEM', now });
        const result = PFT[op](draft, { accountId, now }, input || {});
        state = draft;
        write();
        emit({ op });
        return result;
      },
      /** Releases expired reservations while the page is idle (no write when nothing is due). */
      sweep() {
        if (!PFT.dueReservations || !PFT.dueReservations(state, clock()).length) return 0;
        const draft = clone(state); const n = PFT.expireReservations(draft, { accountId: 'SYSTEM', now: clock() });
        state = draft; write(); emit({ op: 'sweep' }); return n;
      },
      /** Small UI-only mutations (read state of notifications). */
      mutate(fn) { fn(state); write(); emit({ op: 'mutate' }); },
      reset() {
        if (ls) Object.keys(ls).filter(k => k.startsWith(NS)).forEach(k => ls.removeItem(k));
        state = PFT.createSeedState(clock());
        write();
        emit({ op: 'reset' });
      },
      /** "ابدأ تجربة جديدة": clears every request, TO, notification and bulk batch (prototype namespace only). */
      freshTrial() {
        state = PFT.createEmptyState(clock());
        write();
        emit({ op: 'freshTrial' });
      },
      reloadFromStorage() { const s = read(); if (s) { state = s; emit({ op: 'external' }); } },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      getUi() { try { return JSON.parse((ls && ls.getItem(UI_KEY)) || '{}'); } catch (e) { return {}; } },
      setUi(v) { if (ls) ls.setItem(UI_KEY, JSON.stringify(v)); },
      KEY, UI_KEY
    };
    return api;
  }
  PFT.createStore = createStore;
})(typeof globalThis !== 'undefined' ? globalThis : this);
