/* PROTOTYPE — replaceable inventory/sales data-source adapters.
 * Only a fictional in-browser adapter exists. Future Excel / Google Sheets /
 * OneDrive adapters require separate authorization and are listed as planned only. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  PFT.DATA_SOURCES = [
    { id: 'demo-workbook', label: 'Demo workbook (fictional, in-browser)', status: 'active' },
    { id: 'excel-upload', label: 'Excel upload', status: 'planned' },
    { id: 'google-sheets', label: 'Google Sheets', status: 'planned' },
    { id: 'onedrive', label: 'OneDrive / Excel Online', status: 'planned' }
  ];

  /** Adapter contract: produce({state, now}) -> { snapshotAt, salesPeriod, stock }. */
  const adapters = {
    'demo-workbook': {
      produce({ state, now }) {
        const prev = state.dataSource.snapshotAt;
        const stock = JSON.parse(JSON.stringify(state.stock));
        // A new snapshot reflects movements registered since the previous snapshot,
        // so reservations stop counting them (no double deduction).
        state.shipments.forEach(s => {
          if (s.at <= prev) return;
          s.lines.forEach(l => {
            if (stock[s.fromId] && stock[s.fromId][l.code]) stock[s.fromId][l.code].reported = Math.max(0, stock[s.fromId][l.code].reported - l.qty);
          });
          s.receipts.forEach(r => r.lines.forEach(l => {
            if (!stock[s.toId]) stock[s.toId] = {};
            if (!stock[s.toId][l.code]) stock[s.toId][l.code] = { reported: 0, sales: 0 };
            stock[s.toId][l.code].reported += l.qty;
          }));
        });
        const days = state.dataSource.salesPeriod.days;
        const to = now.slice(0, 10);
        const from = new Date(Date.parse(to) - (days - 1) * 86400000).toISOString().slice(0, 10);
        return { snapshotAt: now, salesPeriod: { from, to, days }, stock };
      }
    }
  };

  PFT.dataSourceSummary = (state, now) => {
    const ds = state.dataSource;
    const products = new Set();
    Object.values(state.stock).forEach(m => Object.keys(m).forEach(c => products.add(c)));
    const age = PFT.snapshotAgeDays(state, now);
    return {
      source: PFT.DATA_SOURCES.find(s => s.id === ds.sourceId), lastUpdate: ds.lastUpdate, snapshotAt: ds.snapshotAt, salesPeriod: ds.salesPeriod,
      pharmacies: Object.keys(state.stock).length, products: products.size, ageDays: age,
      freshness: age > state.meta.rule.staleAfterDays ? 'Stale' : (age > 1 ? 'Ageing' : 'Fresh'), imports: ds.imports.slice().reverse()
    };
  };

  PFT.refreshSnapshot = (state, ctx, { sourceId }) => {
    const a = PFT.account(state, ctx.accountId);
    PFT.requireSupervisor(state, ctx, a && a.regionId);
    const adapter = adapters[sourceId || state.dataSource.sourceId];
    if (!adapter) PFT.fail('NOT_AVAILABLE', 'That data source is planned for a future, separately authorized phase.');
    const out = adapter.produce({ state, now: ctx.now });
    state.stock = out.stock;
    Object.assign(state.dataSource, { snapshotAt: out.snapshotAt, salesPeriod: out.salesPeriod, lastUpdate: ctx.now });
    const products = new Set();
    Object.values(out.stock).forEach(m => Object.keys(m).forEach(c => products.add(c)));
    state.dataSource.imports.push({ id: PFT.nextId(state, 'import', 'IMP-', 4), at: ctx.now, by: PFT.actorOf(state, ctx.accountId).label,
      source: PFT.DATA_SOURCES.find(s => s.id === (sourceId || state.dataSource.sourceId)).label, pharmacies: Object.keys(out.stock).length,
      products: products.size, snapshotAt: out.snapshotAt, period: out.salesPeriod, status: 'Success' });
    PFT.audit(state, ctx, { requestId: null, type: 'SNAPSHOT_REFRESHED', detail: `Stock snapshot refreshed (simulated). Sales period ${out.salesPeriod.from} – ${out.salesPeriod.to}.` });
  };

  /** Demo helper so the stale-data warning can be shown deliberately. */
  PFT.ageSnapshot = (state, ctx, { days }) => {
    const a = PFT.account(state, ctx.accountId);
    PFT.requireSupervisor(state, ctx, a && a.regionId);
    state.dataSource.snapshotAt = new Date(Date.parse(ctx.now) - days * 86400000).toISOString();
    PFT.audit(state, ctx, { requestId: null, type: 'SNAPSHOT_AGED', detail: `Demo: snapshot date set to ${days} day(s) ago to demonstrate the stale-data warning.` });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
