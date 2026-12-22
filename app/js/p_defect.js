/* 22차 (v1.17.0): 생산 관리 → 불량률 관리 — 공정마다 불량률 (NG ea) · 리필 성형은 로스율 (Loss Weight kg)
   사용자 2026-12-22: "ng qty(ea)는 불량률로 생산관리에 불량율 관리 탭을 하나만들어서 관리해준다" · "로스 웨이트도 불량율과 똑같이 관리한다"
   불량률 = 불량 ÷ (양품 + 불량), 포장 양품은 set 이 아니라 자루 수 (set × 색 수). 로스율 = 로스 kg ÷ (실제 사용 kg + 로스 kg).
   불량 칸이 빈 줄 · 불량을 한 번도 적지 않은 날의 누적 이력 · 자루 수를 모르는 줄은 비율에 넣지 않는다 (0% 로 보이지 않게) — 몇 줄인지만 보인다. */
(function () {
  'use strict';
  const ERP = window.ERP, F = ERP.fmt; const DB = ERP.db, C = ERP.calc; const num = C.num;
  const DF = ERP.defect = {};
  const has = (v) => v !== undefined && v !== null && v !== '';
  DF.isLoss = (proc) => proc === 'REF';
  /** rows → { list: [{ r, bad, base }], skip: 비율에 못 넣은 줄 수 } */
  DF.pick = function (rows, proc) {
    const loss = DF.isLoss(proc); const list = []; let skip = 0; const day = new Map();
    if (!loss) rows.forEach(r => { if (r.source === 'history') day.set(r.date, (day.get(r.date) || 0) + num(r.ng_qty)); });
    rows.forEach(r => {
      const bad = loss ? r.loss_kg : r.ng_qty; const good = loss ? num(r.weight_kg) : (proc === 'PCK' ? num(r.ok_ea) : C.qty(r));
      if (!has(bad) || (!loss && r.source === 'history' && !day.get(r.date)) || (loss ? !has(r.weight_kg) || !(good + num(bad) > 0) : !(good > 0) && num(r.ok_qty) > 0)) { skip++; return; }
      list.push({ r, bad: num(bad), base: good + num(bad) });
    });
    return { list, skip };
  };
  const rate = (o) => (o && o.base > 0 ? o.bad / o.base : null);
  DF.rate = rate;
  const pct = (v) => (v === null || v === undefined ? '–' : F.n(v * 100, 2) + '%');
  const addTo = (m, k, x) => { let o = m.get(k); if (!o) m.set(k, o = { k, bad: 0, base: 0, ok: 0, n: 0, r: x.r }); o.bad += x.bad; o.base += x.base; o.ok += num(x.r.ok_qty); o.n++; return o; };
  DF.groupBy = (list, key) => { const m = new Map(); list.forEach(x => addTo(m, key(x.r), x)); return m; };
  const addM = (ym, k) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + k, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };

  ERP.defectTab = function (host) {
    const st = ERP.state.pdef = ERP.state.pdef || {}; if (!st.month) st.month = C.latestProdDate().slice(0, 7); if (!ERP.PROC.some(p => p.id === st.proc)) st.proc = 'PCK'; if (!st.by) st.by = 'division';
    const body = h('div', { class: 'pdef', style: { display: 'flex', flexDirection: 'column', gap: '14px' } });
    const targets = () => DB.setting('defectTarget') || {};
    const monthRows = (ym) => C.rowsBetween(ym + '-01', F.addDays(addM(ym, 1) + '-01', -1), st.proc);
    function draw() {
      const loss = DF.isLoss(st.proc); const unit = loss ? 'kg' : 'ea', dg = loss ? 1 : 0; const name = loss ? L('로스율', 'Tỷ lệ hao hụt') : L('불량률', 'Tỷ lệ lỗi'), badName = loss ? L('로스 (kg)', 'Hao hụt (kg)') : L('불량 (ea)', 'Lỗi NG (ea)');
      const P = DF.pick(monthRows(st.month), st.proc), prev = DF.pick(monthRows(addM(st.month, -1)), st.proc); const sum = (l) => l.reduce((a, x) => ({ bad: a.bad + x.bad, base: a.base + x.base }), { bad: 0, base: 0 });
      const T = sum(P.list), R = rate(T), RP = rate(sum(prev.list)); const tg = num(targets()[st.proc]) / 100; const over = (v) => tg > 0 && v !== null && v > tg; const red = (v) => (over(v) ? { color: '#B3261E', fontWeight: '700' } : null);
      const bar = h('div', { class: 'toolbar' },
        h('button', { class: 'btn', 'aria-label': 'prev month', onclick: () => { st.month = addM(st.month, -1); draw(); } }, '‹'),
        h('input', { class: 'inp', type: 'month', value: st.month, onchange: (e) => { if (e.target.value) { st.month = e.target.value; draw(); } } }),
        h('button', { class: 'btn', 'aria-label': 'next month', onclick: () => { st.month = addM(st.month, 1); draw(); } }, '›'),
        h('select', { class: 'inp', 'data-f': 'proc', onchange: (e) => { st.proc = e.target.value; draw(); } }, ERP.PROC.map(p => h('option', { value: p.id, selected: p.id === st.proc }, L(p.ko, p.vi) + (DF.isLoss(p.id) ? L(' (로스)', ' (hao hụt)') : '')))),
        h('select', { class: 'inp', 'data-f': 'by', onchange: (e) => { st.by = e.target.value; draw(); } }, [['division', L('행: 품목군별', 'Hàng: theo nhóm hàng')], ['code', L('행: 품번별', 'Hàng: theo mã hàng')], ['machine', L('행: 설비별', 'Hàng: theo máy')]].map(o => h('option', { value: o[0], selected: st.by === o[0] }, o[1]))),
        h('label', { class: 'help', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, L('목표 ', 'Mục tiêu ') + name + ' (%)', h('input', { class: 'inp', type: 'number', min: '0', step: '0.1', style: { width: '80px' }, 'data-f': 'target', value: has(targets()[st.proc]) ? targets()[st.proc] : '', onchange: (e) => { const t = Object.assign({}, targets()); const v = parseFloat(e.target.value); if (v > 0) t[st.proc] = v; else delete t[st.proc]; DB.setSetting('defectTarget', t); draw(); } })));
      const keyOf = (r) => (st.by === 'code' ? String(r.code || r.name || '–') : st.by === 'machine' ? C.machKey(r).split(':').slice(1).join(':').replace('#', ' ').trim() || '–' : C.divKey(r));
      const label = (o) => (st.by === 'code' ? [h('b', o.k), o.r.name && o.r.name !== o.k ? h('div', { class: 'help' }, o.r.name) : null] : st.by === 'machine' ? h('b', o.k) : h('b', String(o.r.division || '').trim() || L('(품목군 없음)', '(không nhóm)')));
      const groups = Array.from(DF.groupBy(P.list, keyOf).values()).sort((a, b) => (rate(b) || 0) - (rate(a) || 0)); const days = Array.from(new Set(P.list.map(x => x.r.date))).sort(); const cell = DF.groupBy(P.list, r => r.date + '|' + keyOf(r)), dt = DF.groupBy(P.list, r => r.date);
      const td = (o) => h('td', { class: 'num', style: red(rate(o)), title: o ? F.n(o.bad, dg) + ' / ' + F.n(o.base, dg) + ' ' + unit : '' }, pct(rate(o)));
      const daily = h('div', { class: 'tbl-wrap', style: { maxHeight: '56vh' } }, h('table', { class: 'tbl dt', 'data-t': 'daily' },
        h('thead', h('tr', h('th', st.by === 'code' ? L('품번', 'Mã hàng') : st.by === 'machine' ? L('설비', 'Máy') : L('품목군', 'Nhóm')), h('th', { class: 'num' }, L('월 ', 'Tháng · ') + name), h('th', { class: 'num' }, badName), days.map(d => h('th', { class: 'num' }, String(+d.slice(8, 10)), h('small', F.dow(d)))))),
        h('tbody', groups.map(o => h('tr', h('td', label(o)), td(o), h('td', { class: 'num' }, F.n(o.bad, dg)), days.map(d => td(cell.get(d + '|' + o.k))))),
          h('tr', { class: 'tot' }, h('td', L('전체', 'Tổng')), td(T), h('td', { class: 'num' }, F.n(T.bad, dg)), days.map(d => td(dt.get(d)))))));
      const items = Array.from(DF.groupBy(P.list, r => String(r.code || '') + '|' + String(r.name || '') + '|' + String(r.retail_no || '')).values()).sort((a, b) => b.bad - a.bad);
      const cols = [{ label: L('품번 / 코드', 'Mã hàng'), render: o => h('b', o.r.code || '–') }].concat(st.proc === 'PCK' ? [{ label: L('리테일 번호', 'Mã hộp'), render: o => o.r.retail_no || '–' }] : [], [{ label: L('품명 / 색상', 'Tên / màu'), render: o => o.r.name || '–' }],
        st.proc === 'PCK' ? [{ label: L('포장 (set)', 'Đóng gói (set)'), num: 1, render: o => F.n(o.ok) }] : [], [{ label: loss ? L('실제 사용 (kg)', 'Thực tế (kg)') : L('양품 (ea)', 'Đạt (ea)'), num: 1, render: o => F.n(o.base - o.bad, dg) }, { label: badName, num: 1, render: o => F.n(o.bad, dg) }, { label: name, num: 1, style: o => red(rate(o)), render: o => pct(rate(o)) }, { label: L('일보 줄', 'Số dòng'), num: 1, render: o => o.n }]);
      const diff = R !== null && RP !== null ? (R - RP) * 100 : null;
      body.replaceChildren(bar,
        h('section', { class: 'kpis' }, ERP.kpi(L('이번 달 ', 'Tháng này · ') + name, R === null ? '–' : F.n(R * 100, 2), R === null ? '' : '%', over(R) ? 'bad' : 'neutral', st.month, tg > 0 ? L('목표 ', 'Mục tiêu ') + F.n(tg * 100, 2) + '%' : L('목표를 넣으면 넘은 칸이 빨갛게 보입니다', 'Nhập mục tiêu để tô đỏ ô vượt')),
          ERP.kpi(badName, F.n(T.bad, dg), unit, 'neutral', null, loss ? L('실제 사용 ', 'Thực tế ') + F.n(T.base - T.bad) + ' kg' : L('양품 ', 'Đạt ') + F.n(T.base - T.bad) + ' ea'),
          ERP.kpi(L('지난달 ', 'Tháng trước · ') + name, RP === null ? '–' : F.n(RP * 100, 2), RP === null ? '' : '%', diff === null ? 'neutral' : diff > 0 ? 'warn' : 'ok', diff === null ? null : (diff > 0 ? '+' : '') + F.n(diff, 2) + '%p', null),
          ERP.kpi(L('기록이 없는 줄', 'Dòng chưa có số liệu'), F.n(P.skip), L('줄', 'dòng'), 'neutral', null, L('비율에 넣지 않았습니다', 'Không tính vào tỷ lệ'))),
        P.list.length ? h('section', { class: 'card' }, h('h2', ERP.procName(st.proc) + ' · ' + L('일별 ', 'Theo ngày · ') + name), daily) : h('section', { class: 'card empty' }, loss ? L('이 달에는 로스 기록이 없습니다. 리필 반장 일보를 올리면 보입니다.', 'Tháng này chưa có số liệu hao hụt. Tải báo cáo ép lõi của tổ trưởng để xem.') : L('이 달에는 불량 기록이 없습니다. 반장 일보를 올리면 보입니다.', 'Tháng này chưa có số liệu lỗi. Tải báo cáo của tổ trưởng để xem.')),
        P.list.length ? h('section', { class: 'card' }, h('h2', L('품목별 (', 'Theo mã hàng (') + badName + L(' 많은 순)', ', nhiều trước)')), ERP.simpleTable(cols, items, { maxH: '50vh' })) : null,
        h('p', { class: 'help' }, loss ? L('로스율 = 로스 ÷ (실제 사용 무게 + 로스)', 'Tỷ lệ hao hụt = hao hụt ÷ (khối lượng thực tế + hao hụt)') : L('불량률 = 불량 ÷ (양품 + 불량), 자루 수 기준. 포장 양품 = set × 한 세트의 자루 수', 'Tỷ lệ lỗi = NG ÷ (đạt + NG), tính theo cây. Đóng gói: đạt = set × số cây / bộ')));
    }
    host.append(body); draw();
  };
})();
