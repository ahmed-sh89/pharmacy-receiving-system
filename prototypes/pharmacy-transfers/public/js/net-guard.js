/* PROTOTYPE isolation guard. Loaded first. The page's CSP already sets connect-src 'none';
 * this guard additionally blocks and records any attempt to reach another origin
 * (Supabase, ERP or anything else) so tests can prove no request was made. */
(function (root) {
  'use strict';
  const blocked = root.__PFT_BLOCKED_REQUESTS__ = [];
  const sameOrigin = (url) => { try { return new URL(String(url), root.location.href).origin === root.location.origin; } catch (e) { return false; } };
  const record = (kind, url) => { blocked.push({ kind, url: String(url), at: new Date().toISOString() }); if (root.console) console.warn('[PFT prototype] blocked network call', kind, String(url)); };
  if (root.fetch) {
    const f = root.fetch.bind(root);
    root.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : (input && input.url);
      if (!sameOrigin(url)) { record('fetch', url); return Promise.reject(new TypeError('Network disabled in the Pharmacy Transfers prototype.')); }
      return f(input, init);
    };
  }
  if (root.XMLHttpRequest) {
    const open = root.XMLHttpRequest.prototype.open;
    root.XMLHttpRequest.prototype.open = function (m, url) {
      if (!sameOrigin(url)) { record('xhr', url); throw new Error('Network disabled in the Pharmacy Transfers prototype.'); }
      return open.apply(this, arguments);
    };
  }
  ['WebSocket', 'EventSource'].forEach(k => {
    if (!root[k]) return;
    root[k] = function (url) { record(k, url); throw new Error('Network disabled in the Pharmacy Transfers prototype.'); };
  });
  if (root.navigator && root.navigator.sendBeacon) root.navigator.sendBeacon = (url) => { record('beacon', url); return false; };
})(window);
