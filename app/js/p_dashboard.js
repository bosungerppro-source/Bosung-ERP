/* 종합 현황 (Tổng quan) — 7차: 스마트폰 위젯처럼 꾸미는 화면.
   · 위젯을 추가·삭제하고, 끌어서(또는 ◀ ▶) 순서를 바꾸고, 가로 크기(1~4칸)를 고른다. 배치는 설정(meta.dash)에 저장되어 백업에 포함된다.
   · 위젯 정의: ERP.widgets[id] = { ko, vi, dko, dvi, cat, w, sizes, multi, opts, defaults, render(ctx, inst), go(ctx, inst) }
   · ctx 는 한 번 그릴 때 필요한 숫자만 그때 계산한다 (lazy). */
(function () {
  'use strict';
  const ERP = window.ERP, DB = ERP.db, C = ERP.calc, F = ERP.fmt;

  ERP.ddayChip = function (dd, st) {
    if (st === 'done') return ERP.chip('ok', L('완료', 'Xong'));
    if (st === 'cancel') return ERP.chip('neutral', L('취소', 'Hủy'));
    if (st === 'hold') return ERP.chip('neutral', L('보류', 'Tạm dừng'));
    if (dd === null || dd === undefined) return ERP.chip('neutral', '–');
    if (dd < 0) return ERP.chip('bad', L('지연 ' + (-dd) + '일', 'Trễ ' + (-dd) + ' ngày'));
    if (dd === 0) return ERP.chip('bad', 'D-Day');
    if (dd <= 3) return ERP.chip('warn', 'D-' + dd);
    return ERP.chip('neutral', 'D-' + dd);
  };
  ERP.statusChip = function (st) {
    return { done: ERP.chip('ok', L('완료', 'Hoàn thành')), late: ERP.chip('bad', L('납기 경과', 'Quá hạn')), prod: ERP.chip('info', L('생산 중', 'Đang SX')), wait: ERP.chip('neutral', L('대기', 'Chờ')),
      cancel: ERP.chip('neutral', L('취소', 'Hủy')), hold: ERP.chip('warn', L('보류', 'Tạm dừng')) }[st];
  };

  // ---------------------------------------------------------------- helpers
  const addM = (ym, k) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + k, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
  const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : v);
  const WS = ERP.state.dashW = ERP.state.dashW || {};               // per-widget view state (month / year), not saved
  const wstate = (k, def) => (WS[k] = WS[k] || Object.assign({}, def));
  const box = (title, right, ...kids) => h('section', { class: 'card wcard' }, h('div', { class: 'card-head' }, h('h2', title), right ? h('div', { class: 'whead-r' }, right) : null), kids);
  const seg = (opts, cur, fn) => h('div', { class: 'seg' }, opts.map(o => h('button', { type: 'button', class: 'btn sm' + (cur === o[0] ? ' primary' : ''), onclick: (e) => { e.stopPropagation(); fn(o[0]); } }, o[1])));
  const nav = (label, prev, next) => h('span', { class: 'wnav' }, h('button', { type: 'button', class: 'btn sm', onclick: prev, 'aria-label': 'prev' }, '‹'), h('b', label), h('button', { type: 'button', class: 'btn sm', onclick: next, 'aria-label': 'next' }, '›'));
  const procOpts = () => ERP.PROC.map(p => [p.id, L(p.ko, p.vi)]);

  // ---------------------------------------------------------------- shared numbers (computed only when a widget asks)
  function makeCtx(ref) {
    const ctx = { ref, today: F.today() };
    const lazy = (k, fn) => Object.defineProperty(ctx, k, { configurable: true, enumerable: true, get() { const v = fn(); Object.defineProperty(ctx, k, { value: v, enumerable: true }); return v; } });
    lazy('ix', () => C.prodIndex());
    lazy('dayRows', () => ctx.ix.byDate.get(ref) || []);
    lazy('byProc', () => { const o = {}; ERP.PROC.forEach(p => { o[p.id] = C.agg(ctx.dayRows.filter(r => r.process === p.id)); }); return o; });
    lazy('avg', () => { const prev = C.dailySeries(F.addDays(ref, -14), F.addDays(ref, -1)); const o = {}; ERP.PROC.forEach(p => { const v = prev.series[p.id].filter(x => x > 0); o[p.id] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; }); return o; });
    lazy('mStart', () => ref.slice(0, 8) + '01');
    lazy('orders', () => C.poGroups());
    lazy('open', () => ctx.orders.filter(o => C.isOpen(o)));
    lazy('late', () => ctx.open.filter(o => o.st === 'late' && o.dday !== null && o.dday >= -60));
    lazy('soon', () => ctx.open.filter(o => o.soon));
    lazy('stock', () => C.stock());
    lazy('low', () => Array.from(ctx.stock.values()).filter(s => s.status === 'low' || s.status === 'neg'));
    lazy('seen30', () => { const o = {}; C.rowsBetween(F.addDays(ref, -29), ref).forEach(r => { if (r.machine_no !== undefined && r.machine_no !== null) (o[r.process] = o[r.process] || new Set()).add(C.machKey(r)); }); return o; });
    ctx.machTotal = (pid) => { const reg = DB.rows('machines').filter(m => m.process === pid && m.active !== false).length; return reg || (ctx.seen30[pid] ? ctx.seen30[pid].size : 0); };
    ctx.machRun = (pid) => Array.from((ctx.byProc[pid] || C.agg([])).machines).filter(k => k.indexOf(pid + ':') === 0).length;
    ctx.monthAgg = (pid, from, to) => C.agg(C.rowsBetween(from, to, pid));
    // 1.12.3: 포장 pcs = 포장 일보의 pcs 칸(ok_ea) 합. pcs 가 비었거나 0 인 줄은 세트를 pcs 로 세지 않고 따로 센다 (noN 줄 · noSets 세트)
    ctx.pckPcs = (from, to) => C.rowsBetween(from, to, 'PCK').reduce((a, r) => { const e = C.num(r.ok_ea); if (e > 0) a.pcs += e; else if (C.num(r.ok_qty) > 0) { a.noN++; a.noSets += C.num(r.ok_qty); } return a; }, { pcs: 0, noN: 0, noSets: 0 });
    return ctx;
  }
  const valOf = (p, a) => ((p.id === 'PCK' || p.unit === 'set') ? a.ok : a.ea);
  const unitOf = (p) => ((p.id === 'PCK' || p.unit === 'set') ? L('세트', 'bộ') : 'pcs');
  const procById = (id) => ERP.PROC.find(p => p.id === id) || ERP.PROC.find(p => p.id === 'ASM') || ERP.PROC[0];
  /** same window of the previous month (1st … same day) */
  const prevMonthWindow = (ref) => { const mStart = ref.slice(0, 8) + '01'; const pmLast = F.addDays(mStart, -1); const pm = pmLast.slice(0, 8) + '01'; const pmEnd = pmLast.slice(0, 8) + ref.slice(8, 10); return [pm, pmEnd < pmLast ? pmEnd : pmLast]; };
  /** 1.12.4: 지난달 전체 (1일 ~ 말일) */
  const lastMonth = (ref) => { const end = F.addDays(ref.slice(0, 8) + '01', -1); return { from: end.slice(0, 8) + '01', to: end, ym: end.slice(0, 7), m: +end.slice(5, 7) }; };
  /** 1.12.4 (사용자): 숫자 카드의 남는 아래쪽에 지난달 값 — "따로 칸을 만들라는 말이 아니다. 같은칸 공간 남는거에" (카드 안 맨 아래) */
  const withLast = (el, label, value, unit, extra) => { el.appendChild(h('div', { class: 'kpi-prev' }, h('div', { class: 'kpi-prev-l' }, label),
    h('div', { class: 'kpi-prev-v' }, h('b', value), unit ? h('span', { class: 'u' }, unit) : null, extra ? h('span', { class: 'x' }, extra) : null))); return el; };
  const lastLabel = (lm, ko2, vi2) => L('지난달 (' + lm.m + '월)' + (ko2 || ''), 'Tháng trước (T' + lm.m + ')' + (vi2 || ''));

  // ---------------------------------------------------------------- widget registry
  const W = ERP.widgets = {};
  const reg = (id, def) => { W[id] = Object.assign({ id, sizes: [1, 2, 3, 4], w: 2, cat: 'etc' }, def); };
  ERP.WIDGET_CATS = () => [['kpi', L('숫자 위젯 (작게)', 'Ô số (nhỏ)')], ['prod', L('생산', 'Sản xuất')], ['order', L('수주', 'Đơn hàng')], ['stock', L('재고', 'Tồn kho')], ['etc', L('기타', 'Khác')]];

  // ===== KPI widgets (1칸)
  reg('kpi_pck_day', { ko: '기준일 포장 실적', vi: 'Đóng gói trong ngày', dko: '기준일 포장 세트 수와 최근 평균 대비', dvi: 'Số bộ đóng gói và so với TB', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goto('production'),
    render(ctx) { const a = ctx.byProc.PCK || C.agg([]); const av = ctx.avg.PCK;
      return ERP.kpi(L('기준일 포장 실적', 'Đóng gói trong ngày'), F.n(a.ok), L('세트', 'bộ'), a.n ? (av && a.ea >= av * 0.9 ? 'ok' : 'warn') : 'neutral', a.n ? (av ? F.n(a.ea / av * 100, 0) + L('% (최근 평균 대비)', '% so với TB') : L('기록', 'Có dữ liệu')) : L('기록 없음', 'Chưa có'), F.n(a.ea) + ' pcs', av ? Math.min(100, a.ea / av * 100) : 0, 'info'); } });
  // 1.12.3 (사용자 2026-10-22): "종합 현황 이번달 포장 누계는 pcs로 표시해줘 세트가 아니고" — 포장 일보의 pcs 칸 합 (pcs 없는 줄은 알림)
  reg('kpi_pck_month', { ko: '이번 달 포장 누계', vi: 'Đóng gói lũy kế tháng', dko: '이번 달 포장 누계 (pcs) · 전월 같은 기간 대비', dvi: 'Lũy kế tháng (pcs) · so với cùng kỳ', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goto('production'),
    render(ctx) { const m = ctx.pckPcs(ctx.mStart, ctx.ref); const pw = prevMonthWindow(ctx.ref); const p = ctx.pckPcs(pw[0], pw[1]);
      const miss = m.noN ? L(' · pcs 없는 일보 ' + m.noN + '줄 (' + F.n(m.noSets) + '세트) 빠짐', ' · ' + m.noN + ' dòng không có pcs (' + F.n(m.noSets) + ' bộ) không tính') : '';
      const lm = lastMonth(ctx.ref); const l = ctx.pckPcs(lm.from, lm.to);   // 1.12.4: 지난달 전체 누계
      return withLast(ERP.kpi(L('이번 달 포장 누계', 'Đóng gói lũy kế tháng'), F.n(m.pcs), 'pcs', 'neutral', p.pcs ? (m.pcs >= p.pcs ? '▲ ' : '▼ ') + F.n(Math.abs(m.pcs / p.pcs - 1) * 100, 0) + '%' : '–', L('전월 동기 대비', 'so với cùng kỳ tháng trước') + miss),
        lastLabel(lm, ' 누계', ' lũy kế'), F.n(l.pcs), 'pcs', l.noN ? L('(pcs 없는 ' + l.noN + '줄 빠짐)', '(' + l.noN + ' dòng không có pcs)') : null); } });
  reg('kpi_due', { ko: '납기 임박 / 경과 PO', vi: 'PO sắp / quá hạn', dko: '7일 내 납기 + 납기 경과(60일 이내) PO 수', dvi: 'PO đến hạn ≤7 ngày + quá hạn ≤60 ngày', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => { ERP.state.ord = Object.assign(ERP.state.ord || { view: 'po' }, { tab: 'late' }); ERP.goto('orders'); },
    render(ctx) { const late = ctx.late, soon = ctx.soon, open = ctx.open;
      return ERP.kpi(L('납기 임박 / 경과 PO', 'PO sắp / quá hạn'), F.n(soon.length + late.length), L('건', 'đơn'), late.length ? 'bad' : (soon.length ? 'warn' : 'ok'), late.length ? L('경과 ' + late.length, 'Quá hạn ' + late.length) : L('정상', 'Bình thường'), L('7일 내 납기 ' + soon.length + '건 · 진행 중 ' + open.length + '건', '≤7 ngày: ' + soon.length + ' · đang mở: ' + open.length)); } });
  reg('kpi_low', { ko: '안전재고 미달 자재', vi: 'NVL dưới tồn an toàn', dko: '안전재고보다 적거나 마이너스인 품목', dvi: 'Mã dưới tồn an toàn hoặc âm', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goStock('reorder'),
    render(ctx) { const n = ctx.low.length; return ERP.kpi(L('안전재고 미달 자재', 'NVL dưới tồn an toàn'), F.n(n), L('품목', 'mã'), n ? 'bad' : 'ok', n ? L('경고', 'Cảnh báo') : L('정상', 'Tốt'), L('원부자재 재고 → 발주 · 안전재고', 'Tồn NVL → Đặt hàng')); } });
  reg('kpi_proc', { ko: '공정 실적 (기준일)', vi: 'Sản lượng công đoạn (ngày)', dko: '고른 공정의 기준일 생산량 · 가동 설비 (설정에서 공정 선택)', dvi: 'Sản lượng ngày của công đoạn đã chọn', cat: 'kpi', w: 1, sizes: [1, 2], multi: true, defaults: { proc: 'ASM' },
    opts: [{ k: 'proc', ko: '공정', vi: 'Công đoạn', options: procOpts }],
    go: () => () => ERP.goto('production'),
    render(ctx, inst) { const p = procById((inst.o || {}).proc || 'ASM'); const a = ctx.byProc[p.id] || C.agg([]); const av = ctx.avg[p.id]; const run = ctx.machRun(p.id), tot = Math.max(ctx.machTotal(p.id), run);
      return ERP.kpi(L('기준일 ' + p.ko + ' 실적', 'Sản lượng ' + p.vi + ' (ngày)'), F.n(valOf(p, a)), unitOf(p), a.n ? (av && a.ea >= av * 0.9 ? 'ok' : 'warn') : 'neutral', a.n ? (av ? F.n(a.ea / av * 100, 0) + L('% (최근 평균 대비)', '% so với TB') : L('기록', 'Có dữ liệu')) : L('기록 없음', 'Chưa có'), L('설비 가동 ', 'Máy chạy ') + F.n(run) + ' / ' + F.n(tot), av ? Math.min(100, a.ea / av * 100) : 0, 'info'); } });
  reg('kpi_proc_month', { ko: '공정 이번 달 누계', vi: 'Lũy kế tháng của công đoạn', dko: '고른 공정의 이번 달 누계 · 전월 같은 기간 대비', dvi: 'Lũy kế tháng · so với cùng kỳ', cat: 'kpi', w: 1, sizes: [1, 2], multi: true, defaults: { proc: 'ASM' },
    opts: [{ k: 'proc', ko: '공정', vi: 'Công đoạn', options: procOpts }],
    go: () => () => ERP.goto('production'),
    render(ctx, inst) { const p = procById((inst.o || {}).proc || 'ASM'); const m = ctx.monthAgg(p.id, ctx.mStart, ctx.ref); const pw = prevMonthWindow(ctx.ref); const q = ctx.monthAgg(p.id, pw[0], pw[1]); const v = valOf(p, m), pv = valOf(p, q);
      return ERP.kpi(L('이번 달 ' + p.ko + ' 누계', p.vi + ' lũy kế tháng'), F.n(v), unitOf(p), 'neutral', pv ? (v >= pv ? '▲ ' : '▼ ') + F.n(Math.abs(v / pv - 1) * 100, 0) + '%' : '–', L('전월 동기 대비', 'so với cùng kỳ tháng trước')); } });
  reg('kpi_open', { ko: '진행 중 PO', vi: 'PO đang mở', dko: '완료되지 않은 PO 수 · 남은 세트', dvi: 'Số PO chưa xong · bộ còn lại', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => { ERP.state.ord = Object.assign(ERP.state.ord || { view: 'po' }, { tab: 'open' }); ERP.goto('orders'); },
    render(ctx) { const o = ctx.open; const prod = o.filter(x => x.st === 'prod').length; const rem = o.reduce((a, x) => a + Math.max(0, x.sets - x.packed), 0);
      return ERP.kpi(L('진행 중 PO', 'PO đang mở'), F.n(o.length), L('건', 'đơn'), 'neutral', L('생산 중 ' + prod, 'Đang SX ' + prod), L('남은 ', 'Còn ') + F.n(rem) + ' set'); } });
  reg('kpi_orders_month', { ko: '이번 달 수주량 (Checking)', vi: 'Đơn hàng tháng này (Checking)', dko: 'Checking(납기) 일이 이번 달인 수주 pcs · 전월 대비', dvi: 'Tổng pcs có ngày Checking trong tháng', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goto('orders'),
    render(ctx) { const m = C.monthlyPO('due'); const ym = ctx.ref.slice(0, 7), pm = addM(ym, -1); const shown = new Set(C.poKindsShown()); const sum = (k) => Object.entries(m[k] || {}).reduce((a, [kd, v]) => a + (shown.has(kd) ? v : 0), 0); const v = sum(ym), pv = sum(pm);
      return withLast(ERP.kpi(L('이번 달 수주량 (Checking)', 'Đơn hàng tháng (Checking)'), F.n(v), 'pcs', 'info', pv ? (v >= pv ? '▲ ' : '▼ ') + F.n(Math.abs(v / pv - 1) * 100, 0) + L('% 전월 대비', '% so với tháng trước') : '–', ym),
        lastLabel(lastMonth(ctx.ref)), F.n(pv), 'pcs'); } });   // 1.12.4: 지난달 수주량 (전월 대비의 그 값)
  reg('kpi_new_po', { ko: '이번 달 신규 수주', vi: 'PO mới trong tháng', dko: '수주일이 이번 달인 수주 pcs', dvi: 'Tổng pcs có ngày đặt trong tháng', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goto('orders'),
    render(ctx) { const rows = DB.rows('po').filter(p => String(p.date || '') >= ctx.mStart && String(p.date || '') <= ctx.ref);
      const lm = lastMonth(ctx.ref); const last = DB.rows('po').filter(p => String(p.date || '') >= lm.from && String(p.date || '') <= lm.to);   // 1.12.4: 지난달 신규 수주
      return withLast(ERP.kpi(L('이번 달 신규 수주', 'PO mới trong tháng'), F.n(rows.reduce((a, p) => a + C.num(p.pcs), 0)), 'pcs', 'info', new Set(rows.map(p => p.po_no)).size + L('건', ' đơn'), L('수주일 기준', 'theo ngày đặt')),
        lastLabel(lm), F.n(last.reduce((a, p) => a + C.num(p.pcs), 0)), 'pcs', new Set(last.map(p => p.po_no)).size + L('건', ' đơn')); } });
  reg('kpi_ng', { ko: '불량률 (기준일)', vi: 'Tỷ lệ lỗi (ngày)', dko: '기준일 전체 공정 불량률', dvi: 'Tỷ lệ lỗi các công đoạn trong ngày', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goto('production'),
    render(ctx) { const a = C.agg(ctx.dayRows); const r = a.ngRate; return ERP.kpi(L('불량률 (기준일)', 'Tỷ lệ lỗi (ngày)'), r === null ? '–' : F.n(r * 100, 2), '%', r === null ? 'neutral' : r >= 0.03 ? 'bad' : r >= 0.01 ? 'warn' : 'ok', r === null ? L('기록 없음', 'Chưa có') : (r >= 0.03 ? L('높음', 'Cao') : L('양호', 'Tốt')), L('불량 ', 'Lỗi ') + F.n(a.ng) + ' / ' + F.n(a.ea + a.ng)); } });
  reg('kpi_mach', { ko: '가동 설비 (가동 / 전체)', vi: 'Máy chạy (chạy / tổng)', dko: '기준일 일보가 있는 설비 수 / 등록 설비 수', dvi: 'Số máy có báo cáo / tổng số máy', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => { ERP.state.prodTab = 'machines'; ERP.goto('production'); },
    render(ctx) { let run = 0, tot = 0; ERP.dashProcs().forEach(p => { const r = ctx.machRun(p.id); run += r; tot += Math.max(ctx.machTotal(p.id), r); });
      return ERP.kpi(L('가동 설비 (가동 / 전체)', 'Máy chạy (chạy / tổng)'), F.n(run) + ' / ' + F.n(tot), L('대', 'máy'), run ? 'ok' : 'neutral', tot ? F.n(run / tot * 100, 0) + '%' : '–', ctx.ref, tot ? run / tot * 100 : 0, 'ok'); } });
  // 1.15.6 (사용자 2026-11-25 "현장재고 마이너스로 표시안되게 … 그냥 0으로"): 현장 재고는 0 아래면 0 으로 보이므로 마이너스 숫자 = 원부자재만, 현장은 '0 으로 보임' 수로 따로
  reg('kpi_neg', { ko: '마이너스 재고', vi: 'Tồn âm', dko: '합계가 마이너스인 원부자재 (현장 재고는 0 으로 보이고 그 수를 따로 셈)', dvi: 'NVL có tồn âm (tồn hiện trường hiện 0, đếm riêng)', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => { const rows = ERP.inv.rows(); const g = !rows.some(s => s.negative && ERP.inv.groupOf(s) === 'mat') && rows.some(s => s.negative && ERP.inv.groupOf(s) === 'floor') ? 'floor' : 'mat'; ERP.state['stk_' + g] = Object.assign(ERP.state['stk_' + g] || {}, { status: 'neg', page: 0 }); ERP.goStock(g); },
    render() { const rows = ERP.inv.rows(); const a = rows.filter(s => s.negative && ERP.inv.groupOf(s) === 'mat').length, b = rows.filter(s => ERP.inv.floorZero(s)).length;
      return ERP.kpi(L('마이너스 재고', 'Tồn âm'), F.n(a), L('품목', 'mã'), a ? 'bad' : 'ok', L('원부자재 ', 'NVL ') + a, L('현장 재고: 0 으로 보임 ', 'Hiện trường: hiện 0 ') + b); } });
  reg('kpi_susp', { ko: '이동 누락 의심', vi: 'Nghi thiếu phiếu chuyển', dko: '창고 +, 공장 − (또는 반대)인 품목', dvi: 'Kho + / Xưởng − (hoặc ngược lại)', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goStock('check'),
    render() { const n = ERP.inv.rows().filter(s => s.susp).length; return ERP.kpi(L('이동 누락 의심', 'Nghi thiếu phiếu chuyển'), F.n(n), L('품목', 'mã'), n ? 'warn' : 'ok', n ? L('자료 점검에서 정리', 'Xử lý ở Kiểm tra') : L('없음', 'Không có'), L('한쪽 +, 다른 쪽 −', 'Một bên +, bên kia −')); } });
  reg('kpi_post', { ko: '생산 반영 (재고)', vi: 'Cập nhật SX vào tồn', dko: '생산일보 → 재고 입고 · 부품 차감 건수와 해결할 항목', dvi: 'Số dòng nhập · trừ linh kiện từ báo cáo SX', cat: 'kpi', w: 1, sizes: [1, 2],
    go: () => () => ERP.goStock('post'),
    render() { const pp = ERP.inv.prodPost(); const d = pp.diag; const issues = d.notItem.size + d.noBom.size + d.missingPart.size + d.rawUnmatched.size + d.noConv.size;
      return ERP.kpi(L('생산 반영 (재고)', 'Cập nhật SX vào tồn'), F.n(d.prod), L('건 입고', 'dòng nhập'), issues ? 'warn' : 'ok', issues ? L('해결할 항목 ' + issues, 'Cần xử lý ' + issues) : L('정상', 'Tốt'), L('부품·원료 차감 ', 'Trừ linh kiện ') + F.n(d.use) + L('건', ' dòng')); } });

  // ===== production
  // 1.18.4 (사용자 2026-12-24 "공정별 실적을 월평균수량으로 … 오늘 23일이면 21입력까지해서 평균으로 … 자료입력이 늦게되니까"): 그 달 1일 ~ 오늘 − 2일 의 하루 평균.
  //   나누는 수 = 그 공정의 일보가 있는 날 수 (쉬는 날 · 아직 안 들어온 날은 세지 않음). 기준일을 그보다 앞으로 고르면 기준일까지. 달 첫 이틀은 지난달 평균
  ERP.procAvgRange = (ref, today) => { const cap = F.addDays(today || F.today(), -2); const lim = ref < cap ? ref : cap; const last = C.latestProdDate(lim); const to = last <= lim && last.slice(0, 7) < lim.slice(0, 7) ? last : lim; return { from: to.slice(0, 8) + '01', to }; };
  /** 하루 평균 { days, val (공정 단위), mach (하루 평균 가동 설비) } */
  ERP.procAvg = (p, from, to) => { const by = new Map(); C.rowsBetween(from, to, p.id).forEach(r => { let a = by.get(r.date); if (!a) by.set(r.date, a = []); a.push(r); }); let v = 0, m = 0, n = 0, mn = 0;   // 설비 = 설비 번호가 적힌 날만 (예전 이력은 번호가 없음)
    by.forEach(rows => { const a = C.agg(rows), x = valOf(p, a); if (!(x > 0)) return; n++; v += x; if (a.machines.size) { mn++; m += a.machines.size; } }); return { days: n, val: n ? v / n : 0, mach: mn ? m / mn : 0 }; };
  reg('procs', { ko: '공정별 실적 (월평균)', vi: 'Kết quả theo công đoạn (TB tháng)', dko: '공정마다 이번 달 하루 평균 생산량 (1일 ~ 2일 전, 일보가 있는 날만) · 지난달 평균 대비 · 설비 (하루 평균 가동 / 전체)', dvi: 'Sản lượng TB/ngày trong tháng (đến 2 ngày trước, chỉ ngày có báo cáo) · so với tháng trước · máy chạy / tổng', cat: 'prod', w: 4, sizes: [2, 3, 4],
    render(ctx) {
      const g = ERP.procAvgRange(ctx.ref, ctx.today), lm = lastMonth(g.to);
      return box(L('공정별 실적 · 하루 평균 · ', 'Kết quả theo công đoạn · TB/ngày · ') + g.from + ' ~ ' + g.to.slice(5), null, h('div', { class: 'cards6' }, ERP.dashProcs().map(p => {
        const a = ERP.procAvg(p, g.from, g.to), b = ERP.procAvg(p, lm.from, lm.to); const run = Math.round(a.mach), tot = Math.max(ctx.machTotal(p.id), run);
        return h('div', { class: 'card stage', style: { borderTop: '3px solid ' + p.color } },
          h('div', { class: 't' }, h('b', L(p.ko, p.vi)), ERP.chip(a.days ? 'ok' : 'neutral', a.days ? L('입력 ' + a.days + '일', a.days + ' ngày có BC') : L('기록 없음', 'Chưa có'))),
          h('div', { class: 'kpi-val' }, h('span', { class: 'v' }, F.n(Math.round(a.val))), h('span', { class: 'u' }, unitOf(p) + L(' / 일', ' / ngày'))),
          ERP.bar(b.val ? Math.min(100, a.val / b.val * 100) : 0, a.days ? 'ok' : 'neutral'),
          h('dl', h('dt', L('지난달 평균 대비', 'So với TB tháng trước')), h('dd', { title: b.days ? lm.ym + ': ' + F.n(Math.round(b.val)) + ' ' + unitOf(p) : '' }, a.days && b.val ? F.n(a.val / b.val * 100, 0) + '%' : '–'),
            h('dt', L('설비 (평균 가동 / 전체)', 'Máy (chạy TB / tổng)')), h('dd', h('b', { style: { color: run ? '#0E7A5F' : '' } }, F.n(run)), ' / ', h('b', F.n(tot)), L(' 대', ' máy'))));
      })));
    } });
  // 1.13.8 (사용자 2026-10-26): "품목군을 내가 원하는거만 중복선택할수있게 … 현장재고처럼" — 일별 · 월별 조립 생산량 위젯도 ⚙ 에서 품목군 여러 개 (조립 재고 위젯과 같은 체크, 비면 전체)
  // 1.13.14 (사용자 2026-10-28 "공정별 선택은 전부 선택해서 볼수있게"): ⚙ 공정도 여러 개 (체크, 비면 모든 공정) — 예전 설정의 공정 하나 (글자) 도 그대로 읽음, 순서는 공정 설정 순
  const procsOfW = (o) => { const v = o && o.proc !== undefined ? o.proc : 'ASM'; const a = Array.isArray(v) ? v.map(String) : (v ? [String(v)] : []); return ERP.PROC.map(p => p.id).filter(id => a.includes(id)); };
  const pnames = (procs, lang) => procs.map(id => procById(id)[lang]).join(' · ');
  const procOpt = { k: 'proc', ko: '공정 (기본 조립)', vi: 'Công đoạn (mặc định lắp ráp)', multi: true, options: procOpts };
  const divOpt = { k: 'divs', ko: '품목군', vi: 'Nhóm', multi: true, options: (v, keep) => C.prodDivs(procsOfW(v || {}), keep) };
  const divPass = (o) => { const sel = Array.isArray(o && o.divs) ? o.divs.map(String) : []; return (r) => !sel.length || sel.includes(C.divKey(r)); };
  reg('asm_daily', { ko: '일별 조립 생산량 (월)', vi: 'Sản lượng lắp ráp theo ngày (tháng)', dko: '한 달 동안 날짜별 · 품목군별 조립 양품 수량(pcs). ‹ › 로 달 이동, 표/차트 전환, ⚙ 에서 공정 · 품목군', dvi: 'Sản lượng lắp ráp theo ngày · nhóm hàng trong tháng · ⚙ chọn công đoạn · nhóm', cat: 'prod', w: 4, sizes: [2, 3, 4], multi: true, defaults: { proc: 'ASM', view: 'table' },
    opts: [procOpt, divOpt],
    render(ctx, inst) {
      const o = inst.o || {}; const procs = procsOfW(o); const p = procs.length === 1 ? procById(procs[0]) : null; const view = o.view || 'table';
      const S = wstate(inst.k, { month: ctx.ref.slice(0, 7) }); const mm = S.month;
      const from = mm + '-01', to = F.addDays(addM(mm, 1) + '-01', -1); const rows = C.rowsBetween(from, to, procs).filter(divPass(o));
      const canon = new Map(); const keyOf = (d) => { const raw = String(d || '').trim(); const k = raw.toLowerCase() || '–'; if (!canon.has(k)) canon.set(k, raw || L('(품목군 없음)', '(không nhóm)')); return k; };
      const cell = {}, tot = {}, dayTot = {}; let grand = 0;
      rows.forEach(r => { const k = keyOf(r.division); const q = p && (p.id === 'PCK' || p.unit === 'set') ? C.num(r.ok_qty) : C.qty(r); const d = +String(r.date).slice(8, 10); (cell[k] = cell[k] || {})[d] = (cell[k][d] || 0) + q; tot[k] = (tot[k] || 0) + q; dayTot[d] = (dayTot[d] || 0) + q; grand += q; });
      const lastDay = +to.slice(8, 10); const dataDays = Object.keys(dayTot).map(Number); const endDay = mm === ctx.ref.slice(0, 7) ? Math.max(+ctx.ref.slice(8, 10), dataDays.length ? Math.max.apply(null, dataDays) : 0) : lastDay;
      const days = []; for (let d = 1; d <= Math.min(endDay, lastDay); d++) days.push(d);
      const divs = Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
      const u = p ? unitOf(p) : 'pcs'; const active = dataDays.length;
      const dow = (d) => new Date(mm + '-' + String(d).padStart(2, '0') + 'T00:00:00').getDay();
      const right = [nav(mm, () => { S.month = addM(S.month, -1); ERP.render(); }, () => { S.month = addM(S.month, 1); ERP.render(); }),
        seg([['table', L('표', 'Bảng')], ['chart', L('차트', 'Biểu đồ')]], view, (v) => { setOpt(inst.k, { view: v }); })];
      let body;
      if (!rows.length) body = h('div', { class: 'empty' }, L(mm + ' 에 입력된 ' + (p ? p.ko + ' ' : '') + '일보가 없습니다.', 'Không có báo cáo ' + (p ? p.vi + ' ' : '') + 'trong ' + mm + '.'));
      else if (view === 'chart') body = ERP.chart({ type: 'bar', data: { labels: days.map(String), datasets: divs.map((k, i) => ({ label: canon.get(k), data: days.map(d => (cell[k] && cell[k][d]) || 0), backgroundColor: ERP.palette[i % ERP.palette.length], stack: 's' })) }, options: { scales: { x: { stacked: true, ticks: { maxRotation: 0 } }, y: { stacked: true, ticks: { callback: short } } } } }, true);
      else body = h('div', { class: 'tbl-wrap dtw' }, h('table', { class: 'tbl dt' },
        h('thead', h('tr', h('th', L('품목군', 'Nhóm')), h('th', { class: 'num' }, L('월 합계', 'Tổng tháng')), days.map(d => h('th', { class: 'num' + (dow(d) === 0 ? ' sun' : '') }, String(d), h('small', F.dow(mm + '-' + String(d).padStart(2, '0'))))))),
        h('tbody', divs.map(k => h('tr', h('td', h('b', canon.get(k))), h('td', { class: 'num' }, h('b', F.n(tot[k]))), days.map(d => h('td', { class: 'num' + (dow(d) === 0 ? ' sun' : '') }, cell[k] && cell[k][d] ? F.n(cell[k][d]) : h('span', { class: 'muted' }, '·'))))),
          h('tr', { class: 'tot' }, h('td', L('일 합계', 'Tổng ngày')), h('td', { class: 'num' }, F.n(grand)), days.map(d => h('td', { class: 'num' + (dow(d) === 0 ? ' sun' : '') }, dayTot[d] ? F.n(dayTot[d]) : '·'))))));
      return box((p ? L('일별 ' + p.ko + ' 생산량 · ', 'Sản lượng ' + p.vi + ' theo ngày · ') : L('일별 생산량' + (procs.length ? ' (' + pnames(procs, 'ko') + ')' : '') + ' · ', 'Sản lượng theo ngày' + (procs.length ? ' (' + pnames(procs, 'vi') + ')' : '') + ' · ')) + mm, right, body,
        h('p', { class: 'help', style: { margin: '8px 0 0' } }, L('월 합계 ', 'Tổng tháng ') + F.n(grand) + ' ' + u + ' · ' + L('입력된 날 ', 'Số ngày có dữ liệu ') + active + L('일 · 일 평균 ', ' · TB/ngày ') + F.n(active ? grand / active : 0) + ' ' + u + ' · ' + L('생산일보 양품 기준', 'theo SL đạt của báo cáo')));
    } });
  /** 1.10.1: 한 해의 달별 · 품목군별 생산량 (양품, 포장 · 세트 공정은 세트) — 종합 현황 '월별 조립 생산량' · 휴대폰 요약. 1.13.8: divs = 고른 품목군만 (위젯 ⚙, 비면 전체) */
  ERP.prodByMonth = function (p, year, divs) {
    // 1.13.14: p = 공정 (하나 — 휴대폰 요약) 또는 공정 열쇠 배열 (위젯 ⚙ 여러 개, 비면 모든 공정). 공정 하나가 세트 공정이면 세트, 아니면 pcs 환산
    const procs = Array.isArray(p) ? p : [p.id]; const one = procs.length === 1 ? procById(procs[0]) : null;
    const rows = C.rowsBetween(year + '-01-01', year + '-12-31', procs).filter(divPass({ divs }));
    const canon = new Map(); const keyOf = (d) => { const raw = String(d || '').trim(); const k = raw.toLowerCase() || '–'; if (!canon.has(k)) canon.set(k, raw || L('(품목군 없음)', '(không nhóm)')); return k; };
    const cell = {}, tot = {}, mTot = new Array(12).fill(0), days = new Array(12).fill(0).map(() => new Set()); let grand = 0;
    rows.forEach(r => { const mi = +String(r.date).slice(5, 7) - 1; if (!(mi >= 0 && mi < 12)) return; const k = keyOf(r.division); const q = one && (one.id === 'PCK' || one.unit === 'set') ? C.num(r.ok_qty) : C.qty(r);
      (cell[k] = cell[k] || new Array(12).fill(0))[mi] += q; tot[k] = (tot[k] || 0) + q; mTot[mi] += q; grand += q; days[mi].add(r.date); });
    return { divs: Object.keys(tot).sort((a, b) => tot[b] - tot[a]).map(k => ({ k, label: canon.get(k), m: cell[k], t: tot[k] })), mTot, grand, days: days.map(s => s.size) };
  };
  /** 1.10.1: 한 달의 날짜별 · 품목군별 생산량 (일별 조립 생산량 위젯과 같은 계산) — 휴대폰 요약 */
  ERP.prodByDay = function (p, ym) {
    const to = F.addDays(addM(ym, 1) + '-01', -1); const rows = C.rowsBetween(ym + '-01', to, p.id);
    const canon = new Map(); const keyOf = (d) => { const raw = String(d || '').trim(); const k = raw.toLowerCase() || '–'; if (!canon.has(k)) canon.set(k, raw || L('(품목군 없음)', '(không nhóm)')); return k; };
    const cell = {}, tot = {}, dTot = {}; let grand = 0;
    rows.forEach(r => { const k = keyOf(r.division); const q = (p.id === 'PCK' || p.unit === 'set') ? C.num(r.ok_qty) : C.qty(r); (cell[k] = cell[k] || {})[r.date] = (cell[k][r.date] || 0) + q; tot[k] = (tot[k] || 0) + q; dTot[r.date] = (dTot[r.date] || 0) + q; grand += q; });
    const days = Object.keys(dTot).sort();
    return { days, divs: Object.keys(tot).sort((a, b) => tot[b] - tot[a]).map(k => ({ k, label: canon.get(k), vals: days.map(d => cell[k][d] || 0), t: tot[k] })), dTot: days.map(d => dTot[d]), grand };
  };
  // 1.10.1: 월별 조립 생산량 (일별 조립 생산량과 짝) — 품목군 × 1~12월, ‹ › 로 연도, 표/차트
  reg('asm_monthly', { ko: '월별 조립 생산량 (연)', vi: 'Sản lượng lắp ráp theo tháng (năm)', dko: '한 해 동안 달별 · 품목군별 조립 양품 수량(pcs). ‹ › 로 연도 이동, 표/차트 전환, ⚙ 에서 공정 · 품목군', dvi: 'Sản lượng lắp ráp theo tháng · nhóm hàng trong năm · ⚙ chọn công đoạn · nhóm', cat: 'prod', w: 4, sizes: [2, 3, 4], multi: true, defaults: { proc: 'ASM', view: 'table' },
    opts: [procOpt, divOpt],
    render(ctx, inst) {
      const o = inst.o || {}; const procs = procsOfW(o); const p = procs.length === 1 ? procById(procs[0]) : null; const view = o.view || 'table';
      const S = wstate(inst.k, { year: +ctx.ref.slice(0, 4) }); const y = S.year;
      const d = ERP.prodByMonth(procs, y, o.divs); const u = p ? unitOf(p) : 'pcs'; const mLabel = (i) => L((i + 1) + '월', 'T' + (i + 1));
      const right = [nav(String(y), () => { S.year--; ERP.render(); }, () => { S.year++; ERP.render(); }),
        seg([['table', L('표', 'Bảng')], ['chart', L('차트', 'Biểu đồ')]], view, (v) => { setOpt(inst.k, { view: v }); })];
      let body;
      if (!d.divs.length) body = h('div', { class: 'empty' }, L(y + '년에 입력된 ' + (p ? p.ko + ' ' : '') + '일보가 없습니다.', 'Không có báo cáo ' + (p ? p.vi + ' ' : '') + 'năm ' + y + '.'));
      else if (view === 'chart') body = ERP.chart({ type: 'bar', data: { labels: d.mTot.map((x, i) => mLabel(i)), datasets: d.divs.map((r, i) => ({ label: r.label, data: r.m, backgroundColor: ERP.palette[i % ERP.palette.length], stack: 's' })) }, options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: short } } } } }, true);
      else body = h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl dt' },
        h('thead', h('tr', h('th', L('품목군 \\ 월', 'Nhóm \\ tháng')), h('th', { class: 'num' }, y + L(' 합계', ' tổng')), d.mTot.map((x, i) => h('th', { class: 'num' }, mLabel(i))))),
        h('tbody', d.divs.map(r => h('tr', h('td', h('b', r.label)), h('td', { class: 'num' }, h('b', F.n(r.t))), r.m.map(v => h('td', { class: 'num' }, v ? F.n(v) : h('span', { class: 'muted' }, '·'))))),
          h('tr', { class: 'tot' }, h('td', L('월 합계', 'Tổng tháng')), h('td', { class: 'num' }, F.n(d.grand)), d.mTot.map(v => h('td', { class: 'num' }, v ? F.n(v) : '·'))))));
      const act = d.mTot.filter(v => v > 0).length;
      return box((p ? L('월별 ' + p.ko + ' 생산량 · ', 'Sản lượng ' + p.vi + ' theo tháng · ') : L('월별 생산량' + (procs.length ? ' (' + pnames(procs, 'ko') + ')' : '') + ' · ', 'Sản lượng theo tháng' + (procs.length ? ' (' + pnames(procs, 'vi') + ')' : '') + ' · ')) + y, right, body,
        h('p', { class: 'help', style: { margin: '8px 0 0' } }, y + L('년 합계 ', ' tổng ') + F.n(d.grand) + ' ' + u + ' · ' + L('입력된 달 ', 'Số tháng có dữ liệu ') + act + L('개 · 월 평균 ', ' · TB/tháng ') + F.n(act ? d.grand / act : 0) + ' ' + u + ' · ' + L('생산일보 양품 기준', 'theo SL đạt của báo cáo')));
    } });
  // 1.13.15 (사용자 2026-10-28 "ps/pp/hdpe/ldpe 일별 월별 년별 사용량만 따로 표시준다" — 생산 관리 + 종합 현황): 생산 관리 '원재료 사용량' 탭과 같은 표, 일별 (기준일의 달) · 월별 · 년별
  reg('raw_use', { ko: '원재료 사용량', vi: 'NL sử dụng', dko: 'PS · PP · HDPE (사출 일보의 중량) · LDPE (심 생산수량 × BOM) 사용량 (kg) — 일별 · 월별 · 년별', dvi: 'PS · PP · HDPE · LDPE (kg) theo ngày · tháng · năm', cat: 'prod', w: 4, sizes: [2, 3, 4], multi: true, defaults: { view: 'day' },
    render(ctx, inst) {
      const o = inst.o || {}; const view = o.view || 'day';
      const S = wstate(inst.k, { month: ctx.ref.slice(0, 7), year: ctx.ref.slice(0, 4) }); const ref = view === 'day' ? S.month : S.year; const t = C.rawTable(view, ref);
      const right = [view === 'year' ? null : nav(ref, () => { if (view === 'day') S.month = addM(S.month, -1); else S.year = String(+S.year - 1); ERP.render(); }, () => { if (view === 'day') S.month = addM(S.month, 1); else S.year = String(+S.year + 1); ERP.render(); }),
        seg(ERP.rawViews(), view, (v) => { setOpt(inst.k, { view: v }); })];
      return box(L('원재료 사용량 (kg) · ', 'NL sử dụng (kg) · ') + (view === 'year' ? L('연도별', 'theo năm') : ref), right,
        t.grand ? ERP.rawTableEl(t, view, ref) : h('div', { class: 'empty' }, L('이 기간에 원료 사용량이 없습니다', 'Không có NL sử dụng trong kỳ này')), ERP.rawMissEl(t));
    } });
  reg('trend30', { ko: '공정별 생산 추이 (30일)', vi: 'Xu hướng sản lượng (30 ngày)', dko: '최근 30일 공정별 일 생산량 (pcs 환산) 선 그래프', dvi: 'Biểu đồ 30 ngày theo công đoạn', cat: 'prod', w: 2, sizes: [2, 3, 4],
    render(ctx) { const ds = C.dailySeries(F.addDays(ctx.ref, -29), ctx.ref);
      return box(L('공정별 생산 추이 (최근 30일, pcs 환산)', 'Sản lượng 30 ngày (quy đổi pcs)'), null, ERP.chart({ type: 'line', data: { labels: ds.days.map(d => F.md(d)), datasets: ERP.PROC.map(p => ({ label: L(p.ko, p.vi), data: ds.series[p.id], borderColor: p.color, backgroundColor: p.color, borderWidth: 1.8, pointRadius: 0, tension: .25 })) }, options: { scales: { y: { ticks: { callback: short } }, x: { ticks: { maxTicksLimit: 10 } } } } }, true)); } });
  reg('input7', { ko: '일보 입력 현황 (7일)', vi: 'Tình hình nhập báo cáo (7 ngày)', dko: '최근 7일 공정별로 일보가 들어왔는지', dvi: 'Báo cáo đã nhập 7 ngày gần nhất', cat: 'prod', w: 2, sizes: [2, 3, 4],
    render(ctx) { const days7 = []; for (let i = 6; i >= 0; i--) days7.push(F.addDays(ctx.ref, -i));
      return box(L('일보 입력 현황 (최근 7일)', 'Tình hình nhập báo cáo (7 ngày)'), h('a', { href: '#/production' }, L('일보 입력 →', 'Nhập báo cáo →')),
        ERP.simpleTable([{ label: L('공정', 'Công đoạn'), render: p => h('b', { style: { color: p.color } }, L(p.ko, p.vi)) }].concat(days7.map(d => ({ label: F.md(d) + ' ' + F.dow(d), num: 1, render: p => { const n = (ctx.ix.byDate.get(d) || []).filter(r => r.process === p.id).length; return n ? ERP.chip('ok', n + L('건', '')) : h('span', { class: 'muted' }, '–'); } }))), ERP.PROC, {}),
        h('p', { class: 'help' }, L('숫자 = 그날 입력된 일보 행 수. "–" 는 아직 입력·업로드되지 않은 날입니다.', 'Số = số dòng báo cáo trong ngày. "–" là chưa nhập/tải.'))); } });

  // ===== orders
  /** 품목군 chips (multi-select, shared with the orders screen) */
  ERP.kindChips = function (onChange) {
    const kinds = C.poKinds(); const shown = new Set(C.poKindsShown()); const all = kinds.every(k => shown.has(k));
    return h('div', { class: 'kchips', role: 'group', 'aria-label': L('보고 싶은 품목군', 'Nhóm hàng muốn xem') },
      h('button', { type: 'button', class: 'kc all' + (all ? ' on' : ''), onclick: (e) => { e.stopPropagation(); C.setPoKindsShown(all ? [] : kinds); onChange(); } }, all ? L('✓ 전체', '✓ Tất cả') : L('전체 선택', 'Chọn tất cả')),
      kinds.map(k => h('button', { type: 'button', class: 'kc' + (shown.has(k) ? ' on' : ''), 'aria-pressed': shown.has(k) ? 'true' : 'false', onclick: (e) => { e.stopPropagation(); const s = new Set(shown); if (s.has(k)) s.delete(k); else s.add(k); C.setPoKindsShown(Array.from(s)); onChange(); } }, k)));
  };
  reg('po_monthly', { ko: '월별 수주량 (Checking 기준, pcs)', vi: 'Đơn hàng theo tháng (Checking, pcs)', dko: 'Checking(납기) 일 기준 월별 · 품목군별 수주 pcs. 연도 이동, 차트/표, 품목군 골라 보기', dvi: 'PCS theo tháng (ngày Checking) · nhóm hàng', cat: 'order', w: 2, sizes: [2, 3, 4], defaults: { view: 'chart' },
    render(ctx, inst) {
      const o = inst.o || {}; const view = o.view || 'chart'; const S = wstate(inst.k, { year: +ctx.ref.slice(0, 4) });
      const m = C.monthlyPO('due'); const kinds = C.poKindsShown(); const months = []; for (let i = 1; i <= 12; i++) months.push(S.year + '-' + String(i).padStart(2, '0'));
      const rows = kinds.map(k => { const r = { k, m: months.map(ym => (m[ym] && m[ym][k]) || 0) }; r.t = r.m.reduce((a, b) => a + b, 0); return r; }).filter(r => r.t > 0);
      const colTot = months.map((ym, i) => rows.reduce((a, r) => a + r.m[i], 0)); const grand = colTot.reduce((a, b) => a + b, 0);
      const right = [nav(String(S.year), () => { S.year--; ERP.render(); }, () => { S.year++; ERP.render(); }), seg([['chart', L('차트', 'Biểu đồ')], ['table', L('표', 'Bảng')]], view, (v) => setOpt(inst.k, { view: v }))];
      let body;
      if (!rows.length) body = h('div', { class: 'empty' }, L(S.year + '년 수주가 없습니다 (고른 품목군 기준).', 'Không có đơn hàng năm ' + S.year + '.'));
      else if (view === 'table') body = h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl dt' },
        h('thead', h('tr', h('th', L('품목군 \\ 월', 'Nhóm \\ tháng')), months.map((x, i) => h('th', { class: 'num' }, L((i + 1) + '월', 'T' + (i + 1)))), h('th', { class: 'num' }, S.year + L(' 합계', ' tổng')))),
        h('tbody', rows.map(r => h('tr', h('td', h('b', r.k)), r.m.map(v => h('td', { class: 'num' }, v ? F.n(v) : h('span', { class: 'muted' }, '0'))), h('td', { class: 'num' }, h('b', F.n(r.t))))),
          h('tr', { class: 'tot' }, h('td', L('합계', 'Tổng')), colTot.map(v => h('td', { class: 'num' }, F.n(v))), h('td', { class: 'num' }, F.n(grand))))));
      else body = ERP.chart({ type: 'bar', data: { labels: months.map((x, i) => L((i + 1) + '월', 'T' + (i + 1))), datasets: rows.map((r, i) => ({ label: r.k, data: r.m, backgroundColor: ERP.palette[i % ERP.palette.length] })) }, options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: short } } } } }, true);
      return box(L('월별 수주량 · Checking 기준 · ', 'Đơn hàng theo tháng · Checking · ') + S.year, right, ERP.kindChips(() => ERP.render()), body,
        h('p', { class: 'help', style: { margin: '8px 0 0' } }, L('Checking(납기) 일이 속한 달의 수주 pcs 합계 · ' + S.year + '년 ', 'Tổng pcs theo tháng của ngày Checking · năm ' + S.year + ': ') + F.n(grand) + ' pcs'));
    } });
  reg('due_list', { ko: '납기 임박 수주', vi: 'PO sắp đến hạn', dko: '납기가 가까운(또는 30일 이내 지난) 진행 중 PO 8건', dvi: '8 PO gần hạn nhất', cat: 'order', w: 2, sizes: [2, 3, 4],
    render(ctx) { const list = ctx.open.filter(o => o.p.due).sort((a, b) => a.p.due.localeCompare(b.p.due)).filter(o => o.dday >= -30).slice(0, 8).sort(C.byDueDesc);   // 1.13.12: 가까운 8건을 늦은 납기부터
      return box(L('납기 임박 수주', 'PO sắp đến hạn'), h('a', { href: '#/orders' }, L('전체 보기 →', 'Xem tất cả →')),
        h('div', { class: 'list' }, list.length ? list.map(o => h('div', h('div', h('b', o.p.po_no), h('div', { class: 'sub' }, [o.p.customer, o.p.item_no, C.kindName(o.p)].filter(Boolean).join(' · '))),
          h('div', { class: 'right' }, h('div', F.n(o.packed) + ' / ' + F.n(o.sets) + ' set'), h('div', { class: 'sub' }, F.d(o.p.due)), ERP.ddayChip(o.dday, o.st)))) : h('div', { class: 'empty' }, L('납기 임박 수주가 없습니다', 'Không có PO sắp đến hạn')))); } });

  // ===== stock
  reg('low_list', { ko: '안전재고 미달 자재', vi: 'NVL dưới tồn an toàn', dko: '안전재고 대비 가장 부족한 8품목', dvi: '8 mã thiếu nhiều nhất', cat: 'stock', w: 2, sizes: [2, 3, 4],
    render(ctx) { const list = ctx.low.slice().sort((a, b) => (a.bal / (a.safety || 1)) - (b.bal / (b.safety || 1))).slice(0, 8);
      return box(L('안전재고 미달 자재', 'NVL dưới mức tồn an toàn'), h('a', { href: '#/materials', onclick: (e) => { e.preventDefault(); ERP.goStock('reorder'); } }, L('발주 보기 →', 'Xem đặt hàng →')),
        h('div', { class: 'list' }, list.length ? list.map(s => { const neg = s.status === 'neg' && !ERP.inv.isFloorRow(s);   // 1.15.6: 현장 재고는 0 으로 보이고 '미달'
          return h('div', h('div', h('b', s.code), h('div', { class: 'sub' }, s.name)),
            h('div', { class: 'right' }, h('div', F.n(ERP.inv.showQty(s, s.bal), 1) + ' ' + s.prim + ' / ' + F.n(s.safety)), ERP.chip(neg ? 'bad' : 'warn', neg ? L('마이너스', 'Âm') : L('미달', 'Thiếu')))); }) : h('div', { class: 'empty' }, L('모든 자재가 안전재고 이상입니다', 'Tất cả NVL đạt mức an toàn')))); } });
  reg('flow', { ko: '재고 · 공정 흐름', vi: 'Tồn kho · dòng chảy sản xuất', dko: '자재 → 부품 → 조립 → 포장 단계별 재고 품목 수 (누르면 해당 재고 메뉴)', dvi: 'Số mã có tồn theo từng công đoạn', cat: 'stock', w: 2, sizes: [2, 3, 4],
    render() {
      const INV = ERP.inv; const rowsS = INV.rows(); const by = new Map(INV.stageSummary(rowsS).map(x => [x.stage, x]));
      // 1.15.6: 현장 재고는 0 아래면 0 으로 보인다 — 마이너스 = 원부자재만, 현장 단계에는 −숫자 표시 없음 (0 으로 보이는 수는 따로)
      //   (Codex 검토) 마이너스 = 원부자재 (groupOf 'mat') 만 — 종합 현황 '마이너스 재고' · 휴대폰과 같게. 현장 단계의 재고 있는 품목 = 보이는 재고가 0 보다 큰 품목 (현장 재고 화면과 같게)
      const E = 1e-9; const neg = rowsS.filter(x => x.negative && INV.groupOf(x) === 'mat').length, fz = rowsS.filter(x => INV.floorZero(x)).length, susp = rowsS.filter(x => x.susp).length;
      const fStock = new Map(); rowsS.forEach(x => { if (INV.isFloorRow(x) && (x.bal > E || x.by.WH > E || x.by.FAC > E)) fStock.set(x.stage, (fStock.get(x.stage) || 0) + 1); });
      const flow = h('div', { class: 'flow' }, INV.STAGES.map((sg, i) => { const o = by.get(sg.code) || { items: 0, withStock: 0, negative: 0 }; const isFl = INV.FLOOR_STAGES.includes(sg.code); const showNeg = o.negative && !isFl; const ws = isFl ? (fStock.get(sg.code) || 0) : o.withStock; return [i && ['WIP00', 'WIP55', 'SG'].includes(sg.code) ? h('span', { class: 'arrow' }, '›') : null,
        h('button', { type: 'button', class: 'st', style: { flexBasis: '104px', minHeight: '84px' }, onclick: () => ERP.openStock(sg.code) },
          h('b', { style: { fontSize: '12px' }, title: INV.stageName(sg.code) }, INV.labelShort('stage', sg.code)), INV.isGuessed('stage', sg.code) ? null : h('code', INV.stageCodeShow(sg.code)), h('div', { class: 'n', style: { fontSize: '16px' } }, F.n(ws), h('small', ' / ' + F.n(o.items))), h('div', { class: 'fl' }, showNeg ? h('span', { style: { background: '#FBE6E4', color: '#9F1F18' } }, '−' + o.negative) : null))]; }));
      return box(L('재고 · 공정 흐름', 'Tồn kho · dòng chảy sản xuất'), h('a', { href: '#/floor' }, L('현장 재고 →', 'Tồn hiện trường →')), flow,
        h('div', { class: 'toolbar', style: { margin: '8px 0 0' } }, ERP.chip(neg ? 'bad' : 'ok', L('마이너스 ', 'Âm ') + F.n(neg)), fz ? ERP.chip('neutral', L('현장 0 으로 보임 ', 'Hiện trường hiện 0: ') + F.n(fz)) : null, ERP.chip(susp ? 'warn' : 'ok', L('이동 누락 의심 ', 'Nghi thiếu phiếu chuyển ') + F.n(susp)), h('span', { class: 'muted' }, L('숫자 = 재고 있는 품목 / 전체', 'Số = mã có tồn / tổng'))));
    } });
  reg('floor_post', { ko: '현장 재고 반영 (7일)', vi: 'Cập nhật tồn hiện trường (7 ngày)', dko: '최근 7일 공정별 생산 입고 수량 · 부품 차감 건수 · 해결할 항목', dvi: 'Nhập SX · trừ linh kiện 7 ngày', cat: 'stock', w: 2, sizes: [2, 3, 4],
    render(ctx) {
      const pp = ERP.inv.prodPost(); const d = pp.diag; const days7 = []; for (let i = 6; i >= 0; i--) days7.push(F.addDays(ctx.ref, -i));
      const cell = {}; pp.rows.forEach(t => { if (days7.indexOf(t.date) < 0) return; const k = t.proc + '|' + t.date; const o = cell[k] = cell[k] || { in: 0, use: 0 }; if (t.kind === 'PROD') o.in++; else o.use++; });
      const issues = d.notItem.size + d.noBom.size + d.missingPart.size + d.rawUnmatched.size + d.noConv.size;
      return box(L('현장 재고 반영 (최근 7일)', 'Cập nhật tồn hiện trường (7 ngày)'), h('a', { href: '#/floor', onclick: (e) => { e.preventDefault(); ERP.goStock('post'); } }, L('생산 반영 →', 'Cập nhật SX →')),
        ERP.simpleTable([{ label: L('공정', 'Công đoạn'), render: p => h('b', { style: { color: p.color } }, L(p.ko, p.vi)) }].concat(days7.map(dd => ({ label: F.md(dd), num: 1, render: p => { const o = cell[p.id + '|' + dd]; return o ? h('span', { title: L('입고 ', 'Nhập ') + o.in + L(' · 차감 ', ' · trừ ') + o.use }, ERP.chip('ok', '+' + o.in), o.use ? ' ' : '', o.use ? ERP.chip('warn', '−' + o.use) : '') : h('span', { class: 'muted' }, '–'); } }))), ERP.PROC, {}),
        h('p', { class: 'help' }, L('+ = 생산 입고 건수, − = 현장 부품 차감 건수 (원부자재 제외) · 기준일 ', '+ = số dòng nhập, − = số dòng trừ linh kiện (không trừ NVL) · ngày chốt ') + (d.open || '–') + (issues ? L(' · 해결할 항목 ' + issues + '종', ' · cần xử lý ' + issues) : ''))); } });
  // 1.12.2 (사용자 2026-10-22, 현장 재고 위 '조립 재고' 표 캡처와 함께): "종합 현황에 이거 추가할수있게 해줘"
  // — 현장 재고 피벗 표와 같은 계산 · 모양 (ERP.pivot). 기본 배치에는 넣지 않고 "+ 위젯 추가" 에서 고른다 (여러 개, ⚙ 공정 · 품목군 · 행 · 열)
  // 1.13.6 (사용자 2026-10-26): "종합현황의 조립재고 품목군을 중복선택해서 표시하고 싶은거만 표시하게 해줘 너 맘대로하지말고 제발"
  // — ⚙ 품목군을 여러 개 고르면 고른 품목군만 표에 (합계도 그 품목군만). 안 고르면 (전체) 예전처럼 모두. 제목은 그대로
  // 1.15.0 (20차, 사용자 "사출현장재고따로 리필성형 현장재고 따로 조립현장재고 따로 포장 현장재고 따로"): 공정 하나만 고른다 ('모든 공정' 없음 — 공정끼리 더하지 않음).
  //   예전에 '모든 공정' · '기타' 로 둔 위젯은 공정 카드 묶음으로 보인다. 줄 = 품목군까지 · 품목까지 (예전 행 · 열 설정은 읽지 않음)
  reg('floor_stock', { ko: '현장 재고 (공정별 현재 재고)', vi: 'Tồn hiện trường (theo công đoạn)', dko: '공정별 현재 재고. 조립은 포장 전 반제품만 (기본). ⚙ 에서 공정 · 품목군 · 줄을 고르고, 공정마다 하나씩 넣을 수 있습니다', dvi: 'Tồn hiện tại theo công đoạn. Lắp ráp: chỉ bán thành phẩm chưa đóng gói (mặc định). ⚙ chọn công đoạn · nhóm · hàng', cat: 'stock', w: 1, sizes: [1, 2, 3, 4], multi: true,
    defaults: { proc: 'ASM', rows: 'std' },
    opts: [{ k: 'proc', ko: '공정 (기본 조립)', vi: 'Công đoạn (mặc định lắp ráp)', options: () => ERP.pivot.PROC_OPTS() },
      { k: 'divs', ko: '품목군', vi: 'Nhóm', multi: true, options: (v, keep) => ERP.pivot.linesOf((v || {}).proc, keep).map(k => [k, ERP.pivot.lineName(k)]) },
      { k: 'rows', ko: '줄', vi: 'Hàng', options: () => ERP.pivot.ROW_OPTS() }],
    render(ctx, inst) {
      const w = ERP.pivot.widget(inst.o || {});
      return box(w.title, h('a', { href: '#/floor', onclick: (e) => { e.preventDefault(); ERP.goStock('floor'); } }, L('현장 재고 →', 'Tồn hiện trường →')),
        ...w.els, h('p', { class: 'help', style: { margin: '6px 0 0' } }, w.help));
    } });
  // 1.13.9: 현장 재고 → 원재료 환산 (현장 재고 화면의 조립 재고 옆 표와 같은 것). 기본 배치에는 넣지 않고 "+ 위젯 추가" 에서
  reg('floor_raw', { ko: '원재료 환산 (현장 재고)', vi: 'Quy đổi nguyên liệu (tồn hiện trường)', dko: '현장 재고 (창고+공장) 를 BOM 으로 원료까지 푼 원재료별 kg · 공정별 (현장 재고 화면의 조립 재고 옆 표와 같음)', dvi: 'Tồn hiện trường quy về nguyên liệu theo BOM (kg) · theo công đoạn', cat: 'stock', w: 2, sizes: [2, 3, 4],
    render() {
      const P = ERP.pivot; const d = P.rawBuild();
      return box(L('원재료 환산 (현장 재고)', 'Quy đổi nguyên liệu (tồn hiện trường)'), h('a', { href: '#/floor', onclick: (e) => { e.preventDefault(); ERP.goStock('floor'); } }, L('현장 재고 →', 'Tồn hiện trường →')),
        d.rows.length ? P.rawTableEl(d) : h('div', { class: 'empty' }, L('BOM 으로 원료까지 풀 수 있는 현장 재고가 없습니다.', 'Không có tồn hiện trường quy đổi được theo BOM.')),
        h('p', { class: 'help', style: { margin: '6px 0 0' } }, P.rawNote(d)));
    } });
  reg('fresh', { ko: '자료 최신 여부', vi: 'Độ mới của dữ liệu', dko: '수불 · 생산일보 · ECOUNT · 수주 자료의 마지막 날짜', dvi: 'Ngày gần nhất của từng loại dữ liệu', cat: 'etc', w: 2, sizes: [2, 3, 4],
    render(ctx) { const meta = ERP.inv.meta();
      const fresh = [[L('수불 (입고·출고·이동)', 'Nhập xuất tồn'), meta.lastTx, 1], [L('생산일보', 'Báo cáo SX'), C.latestProdDate(), 1], [L('ECOUNT 품목등록', 'Danh mục ECOUNT'), (ERP.lastUpload ? ERP.lastUpload(['ecount_items']) : '').slice(0, 10), 0], [L('기초재고 (ECOUNT)', 'Tồn đầu (ECOUNT)'), meta.open.any, 0], [L('수주 (PO)', 'Đơn hàng'), DB.rows('po').reduce((a, p) => (/^\d{4}-\d\d-\d\d/.test(String(p.date || '')) && p.date > a ? p.date : a), ''), 0]];
      return box(L('자료 최신 여부', 'Độ mới của dữ liệu'), h('a', { href: '#/data' }, L('자료 올리기 →', 'Tải dữ liệu →')),
        ERP.simpleTable([{ label: L('자료', 'Dữ liệu'), render: x => x[0] }, { label: L('마지막 날짜', 'Ngày gần nhất'), render: x => x[1] ? F.d(x[1]) : '–' }, { label: L('상태', 'Trạng thái'), render: x => !x[1] ? ERP.chip('warn', L('없음', 'Chưa có')) : (x[2] && F.diffDays(ctx.today, String(x[1]).slice(0, 10)) >= 2 ? ERP.chip('warn', F.diffDays(ctx.today, String(x[1]).slice(0, 10)) + L('일 전', ' ngày trước')) : ERP.chip('ok', L('최신', 'Mới'))) }], fresh),
        h('p', { class: 'help' }, L('수불·생산일보는 매일 올려야 재고가 맞습니다. 2일 이상 비면 노란색으로 표시합니다.', 'Phiếu và báo cáo SX cần cập nhật hằng ngày. Trống từ 2 ngày sẽ hiện màu vàng.'))); } });

  // ===== etc
  reg('shortcuts', { ko: '바로가기', vi: 'Lối tắt', dko: '자주 하는 일 (일보 입력 · 수불 입력 · 자료 올리기 · 수주 등록 · AI 비서)', dvi: 'Việc hay làm', cat: 'etc', w: 1, sizes: [1, 2],
    render() { const b = (icon, ko, vi, fn) => h('button', { type: 'button', class: 'scut', onclick: (e) => { e.stopPropagation(); fn(); } }, h('span', icon), L(ko, vi));
      return box(L('바로가기', 'Lối tắt'), null, h('div', { class: 'scuts' },
        b('📝', '일보 입력', 'Nhập báo cáo', () => { ERP.state.prodTab = 'entry'; ERP.goto('production'); }), b('📦', '수불 입력', 'Nhập phiếu', () => ERP.goStock('entry')),
        b('⬆', '자료 올리기', 'Tải dữ liệu', () => { ERP.state.dataTab = 'import'; ERP.goto('data'); }), b('🧾', '수주 관리', 'Đơn hàng', () => ERP.goto('orders')),
        b('🔩', '조립 BOM', 'BOM lắp ráp', () => ERP.goto('bom', { tab: 'asm' })), b('✦', 'AI 비서', 'Trợ lý AI', () => ERP.ai && ERP.ai.open && ERP.ai.open()))); } });
  reg('memo', { ko: '메모', vi: 'Ghi chú', dko: '포스트잇처럼 적어 두는 메모 (여러 개 가능)', dvi: 'Ghi chú dán (nhiều cái)', cat: 'etc', w: 1, sizes: [1, 2, 3, 4], multi: true, defaults: { text: '' },
    render(ctx, inst) { const ta = h('textarea', { class: 'memo-ta', placeholder: L('예) 오늘 확인할 것, 전달 사항…', 'VD: việc cần kiểm tra hôm nay…'), oninput: (e) => { clearTimeout(ta._t); const v = e.target.value; ta._t = setTimeout(() => setOpt(inst.k, { text: v }, true), 500); }, onclick: (e) => e.stopPropagation() }); ta.value = (inst.o && inst.o.text) || '';
      return h('section', { class: 'card wcard memo' }, h('div', { class: 'card-head' }, h('h2', '🗒 ' + L('메모', 'Ghi chú'))), ta); } });

  // ---------------------------------------------------------------- layout (saved in settings)
  // 1.12.5 (사용자 2026-10-22, 종합 현황 캡처와 함께): "안전재고미달 빼고 조립재고 넣어줘 이순서대로 하고 이게 기본세팅이야"
  // — 사용자가 꾸민 배치 그대로: 포장 누계 · 신규 수주 · 수주량 · 조립 재고 (한 줄) → 월별 수주량(차트) · 공정별 실적 · 월별 조립 생산량(차트).
  //   예전 기본(13개: 기준일 포장 · 납기 · 안전재고 미달 · 일별 조립 · 목록 …)은 "+ 위젯 추가" 에서 넣는다
  const DEFAULT = () => [['kpi_pck_month', 1], ['kpi_new_po', 1], ['kpi_orders_month', 1], ['floor_stock', 1, { proc: 'ASM', rows: 'div', cols: 'none' }],
    ['po_monthly', 4, { view: 'chart' }], ['procs', 4], ['asm_monthly', 4, { proc: 'ASM', view: 'chart' }]]
    .map(([id, w, o], i) => ({ k: id + '-' + i, id, w, o: o ? JSON.parse(JSON.stringify(o)) : (W[id].defaults ? JSON.parse(JSON.stringify(W[id].defaults)) : undefined) }));
  ERP.dashDefault = DEFAULT;
  ERP.dashCtx = makeCtx; ERP.dashPrevMonth = prevMonthWindow;   // 15차: 휴대폰 요약(mobile.js)이 같은 숫자를 쓰게
  const clampW = (w, def) => { const s = def.sizes; if (s.includes(w)) return w; return s.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), s[0]); };
  function layout() {
    const l = DB.setting('dash', null); let arr = Array.isArray(l) && l.length ? l.filter(x => x && W[x.id]) : DEFAULT();
    // 1.10.1: 저장한 배치에 '월별 조립 생산량' 이 없으면 한 번만 '일별 조립 생산량' 아래에 넣는다 (그 뒤 사용자가 빼면 다시 넣지 않음)
    if (Array.isArray(l) && l.length && !DB.setting('dashAsmMonthly', false)) {
      if (!arr.some(x => x.id === 'asm_monthly')) { const i = arr.findIndex(x => x.id === 'asm_daily'); arr = arr.slice(); arr.splice(i < 0 ? arr.length : i + 1, 0, { k: 'asm_monthly-' + Date.now().toString(36), id: 'asm_monthly', w: 4 }); save(arr); }
      DB.setSetting('dashAsmMonthly', true);
    }
    return arr.map(x => Object.assign({}, x, { o: x.o ? Object.assign({}, x.o) : (W[x.id].defaults ? JSON.parse(JSON.stringify(W[x.id].defaults)) : undefined) }));
  }
  function save(l) { DB.setSetting('dash', l.map(x => { const o = { k: x.k, id: x.id, w: x.w }; if (x.o && Object.keys(x.o).length) o.o = x.o; return o; })); }
  ERP.dashLayout = layout; ERP.dashSave = save;
  function setOpt(k, patch, quiet) { const l = layout(); const x = l.find(y => y.k === k); if (!x) return; x.o = Object.assign({}, x.o || {}, patch); save(l); if (!quiet) ERP.render(); }
  function move(i, d) { const l = layout(); const j = i + d; if (j < 0 || j >= l.length) return; const t = l[i]; l[i] = l[j]; l[j] = t; save(l); ERP.render(); }
  function resize(i, w) { const l = layout(); l[i].w = w; save(l); ERP.render(); }
  function removeAt(i) { const l = layout(); l.splice(i, 1); save(l); ERP.render(); }
  function addWidget(id) { const def = W[id]; const l = layout(); l.push({ k: id + '-' + Date.now().toString(36), id, w: def.w, o: def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : undefined }); save(l); ERP.render(); setTimeout(() => { const el = document.querySelector('.wgrid .w:last-of-type'); el && el.scrollIntoView && el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 50); }
  ERP.dashAdd = addWidget;

  function gallery() {
    const l = layout(); const have = new Set(l.map(x => x.id));
    const body = h('div', { class: 'wgal' }, ERP.WIDGET_CATS().map(([cat, label]) => {
      const defs = Object.values(W).filter(d => d.cat === cat); if (!defs.length) return null;
      return h('div', h('h4', label), h('div', { class: 'wgal-grid' }, defs.map(d => {
        const added = have.has(d.id) && !d.multi;
        return h('div', { class: 'wgal-item' + (added ? ' added' : '') }, h('b', L(d.ko, d.vi)), h('p', L(d.dko || '', d.dvi || '')), h('small', { class: 'muted' }, L('가로 ', 'Rộng ') + d.w + L('칸', ' ô') + (d.multi ? L(' · 여러 개 가능', ' · nhiều cái') : '')),
          h('button', { type: 'button', class: 'btn sm' + (added ? '' : ' primary'), disabled: added, onclick: () => { addWidget(d.id); modal.close(); } }, added ? L('추가됨', 'Đã có') : '+ ' + L('추가', 'Thêm')));
      })));
    }));
    const modal = ERP.modal({ title: L('위젯 추가', 'Thêm ô'), width: '880px', body, buttons: [{ label: L('닫기', 'Đóng') }] });
  }
  function optDialog(inst, def) {
    const vals = Object.assign({}, inst.o || {});
    // 1.13.6: multi = 체크로 여러 개 고르기 (비면 전체) — 현장 재고 표 설정의 품목군과 같은 모양. 목록은 이 창에서 고른 공정에 따라 다시 그림
    const redraw = [];
    const checks = (op) => {
      const el = h('div', { class: 'fpiv-row', 'data-k': op.k });
      const chk = (on, label, fn, attrs) => h('label', Object.assign({ class: 'fpiv-chk' + (on ? ' on' : '') }, attrs), h('input', { type: 'checkbox', checked: on, onchange: (e) => fn(e.target.checked) }), ' ', label);
      const draw = () => {
        const v0 = vals[op.k]; const cur = Array.isArray(v0) ? v0.map(String) : (v0 !== undefined && v0 !== null && v0 !== '' ? [String(v0)] : []); const list = op.options(vals, cur);   // 1.13.14: 예전 설정의 하나 (글자) 도 체크로
        const set = (a) => { vals[op.k] = a; redraw.forEach(f => f()); };   // 공정을 바꾸면 품목군 목록도 그 공정들의 것으로
        el.replaceChildren(chk(!cur.length, L('전체', 'Tất cả'), (on) => set(on ? [] : list.slice(0, 1).map(o => o[0])), { 'data-all': '1' }),
          ...list.map(o => chk(cur.includes(o[0]), o[1], (on) => set(on ? cur.concat([o[0]]) : cur.filter(x => x !== o[0])), { 'data-v': o[0] })));
      };
      redraw.push(draw); draw(); return el;
    };
    const body = h('div', { class: 'form-grid', style: { gridTemplateColumns: '1fr' } }, (def.opts || []).map(op => h('div', { class: 'field' }, h('label', L(op.ko, op.vi)),
      op.multi ? checks(op) : h('select', { class: 'inp', onchange: (e) => { vals[op.k] = e.target.value; redraw.forEach(f => f()); } }, op.options().map(o => h('option', { value: o[0], selected: String(vals[op.k] || '') === String(o[0]) }, o[1]))))));
    ERP.modal({ title: L('위젯 설정 · ', 'Cài đặt ô · ') + L(def.ko, def.vi), width: '420px', body, buttons: [{ label: L('취소', 'Hủy') }, { label: L('저장', 'Lưu'), kind: 'primary', onClick: () => { setOpt(inst.k, vals); } }] });
  }

  // ---------------------------------------------------------------- drag & drop (edit mode)
  let dragK = null;
  function dnd(el, inst) {
    el.setAttribute('draggable', 'true');
    el.addEventListener('dragstart', (e) => { dragK = inst.k; el.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', inst.k); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* ignore */ } });
    el.addEventListener('dragend', () => { dragK = null; el.classList.remove('dragging'); document.querySelectorAll('.w.drop-before,.w.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
    el.addEventListener('dragover', (e) => { if (!dragK || dragK === inst.k) return; e.preventDefault(); const r = el.getBoundingClientRect(); const after = (e.clientX - r.left) > r.width / 2; el.classList.toggle('drop-after', after); el.classList.toggle('drop-before', !after); });
    el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
    el.addEventListener('drop', (e) => { e.preventDefault(); const after = el.classList.contains('drop-after'); el.classList.remove('drop-before', 'drop-after'); if (!dragK || dragK === inst.k) return; ERP.dashMove(dragK, inst.k, after); });
  }
  /** move widget `k` before/after widget `target` */
  ERP.dashMove = function (k, target, after) { const l = layout(); const i = l.findIndex(x => x.k === k); if (i < 0) return; const it = l.splice(i, 1)[0]; let j = l.findIndex(x => x.k === target); if (j < 0) j = l.length; else if (after) j++; l.splice(j, 0, it); save(l); ERP.render(); };

  function renderWidget(inst, i, n, ctx, ed) {
    const def = W[inst.id]; const w = clampW(inst.w || def.w, def);
    const el = h('div', { class: 'w' + (!ed && def.go ? ' tap' : ''), 'data-w': w, 'data-k': inst.k, 'data-id': inst.id });
    let body; try { body = def.render(ctx, inst); } catch (e) { console.error(e); body = box(L(def.ko, def.vi), null, h('div', { class: 'empty' }, 'Error: ' + (e && e.message))); }
    el.appendChild(body);
    if (!ed && def.go) { const go = def.go(ctx, inst); el.addEventListener('click', (e) => { if (e.target.closest('button,a,input,select,textarea')) return; go(); }); el.setAttribute('role', 'link'); el.setAttribute('tabindex', '0'); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); }
    if (ed) {
      dnd(el, inst);
      el.appendChild(h('div', { class: 'wbar', onclick: (e) => e.stopPropagation() },
        h('span', { class: 'grab', title: L('끌어서 옮기기', 'Kéo để di chuyển') }, '⠿'),
        h('button', { type: 'button', title: L('앞으로', 'Lên trước'), disabled: i === 0, onclick: () => move(i, -1) }, '◀'),
        h('button', { type: 'button', title: L('뒤로', 'Ra sau'), disabled: i === n - 1, onclick: () => move(i, 1) }, '▶'),
        h('span', { class: 'sz' }, def.sizes.map(s => h('button', { type: 'button', class: s === w ? 'on' : '', title: L('가로 ' + s + '칸 (전체 4칸)', 'Rộng ' + s + ' ô (tổng 4)'), onclick: () => resize(i, s) }, String(s)))),
        def.opts ? h('button', { type: 'button', title: L('위젯 설정', 'Cài đặt ô'), onclick: () => optDialog(inst, def) }, '⚙') : null,
        h('button', { type: 'button', class: 'x', title: L('위젯 빼기', 'Bỏ ô'), onclick: () => removeAt(i) }, '✕')));
    }
    return el;
  }

  ERP.pages.dashboard = { ko: '종합 현황', vi: 'Tổng quan', render(root) {
    const ref = ERP.state.dashDate || C.latestProdDate();
    const ed = !!ERP.state.dashEdit;
    const actions = [h('label', { class: 'muted' }, L('기준일 ', 'Ngày xem '), h('input', { class: 'inp', type: 'date', value: ref, onchange: (e) => { ERP.state.dashDate = e.target.value || null; ERP.render(); } })),
      h('button', { class: 'btn', onclick: () => { ERP.state.dashDate = null; ERP.render(); } }, L('최신일', 'Ngày mới nhất'))];
    if (ed) actions.push(h('button', { class: 'btn', onclick: gallery }, '+ ' + L('위젯 추가', 'Thêm ô')),
      h('button', { class: 'btn', onclick: async () => { if (await ERP.confirm(L('위젯 배치를 처음(기본) 상태로 되돌릴까요?', 'Đưa bố cục về mặc định?'))) { DB.setSetting('dash', null); ERP.render(); } } }, L('기본 배치로', 'Bố cục mặc định')),
      h('button', { class: 'btn primary', onclick: () => { ERP.state.dashEdit = false; ERP.render(); } }, L('편집 완료', 'Xong')));
    else actions.push(h('button', { class: 'btn', onclick: () => { ERP.state.dashEdit = true; ERP.render(); } }, '✎ ' + L('화면 편집', 'Chỉnh màn hình')));
    root.appendChild(ERP.pageHead(L('종합 현황', 'Tổng quan sản xuất'), ed ? L('편집 중: 위젯을 끌거나 ◀ ▶ 로 옮기고, 1~4 로 가로 크기를 고르고, ✕ 로 뺍니다. "+ 위젯 추가"에서 새 위젯을 넣으세요.', 'Đang chỉnh: kéo hoặc ◀ ▶ để di chuyển, 1~4 để đổi độ rộng, ✕ để bỏ. "+ Thêm ô" để thêm.')
      : L('수주 · 생산 · 재고 한눈에 보기 · 기준일의 생산일보로 집계 · "화면 편집"으로 위젯을 고르고 옮길 수 있습니다', 'Đơn hàng · Sản xuất · Tồn kho — theo báo cáo của ngày chọn · "Chỉnh màn hình" để chọn và sắp xếp ô'), actions));
    const ctx = makeCtx(ref); const lay = layout();
    const grid = h('div', { class: 'wgrid' + (ed ? ' editing' : ''), 'aria-label': L('위젯', 'Ô') });
    lay.forEach((inst, i) => grid.appendChild(renderWidget(inst, i, lay.length, ctx, ed)));
    if (ed) grid.appendChild(h('button', { type: 'button', class: 'w wadd', 'data-w': 1, onclick: gallery }, h('span', { style: { fontSize: '28px', lineHeight: 1 } }, '+'), h('span', L('위젯 추가', 'Thêm ô'))));
    if (!lay.length && !ed) grid.appendChild(h('div', { class: 'w', 'data-w': 4 }, h('div', { class: 'card empty' }, L('위젯이 없습니다. "화면 편집" → "+ 위젯 추가"', 'Chưa có ô nào. "Chỉnh màn hình" → "+ Thêm ô"'))));
    root.appendChild(grid);
  } };
})();
