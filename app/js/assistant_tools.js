/* AI 생산 비서 · 조회 도구 (Trợ lý sản xuất · công cụ tra cứu) — READ-ONLY.
   The same tools feed (a) Claude tool-use and (b) the built-in offline engine (assistant_local.js).
   Numbers use the same definitions as the screens (ERP.calc): "late" = overdue ≤ 60 days (dashboard KPI);
   older overdue POs are reported separately as "stale" because they are usually orders never closed in the system. */
(function () {
  'use strict';
  const ERP = window.ERP, DB = ERP.db, C = ERP.calc, F = ERP.fmt;
  const A = ERP.ai = ERP.ai || { history: [], transcript: [], busy: false, hasKey: null, keyTail: '', model: 'claude-sonnet-5-5' };

  const STALE_DAYS = 60;
  const num = C.num;
  const r1 = (x) => Math.round((+x || 0) * 10) / 10;
  const clean = (x) => String(x === undefined || x === null ? '' : x).replace(/\s+/g, ' ').trim();   // names in the data may contain line breaks
  const clampLim = (n, d) => Math.min(Math.max(parseInt(n, 10) || d, 1), 60);
  const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s + 'T00:00:00'));
  const ddOf = (g) => (Number.isFinite(g.dday) ? g.dday : null);
  const isOpen = (g) => ERP.calc.isOpen(g);   // 완료 · 취소 · 보류가 아님
  const isRecentLate = (g) => isOpen(g) && g.st === 'late' && ddOf(g) !== null && ddOf(g) >= -STALE_DAYS;
  const isStale = (g) => isOpen(g) && g.st === 'late' && ddOf(g) !== null && ddOf(g) < -STALE_DAYS;
  const hasValidDue = (g) => !!g.p.due && /^\d{4}-\d{2}-\d{2}/.test(String(g.p.due));
  const procIsSet = (id) => { const p = ERP.PROC.find(x => x.id === id); return id === 'PCK' || (p && p.unit === 'set'); };

  /** urgency order: recent-late (most overdue first) → upcoming (soonest first) → no valid due → stale (least stale first) → done */
  const rank = (g) => (!isOpen(g) ? 5 : ddOf(g) === null ? 3 : ddOf(g) < -STALE_DAYS ? 4 : ddOf(g) < 0 ? 0 : 1);
  function urgencySort(arr) {
    return arr.slice().sort((x, y) => {
      const rx = rank(x), ry = rank(y); if (rx !== ry) return rx - ry;
      const dx = ddOf(x), dy = ddOf(y);
      if (rx === 4) return dy - dx;
      if (dx === null || dy === null || dx === dy) return String(x.po_no).localeCompare(String(y.po_no));
      return dx - dy;
    });
  }

  const poRow = (g) => {
    const row = { po_no: g.po_no, customer: clean(g.p.customer), items: g.items.map(clean), sets: Math.round(g.sets), packed_sets: Math.round(g.packed),
      remaining_sets: g.forced ? 0 : Math.max(0, Math.round(g.sets - g.packed)), progress_pct: Math.round(g.prog * 100), due: g.p.due, days_to_due: ddOf(g), status: g.st };
    if (isStale(g)) row.stale = true;
    if (g.forced) row.marked_done = g.doneAt;   // 13차: 포장 실적과 상관없이 완료로 표시한 PO (완료 처리일)
    return row;
  };
  const sevRank = { neg: 0, low: 1, near: 2, ok: 3, na: 4 };
  const matRow = (s, mult) => {
    const below = s.status === 'low' || s.status === 'neg';
    // 1.15.6 (사용자 2026-11-25 "현장재고 마이너스로 표시안되게 … 그냥 0으로"): 현장 재고 품목은 재고 수량이 0 아래면 0 (shown_as_zero) — 화면과 같음. 원부자재는 그대로
    const z = ERP.inv && ERP.inv.showQty ? (v) => ERP.inv.showQty(s, v) : (v) => v; const fz = !!(ERP.inv && ERP.inv.floorZero && ERP.inv.floorZero(s));
    const row = { code: clean(s.code), name: clean(s.name), unit: s.prim, balance: r1(z(s.bal)), safety_stock: s.safety,
      pct_of_safety: s.safety ? Math.round(z(s.bal) / s.safety * 100) : null, status: fz && s.status === 'neg' ? 'low' : s.status, days_cover: s.cover === null || s.cover === undefined ? null : Math.round(s.cover) };
    if (fz) row.shown_as_zero = true;
    if (s.by) { row.warehouse = r1(z(s.by.WH)); row.factory = r1(z(s.by.FAC)); }
    if (s.stage && ERP.inv) row.stage = ERP.inv.stageTitle(s.stage);
    if (s.sets !== null && s.sets !== undefined) row.sets = Math.round(z(s.sets));
    if (s.susp) row.transfer_missing_suspected = true;
    if (below && s.safety > 0) row.recommended_order = r1(Math.max(0, s.safety * (mult || 1) - z(s.bal)));   // 1.15.6: 현장 재고는 보이는 재고 (0 아래면 0) 기준 — 원부자재는 그대로
    return row;
  };
  const findPo = (po) => {
    const k = String(po === undefined || po === null ? '' : po).trim(); if (!k) return null;
    const gs = C.poGroups();
    return gs.find(g => String(g.po_no) === k) || gs.find(g => String(g.po_no).toLowerCase() === k.toLowerCase()) || null;
  };
  const dayRange = (a) => {
    let to = validDate(a.to) ? a.to : C.latestProdDate(); let from = validDate(a.from) ? a.from : to;
    if (from > to) { const t = from; from = to; to = t; } return { from, to };
  };
  // 6차: 현재고 = 기초재고(ECOUNT) + 수불 + 생산 반영 (inv.js). 숨김/테스트 품목은 뺀다
  const stockRows = () => (ERP.inv ? ERP.inv.rows() : Array.from(C.stock().values()));
  const stockBasis = () => { if (!ERP.inv) return undefined; const m = ERP.inv.meta(); return { opening_date_warehouse: m.open.WH || null, opening_date_factory: m.open.FAC || null, last_transaction_date: m.lastTx, transactions: m.txCount, production_posting: m.mode, last_production_posting_date: m.lastProd }; };
  const procOrder = () => ERP.PROC.map(p => p.id);
  const normProc = (p) => (p ? String(p).trim().toUpperCase() : undefined);

  const IMPL = {
    overview() {
      const gs = C.poGroups(), open = gs.filter(isOpen), st = stockRows();
      const d = C.latestProdDate(), perProc = {};
      if (d) { const rows = C.prodIndex().byDate.get(d) || []; ERP.PROC.forEach(p => { const rr = rows.filter(r => r.process === p.id); if (!rr.length) return; const g = C.agg(rr); perProc[p.id] = { good_pcs: Math.round(g.ea), good_sets: procIsSet(p.id) ? Math.round(g.ok) : undefined, ng_rate_pct: g.ngRate === null ? null : r1(g.ngRate * 100) }; }); }
      return { today: F.today(), open_po: open.length, late_po: open.filter(isRecentLate).length, stale_late_po: open.filter(isStale).length,
        due_within_7days: open.filter(g => g.soon).length, multi_item_po: gs.filter(g => g.n > 1).length,
        po_without_valid_due: open.filter(g => !hasValidDue(g)).length,
        materials_below_safety: st.filter(s => s.status === 'low' || s.status === 'neg').length, materials_near_safety: st.filter(s => s.status === 'near').length,
        materials_with_safety_set: st.filter(s => s.safety > 0).length, materials_total: st.filter(s => s.m).length,
        negative_stock_items: st.filter(x => x.negative && ERP.inv && ERP.inv.groupOf(x) === 'mat').length,   // 1.15.6: 원부자재만 (현장 재고는 0 으로 보임) — 종합 현황 · 휴대폰과 같게 (Codex 검토)
        floor_shown_as_zero: ERP.inv && ERP.inv.floorZero ? st.filter(x => ERP.inv.floorZero(x)).length : 0, transfer_missing_suspected: st.filter(x => x.susp).length, stock_basis: stockBasis(),
        latest_production_date: d || null, latest_day_output_by_process: perProc };
    },

    find_orders(a) {
      const all = C.poGroups(), s = a.status || 'open';
      let gs = all.filter(g => s === 'all' ? true : s === 'open' ? isOpen(g) : s === 'late' ? isRecentLate(g) : s === 'stale' ? isStale(g) : s === 'due_soon' ? (isOpen(g) && g.soon) : g.st === s);
      const q = String(a.query || '').trim().toLowerCase();
      if (q) gs = gs.filter(g => (g.po_no + ' ' + (g.p.customer || '') + ' ' + g.items.join(' ') + ' ' + g.lines.map(l => (l.p.kind || '') + ' ' + ERP.calc.kindName(l.p)).join(' ')).toLowerCase().includes(q));
      gs = urgencySort(gs);
      const open = all.filter(isOpen);
      const sb = (s === 'stale' && gs.length) ? { zero_progress: gs.filter(g => g.packed === 0).length, ge90_progress: gs.filter(g => g.prog >= 0.9).length, in_between: gs.filter(g => g.packed > 0 && g.prog < 0.9).length } : undefined;
      return { total: gs.length, stale_breakdown: sb, context: { open: open.length, late: open.filter(isRecentLate).length, due_within_7days: open.filter(g => g.soon).length, stale_late: open.filter(isStale).length },
        rows: gs.slice(0, clampLim(a.limit, 15)).map(poRow) };
    },

    get_po(a) {
      const g = findPo(a.po_no);
      if (!g) { const q = String(a.po_no || '').trim().toLowerCase(); const near = q ? C.poGroups().filter(x => String(x.po_no).toLowerCase().includes(q)).slice(0, 5).map(x => x.po_no) : []; return { error: 'PO not found: ' + a.po_no, similar_po_numbers: near }; }
      const packAll = DB.rows('prod_log').filter(r => r.process === 'PCK' && String(r.po_no) === String(g.po_no)).sort((x, y) => String(y.date).localeCompare(String(x.date)));
      const pack = packAll.slice(0, 12).map(r => ({ date: r.date, code: r.code, qty_sets: C.num(r.ok_qty) }));
      return { po: poRow(g), customer: clean(g.p.customer), country: clean(g.p.country), order_date: g.p.date, condition: g.p.condition, note: g.p.mark,
        lines: g.lines.map(o => ({ item_no: o.p.item_no, kind: ERP.calc.kindName(o.p) || undefined, sets: Math.round(o.sets), packed_sets: Math.round(o.packed), remaining_sets: o.forced ? 0 : Math.max(0, Math.round(o.sets - o.packed)), progress_pct: Math.round(o.prog * 100), due: o.p.due, status: o.st })),
        packing_not_matching_any_line: g.orphan || undefined, recent_packing: pack, recent_packing_total: packAll.length > pack.length ? packAll.length : undefined };
    },

    material_stock(a) {
      const q = String(a.query || '').trim().toLowerCase(); const rows = []; let below = 0, near = 0;
      stockRows().forEach(s => {
        const names = s.m ? [s.m.name, s.m.erp_code, s.m.xnk, s.m.name_en, s.m.name_vn, s.m.name_kr].filter(Boolean).join(' ') : '';
        if (q && !((s.code || '') + ' ' + (s.name || '') + ' ' + names).toLowerCase().includes(q)) return;
        const isBelow = s.status === 'low' || s.status === 'neg', isNear = s.status === 'near';
        if (isBelow) below++; if (isNear) near++;
        if (a.only_low && !(isBelow || (a.include_near && isNear))) return;
        rows.push(matRow(s));
      });
      rows.sort((x, y) => {
        if (q) { const ex = (r) => (String(r.code).toLowerCase() === q ? 0 : 1); if (ex(x) !== ex(y)) return ex(x) - ex(y); }
        return (sevRank[x.status] - sevRank[y.status]) || ((x.pct_of_safety === null ? 1e9 : x.pct_of_safety) - (y.pct_of_safety === null ? 1e9 : y.pct_of_safety)) || String(x.code).localeCompare(String(y.code));
      });
      return { total: rows.length, below_safety_in_result: below, near_safety_in_result: near, stock_basis: stockBasis(), rows: rows.slice(0, clampLim(a.limit, 20)) };
    },

    production_summary(a) {
      if (!validDate(a.from) || !validDate(a.to)) return { error: 'from and to must be YYYY-MM-DD dates' };
      const { from, to } = dayRange(a); const proc = normProc(a.process);
      const rows = C.rowsBetween(from, to, proc); const by = new Map();
      rows.forEach(r => { const k = (a.by_day ? r.date + '|' : '') + r.process; let o = by.get(k); if (!o) by.set(k, o = { date: a.by_day ? r.date : undefined, process: r.process, rows: [] }); o.rows.push(r); });
      const order = procOrder();
      const output = Array.from(by.values()).map(o => { const g = C.agg(o.rows); const e = { process: o.process, name: ERP.procName(o.process), good_pcs: Math.round(g.ea), ng_qty: Math.round(g.ng), ng_rate_pct: g.ngRate === null ? null : r1(g.ngRate * 100), report_rows: g.n, machines: g.machines.size || undefined };
        if (procIsSet(o.process)) e.good_sets = Math.round(g.ok); if (o.date) e.date = o.date; return e; })
        .sort((x, y) => String(x.date || '').localeCompare(String(y.date || '')) || (order.indexOf(x.process) - order.indexOf(y.process)));
      return { from, to, process: proc || 'all', report_rows: rows.length, days_with_reports: new Set(rows.map(r => r.date)).size, latest_report_date_in_data: C.latestProdDate(), output: output.slice(0, 120),
        output_total: output.length > 120 ? output.length : undefined, output_truncated: output.length > 120 || undefined };
    },

    quality_downtime(a) {
      const { from, to } = dayRange(a); const proc = normProc(a.process); const top = Math.min(Math.max(parseInt(a.top, 10) || 5, 1), 15);
      const rows = C.rowsBetween(from, to, proc); const order = procOrder();
      const grp = (keyFn) => { const m = new Map(); rows.forEach(r => { const k = keyFn(r); if (k === null) return; let o = m.get(k); if (!o) m.set(k, o = []); o.push(r); }); return m; };
      const by_process = Array.from(grp(r => r.process)).map(([p, rr]) => { const g = C.agg(rr); return { process: p, name: ERP.procName(p), good_pcs: Math.round(g.ea), ng_qty: Math.round(g.ng), ng_rate_pct: g.ngRate === null ? null : r1(g.ngRate * 100), stop_min: Math.round(g.stop), report_rows: g.n }; })
        .sort((x, y) => order.indexOf(x.process) - order.indexOf(y.process));
      const worst_machines_by_ng = Array.from(grp(r => (r.machine_no === undefined || r.machine_no === null || r.machine_no === '') ? null : r.process + ':' + r.machine_no)).map(([k, rr]) => { const g = C.agg(rr); const [p, m] = k.split(':'); return { process: p, machine_no: m, ng_qty: Math.round(g.ng), ng_rate_pct: g.ngRate === null ? null : r1(g.ngRate * 100), good_pcs: Math.round(g.ea) }; })
        .filter(x => x.ng_qty > 0).sort((x, y) => y.ng_qty - x.ng_qty).slice(0, top);
      const stopRows = rows.filter(r => num(r.stop_min) > 0);
      const reasons = new Map(), machines = new Map();
      stopRows.forEach(r => { const why = clean(r.stop_reason || r.remark) || '(no reason recorded)'; const o = reasons.get(why) || { reason: why, minutes: 0, events: 0 }; o.minutes += num(r.stop_min); o.events++; reasons.set(why, o);
        if (r.machine_no !== undefined && r.machine_no !== null && r.machine_no !== '') { const k = r.process + ':' + r.machine_no; const m = machines.get(k) || { process: r.process, machine_no: String(r.machine_no), minutes: 0 }; m.minutes += num(r.stop_min); machines.set(k, m); } });
      return { from, to, process: proc || 'all', report_rows: rows.length, by_process, worst_machines_by_ng,
        stop_total_min: Math.round(stopRows.reduce((s, r) => s + num(r.stop_min), 0)), stop_events: stopRows.length,
        stop_by_reason: Array.from(reasons.values()).sort((x, y) => y.minutes - x.minutes).slice(0, top).map(x => ({ reason: x.reason, minutes: Math.round(x.minutes), events: x.events })),
        stop_by_machine: Array.from(machines.values()).sort((x, y) => y.minutes - x.minutes).slice(0, top).map(x => ({ process: x.process, machine_no: x.machine_no, minutes: Math.round(x.minutes) })) };
    },

    reorder(a) {
      const mult = Math.max(1, +a.target_multiplier || 1); const all = stockRows();
      const list = all.filter(s => s.safety !== null && s.safety > 0 && (s.status === 'low' || s.status === 'neg')).sort((x, y) => (x.bal / x.safety) - (y.bal / y.safety));
      return { total_below_safety: list.length, target_multiplier: mult, materials_with_safety_set: all.filter(s => s.safety > 0).length,
        materials_without_safety_set: all.filter(s => s.m && !(s.safety > 0)).length, rows: list.slice(0, clampLim(a.limit, 15)).map(s => Object.assign(matRow(s, mult), { target: r1(s.safety * mult) }, s.m && s.m.buy ? { overseas: true, lead_days: ERP.buy ? ERP.buy.leadOf(s.m) : undefined } : {})) };
    },

    /** 1.18.7 (사용자 "ai 비서에 po대비 지금 주문해야되는 원자재량을 알려주는것도 만들어줘" · "수주에 모자란 양만"): 진행 중 수주를 모두 만들 양 − 재고 − 입고 대기 (− 대체 자재) — 생산 계획 → 자재와 같은 숫자, 안전재고는 넣지 않음 */
    po_order_need(a) {
      const PL = ERP.plan; if (!PL) return { error: 'order calculation is not available in this version' };
      const kind = ['raw', 'sub', 'all'].indexOf(a.kind) >= 0 ? a.kind : 'raw'; const scope = ERP.buy ? ERP.buy.mrpScope() : 'all'; const R = PL.run(scope); const q = clean(a.query).toUpperCase();
      const row = (m) => { const it = m.item, st = it ? ERP.inv.info(it).stage : ''; const lent = m.alt ? m.alt.reduce((x, v) => x + num(v.qty), 0) : 0;
        return { code: m.code, name: clean(m.name), name_kr: (it && clean(it.name_kr)) || undefined, kind: st === 'RM' ? 'raw' : st === 'SM' || st === 'CM' ? 'sub' : it ? 'other' : 'not_registered', unit: m.unit || undefined, po_need: r1(m.need), stock: r1(m.stock), incoming: r1(m.inc),
          covered_by_alternates: lent > 0 ? r1(lent) : undefined, alternates: lent > 0 ? m.alt.map(v => v.code) : undefined, po_short: Math.ceil(m.short * 10 - 1e-6) / 10 || 0, first_short_po: m.first ? m.first.po + ' ' + m.first.item : undefined, need_date: m.first ? m.first.date : undefined, order_by: m.orderBy || undefined }; };
      const viaRaw = (m) => m.via === 'REF' || m.via === 'INJ';   // 품목에 없는 코드: 리필 · 사출에 쓰면 원자재, 그 밖은 부자재
      const all = R.mats.map(row); const noBom = Object.keys(R.unknown);
      const out = { today: F.today(), kind, scope, open_lines: R.orders.length, checked: all.filter(r => kind === 'all' ? r.kind === 'raw' || r.kind === 'sub' : r.kind === kind).length };
      if (q) { out.matches = all.filter(r => String(r.code).toUpperCase() === q); if (!out.matches.length) out.error = 'no open order needs "' + q + '" (or it is not in any BOM)'; return out; }
      const shortM = R.mats.filter(m => m.short > 1e-9), short = shortM.slice().sort((x, y) => (y.short / y.need) - (x.short / x.need) || x.code.localeCompare(y.code)).map(row);
      const list = short.filter(r => r.kind === kind || (kind === 'all' && (r.kind === 'raw' || r.kind === 'sub'))), noItem = shortM.filter(m => !m.item && (kind === 'all' || viaRaw(m) === (kind === 'raw'))).map(row);
      return Object.assign(out, { short_for_po_count: list.length, short_for_po: list.slice(0, clampLim(a.limit, 40)), not_registered: noItem.slice(0, 40).map(r => ({ code: r.code, po_need: r.po_need })), not_registered_count: noItem.length, items_without_bom: noBom.slice(0, 30), items_without_bom_count: noBom.length });
    },

    mrp(a) {
      let lines = Array.isArray(a.lines) ? a.lines.map(l => ({ code: String(l.code || '').trim(), qty: +l.qty, unit: l.unit || 'set' })).filter(l => l.code && l.qty > 0) : [];
      if (a.po_no) {
        const g = findPo(a.po_no); if (!g) return { error: 'PO not found: ' + a.po_no };
        lines = g.lines.filter(o => ERP.calc.isOpen(o)).map(o => ({ code: String(o.p.item_no || '').trim(), qty: Math.max(0, Math.round(o.sets - o.packed)), unit: 'set' })).filter(l => l.code && l.qty > 0);
      }
      if (!lines.length) return { error: 'no lines to calculate (give lines[] or a po_no that still has unpacked quantity)' };
      const res = ERP.mrp(lines, { netSemi: true }); const onlyShort = a.only_short !== false;
      const shortRows = res.rows.filter(r => (r.short || 0) > 0), unknownStock = res.rows.filter(r => r.stock === null);
      const kindOf = (r) => (r.cls === 'RM' ? 'raw' : r.cls === 'SM' || r.cls === 'CM' ? 'sub' : r.kind);   // 1.18.10: 부자재 · 소모품 = sub (화면과 같은 구분)
      const kinds = {}; shortRows.forEach(r => { const k = kindOf(r); kinds[k] = (kinds[k] || 0) + 1; });
      const warnings = [];
      if (res.unknown.length) warnings.push('NO_BOM: no BOM/recipe found for ' + res.unknown.join(', ') + ' — requirement could not be calculated for these.');
      if (!res.rows.length && !res.unknown.length) warnings.push('NO_COMPONENTS: the BOM has no component codes or recipes for these lines, so NO requirement was calculated. This is NOT "no shortage".');
      if (unknownStock.length) warnings.push('STOCK_UNKNOWN: ' + unknownStock.length + ' raw materials are not matched to the stock master, so their shortage is unknown.');
      const show = onlyShort ? shortRows : res.rows;
      return { lines, route_info: res.info.map(i => { const o = { code: i.code, route: i.route, pcs: Math.round(i.pcs), colors: i.colors }; if (i.route === 'retail' && ERP.bomFor) { const b = ERP.bomFor(i.code); if (b && b.key && b.key !== i.code) o.bom_key_used = b.key; } return o; }), unknown_items: res.unknown,
        rows_total: res.rows.length, shortage_count: shortRows.length, shortage_by_kind: kinds, stock_unknown_count: unknownStock.length, warnings,
        rows: show.slice(0, 40).map(r => Object.assign({ code: r.code, name: r.name, kind: kindOf(r), unit: r.unit, need: r1(r.need), stock: r.stock === null ? null : r1(r.stock), short: r.short === null ? null : r1(r.short) },
          r.alt && r.alt.length ? { alternates_used: r.alt.map(a => ({ code: a.code, qty: r1(a.qty) })) } : {})),   // 1.15.4: 대체 자재 (같은 자재 · 다른 수입지 코드) 의 남는 재고로 메운 양 — 계산만
        stock_unknown: unknownStock.slice(0, 10).map(r => ({ code: r.code, name: r.name, need: r1(r.need), unit: r.unit })) };
    },

    /** 19차 (v1.14.0): 생산 계획 (plan.js — 생산 계획 화면과 같은 숫자). query = PO 번호 · 품번이면 그 줄만 */
    production_plan(a) {
      const PL = ERP.plan; if (!PL) return { error: 'production plan is not available in this version' };
      const scope = a.scope === 'firm' ? 'firm' : 'all'; const R = PL.run(scope); const lim = clampLim(a.limit, 10);
      const dOut = (d) => (validDate(d) ? d : d ? (d === 'nocap' ? 'capacity_unknown' : 'beyond_horizon') : null);
      const line = (o) => { const x = { po_no: o.po, item_no: o.item, kind: o.kind || undefined, customer: clean(o.customer) || undefined, remaining_sets: o.rem, due: o.due || null, ship_date: dOut(o.ship),
        slack_days: o.slack === undefined ? null : o.slack, judge: o.judge, limiting_process: o.limit || null,
        finish: { injection: dOut(o.F.INJ), refill: dOut(o.F.REF), assembly: dOut(o.asmEff), wrapping: dOut(o.wrpEff), packing: dOut(o.pckEff) }, basis: o.acc.how };
        if (o.none) x.po_not_fixed = true; return x; };
      const mat = (m) => ({ code: m.code, name: clean(m.name), category: PL.matKindName ? PL.matKindName(m.mkind) : undefined, unit: m.unit, process: m.via, need: r1(m.need), stock: r1(m.stock), incoming: m.inc ? r1(m.inc) : undefined, short: r1(m.short),
        first_short_po: m.first ? m.first.po + ' ' + m.first.item : null, need_date: m.first ? m.first.date : null, lead_days: m.lead, order_by: m.orderBy, judge: m.judge, arrives_if_ordered_now: m.arrive || undefined,
        alternates_used: m.alt && m.alt.length ? m.alt.map(a => ({ code: a.code, qty: r1(a.qty) })) : undefined });   // 1.15.4: 대체 자재
      const out = { today: R.today, scope, capacity_from_reports: { from: R.cap.from || null, to: R.cap.to || null }, open_lines: R.orders.length, remaining_sets: R.remSets, all_shipped_by: R.lastShip,
        counts: R.counts, bottleneck: R.bottle ? { process: R.bottle.id, name: PL.loadName(R.bottle.id), remaining_pcs: Math.round(R.bottle.load), per_day: Math.round(R.bottle.perDay), work_days: r1(R.bottle.days), finish: dOut(R.bottle.end) } : null,
        materials_short: R.short.length, materials_urgent: R.urgent.length };
      const q = clean(a.query);
      if (q) { const hits = PL.find(R, q); out.matches = hits.slice(0, lim).map(line); if (!hits.length) out.error = 'no open order line matches "' + q + '" (finished / cancelled lines are not planned' + (scope === 'firm' ? '; scope firm leaves out lines without a PO number' : '') + ')'; return out; }
      const view = ['orders', 'loads', 'materials'].indexOf(a.view) >= 0 ? a.view : 'summary';
      if (view === 'summary' || view === 'orders') { out.late = R.orders.filter(o => o.judge === 'late').slice(0, lim).map(line); out.tight = R.orders.filter(o => o.judge === 'tight').slice(0, lim).map(line);
        if (view === 'orders') out.lines = R.orders.slice(0, clampLim(a.limit, 30)).map(line); out.past_due_open = R.counts.past; }
      if (view === 'summary' || view === 'loads') out.loads = R.loads.filter(r => r.load > 0 || view === 'loads').map(r => ({ process: r.id, name: PL.loadName(r.id), remaining_pcs: Math.round(r.load), per_day: Math.round(r.perDay || 0), capacity_source: r.src, work_days: r.days === null ? null : r1(r.days), finish: dOut(r.end), machine_max_per_day: r.mach ? Math.round(r.mach) : undefined }));
      if (view === 'summary' || view === 'materials') out.materials = R.short.slice(0, clampLim(a.limit, 15)).map(mat);
      out.check = R.notes.filter(x => x.tone === 'bad' || x.tone === 'warn').slice(0, 8).map(x => x.title + ': ' + x.text);
      return out;
    },

    /** one-call daily briefing bundle (used by the built-in mode and by the AI) */
    briefing() {
      const today = F.today(), ov = IMPL.overview(), ref = C.latestProdDate();
      const dayRows = ref ? (C.prodIndex().byDate.get(ref) || []) : [];
      const prev = C.dailySeries(F.addDays(ref || today, -14), F.addDays(ref || today, -1));
      const procs = ERP.dashProcs(); const missing = [];
      const by_process = [];
      procs.forEach(p => {
        const rr = dayRows.filter(r => r.process === p.id);
        if (!rr.length) { missing.push(p.id); return; }
        const g = C.agg(rr); const v = (prev.series[p.id] || []).filter(x => x > 0); const avg = v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
        by_process.push({ process: p.id, name: ERP.procName(p.id), good_pcs: Math.round(g.ea), good_sets: procIsSet(p.id) ? Math.round(g.ok) : undefined, vs_recent_avg_pct: avg ? Math.round(g.ea / avg * 100) : null, ng_rate_pct: g.ngRate === null ? null : r1(g.ngRate * 100), stop_min: Math.round(g.stop) });
      });
      const all = C.poGroups(), open = all.filter(isOpen);
      const late = urgencySort(open.filter(isRecentLate)), soon = open.filter(g => g.soon).sort((x, y) => String(x.p.due).localeCompare(String(y.p.due)) || String(x.po_no).localeCompare(String(y.po_no)));
      const st = stockRows();
      const below = st.filter(s => s.status === 'low' || s.status === 'neg').sort((x, y) => (x.bal / (x.safety || 1)) - (y.bal / (y.safety || 1)));
      return { today, weekday: new Date(today + 'T00:00:00').getDay(),
        production: { date: ref || null, days_since: ref ? F.diffDays(today, ref) : null, by_process, processes_without_report: missing },
        orders: { open: open.length, late: late.length, stale_late: ov.stale_late_po, due_within_7days: soon.length, po_without_valid_due: ov.po_without_valid_due, late_top: late.slice(0, 5).map(poRow), due_soon_top: soon.slice(0, 5).map(poRow) },
        materials: { below_safety: below.length, near_safety: ov.materials_near_safety, with_safety_set: ov.materials_with_safety_set, total: ov.materials_total, top_low: below.slice(0, 6).map(s => matRow(s)) } };
    },
  };

  A.tools = IMPL;
  A.util = { STALE_DAYS, findPo, urgencySort, poRow, matRow, validDate, isRecentLate, isStale, hasValidDue, procIsSet };

  const S = (props, required) => ({ type: 'object', properties: props || {}, required: required || undefined });
  A.toolDefs = [
    { name: 'briefing', description: 'One-call daily briefing: latest production day per process (vs recent average, NG rate, stops), PO counts (open / late ≤60 days / due ≤7 days / stale >60 days) with the top late and due-soon POs, and materials below safety stock. Use for "briefing", "today\'s status", "what should I look at first".', input_schema: S() },
    { name: 'overview', description: 'KPI snapshot that matches the dashboard: open POs, late POs (overdue ≤60 days = dashboard KPI), stale_late_po (overdue >60 days — outside the dashboard window; some are leftovers never closed in the system, some are real unfinished orders; mention the count in one short line, never lead with them), POs due within 7 days, materials below / near safety stock, latest production date and output per process.', input_schema: S() },
    { name: 'find_orders', description: 'List purchase orders (one row per PO number), most urgent first. status: open (default: recent-late → upcoming → no due date → stale last) | late (overdue ≤60 days) | stale (overdue >60 days) | due_soon (due within 7 days) | wait | prod | done | all. Free-text query matches PO no, customer, item no, product kind. result.context gives overall counts.', input_schema: S({
      query: { type: 'string', description: 'text matched against PO no, customer, item no, kind' },
      status: { type: 'string', enum: ['open', 'late', 'stale', 'due_soon', 'wait', 'prod', 'done', 'all'] },
      limit: { type: 'integer', description: 'max rows (default 15, max 60)' } }) },
    { name: 'get_po', description: 'Details of one PO: header, every item line with sets ordered / packed / remaining / progress / due, and recent packing records. If not found, similar_po_numbers lists close matches.', input_schema: S({ po_no: { type: 'string' } }, ['po_no']) },
    { name: 'material_stock', description: 'Current stock of ANY item (raw RM, sub-material SM/CM, parts, semi-finished WIP, manila-packed SG, finished FG) by item code, ERP CODE, Mã XNK or name. balance = warehouse + factory (two scopes, see warehouse / factory). Stock = opening stock imported from ECOUNT (stock_basis.opening_date_*) + transactions + production postings from daily reports. status: neg = negative balance, low = below safety stock, near = under 120% of safety, ok, na = no safety stock set (status is only judged for items with a safety stock). recommended_order = safety − balance for items below safety. Floor items (parts, semi-finished WIP, SG, FG) never report a quantity below 0: a calculated negative balance / warehouse / factory / sets is reported as 0 (each one separately, so balance can differ from warehouse + factory), shown_as_zero = true when the calculated total is below 0 (the ERP screens show 0 too; usually item codes in the daily report / BOM differ from the floor stocktake codes) and status is then low instead of neg; never state a negative floor stock. Raw / sub materials (RM, SM, CM) report real negatives. only_low returns items below safety; add include_near to include "near". transfer_missing_suspected = one scope +, the other − (a warehouse→factory transfer was probably not entered).', input_schema: S({
      query: { type: 'string' }, only_low: { type: 'boolean' }, include_near: { type: 'boolean' }, limit: { type: 'integer' } }) },
    { name: 'production_summary', description: 'Production output between two dates grouped by process (and optionally by day): good_pcs (pcs-equivalent), good_sets for packing (PCK, in sets), ng_qty and ng_rate_pct (same formula as the production screen).', input_schema: S({
      from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, process: { type: 'string', description: 'INJ, REF, ASM, WRP, PCK or a custom process code' }, by_day: { type: 'boolean' } }, ['from', 'to']) },
    { name: 'quality_downtime', description: 'Defects and machine stops for a period (default: latest production day): NG rate per process, worst machines by NG quantity, total stop minutes, stop minutes by recorded reason (falls back to the remark) and by machine.', input_schema: S({
      from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, process: { type: 'string' }, top: { type: 'integer', description: 'rows per ranking (default 5)' } }) },
    { name: 'reorder', description: 'Materials to order: only items with a safety stock set that are below it, with recommended order quantity (safety × multiplier − balance), same as the "발주 필요 목록" screen. Also reports how many materials have NO safety stock (not evaluated). Rows with overseas=true are ordered abroad (자재구매 file items, lead time in days) and are managed in 원부자재 재고 → 해외 주문 instead of that screen.', input_schema: S({ target_multiplier: { type: 'number', description: 'default 1' }, limit: { type: 'integer' } }) },
    { name: 'po_order_need', description: 'How much raw material must be ordered NOW to make all open orders (PO). po_short = po_need − stock − incoming (ordered, not received) − covered_by_alternates; the same numbers as 생산 계획 → 자재. Safety stock is NOT included (the user asked for the order shortage only; use `reorder` for safety stock). An empty short_for_po with checked > 0 means nothing is short; always mention items_without_bom (orders that could not be calculated) and not_registered (codes used in a BOM that are not in the item master, so stock is unknown). Use for "PO 대비 지금 주문해야 하는 원자재", "what raw material to order for the orders".', input_schema: S({
      kind: { type: 'string', enum: ['raw', 'sub', 'all'], description: 'raw = raw materials (default), sub = sub-materials / consumables incl. hot foil, all = both' }, query: { type: 'string', description: 'one exact material code' }, limit: { type: 'integer' } }) },
    { name: 'mrp', description: 'Material requirement from the BOM / recipes, netted against stock. Give lines[] (item code, qty, unit) or a po_no (all unfinished lines of that PO). READ warnings: NO_COMPONENTS / NO_BOM mean the requirement could NOT be calculated (never report that as "no shortage"); STOCK_UNKNOWN means some raw materials are not matched to the stock master. kind: raw (kg), semi (pcs), asm.', input_schema: S({
      lines: { type: 'array', items: S({ code: { type: 'string' }, qty: { type: 'number' }, unit: { type: 'string', enum: ['set', 'pcs', 'ea'] } }, ['code', 'qty']) },
      po_no: { type: 'string', description: 'alternative to lines' }, only_short: { type: 'boolean', description: 'only rows with a shortage (default true)' } }) },
    { name: 'production_plan', description: 'Production plan — the same numbers as the 생산 계획 (production plan) screen. Rough-cut capacity: open order lines in due-date order, the BOM exploded per process (INJ injection, REF refill, ASM assembly per product family, WRP paper wrapping, PCK packing; floor stock used by the earliest orders first), daily capacity = average of the best 6 consecutive factory days in the last 3 months of production reports (or the planner\'s own value), so per line: finish date per process, ship_date, slack_days = due − ship_date, judge (late = will miss the due date | tight = 0–6 days spare | ok | past = due date already passed | nodue | na = cannot calculate), limiting_process; plus the bottleneck and materials that will run short (first order that runs short, need_date, order_by = need_date − lead_days). Use for "when will PO X / item Y be finished or shipped", "which orders will be late", "bottleneck / capacity / workload", "what will run short for the orders". query = PO no or item no (only that order). scope: all (default — includes lines without a PO number, shown as PO미정) | firm (confirmed POs only). view: summary (default) | orders (every line) | loads | materials. It is an estimate at best speed (no mould changes, machine assignment or staffing), say so briefly; READ check[] for data problems.', input_schema: S({
      query: { type: 'string', description: 'PO no or item no' }, scope: { type: 'string', enum: ['all', 'firm'] }, view: { type: 'string', enum: ['summary', 'orders', 'loads', 'materials'] }, limit: { type: 'integer' } }) },
  ];
})();
