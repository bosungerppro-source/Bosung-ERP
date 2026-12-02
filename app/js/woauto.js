/* 21차 (1.16.0): 작업지시서 자동 반영 — 이 PC 의 작업지시서 정리 파일 (수주를 모아 두는 엑셀, '작업지시서' 시트) 이 바뀌면 수주 (po) 에 반영한다.
   사용자 2026-12-02 "D 드라이브 ERP 폴더에 있는거다 권한줄테니 확인해줘" (수주 등록 내용을 ERP 에 자동으로 올릴 수 있는지).
   - 서버 (server.js /api/wo, ERP 가 실행 중인 PC 에서만): 파일 경로 · 켜기 · 기록 (PC 마다 <data>/wo.json) · 파일 읽기 (수정 시각 · 크기 · 내용 지문) · 반영 전 수주 백업 · 한 번에 하나.
     엑셀 읽기 · 수주 반영은 화면이 한다 (엑셀 업로드와 같은 xl.js 읽기 · 같은 줄 찾기 규칙).
   - 새 줄은 모든 칸. 이미 있는 줄은 수량 (pcs · set · cs) · 납기 · 취소/보류만 (주인님 11/26 규칙 "같은 po번호에 수량이나 상검일 날짜만 다른거면 … 수정만") —
     품목군 · 구분2 · 국가 · 비고 · 포장수량은 ERP 값 그대로 (생산관리 파일과 표기가 달라 올릴 때마다 바뀌지 않게, 12-02 사본 시험).
   - PO 미정 줄이 PO 번호를 받으면 (PO 번호2 · 품번이 같은 PO 미정 줄이 하나뿐) 그 줄에 PO 번호 — 작업지시서 정리 규칙과 같음 (한쪽이 PO 미정이면 Po No2 끼리).
   - 같은 수주로 보이는 줄 (PO 번호 오타 등, 1.14.3) 은 넣지 않고 알림. 시트에서 없어진 줄은 지우지 않고 알림. 되돌리기 = 반영한 칸만 (그 뒤에 고친 칸은 그대로).
   - 첫 반영은 미리보기 + 확인. 그 뒤로는 파일 저장이 끝나면 (수정 시각 · 크기가 5초 그대로) 1분 안에. 내용이 같으면 (지문) 아무것도 안 함.
   - 한 PC 만 (설정 woPc = 그 PC 이름, 여러 PC 공유) — 두 PC 가 같은 파일을 보면 같은 줄이 두 번 들어갈 수 있어서. */
(function () {
  'use strict';
  const ERP = window.ERP, DB = ERP.db, F = ERP.fmt, XL = ERP.xl;
  const W = ERP.wo = { cfg: { every: 60000, stable: 5000 }, st: null, busy: false, pend: null };
  const UPD = ['pcs', 'sets', 'cs', 'due'];   // 이미 있는 줄에서 바꾸는 칸 (수량 · 납기)
  const NUMK = new Set(['pcs', 'sets', 'cs']);
  const sv = (v) => String(v === undefined || v === null ? '' : v);
  const num = (v) => { if (v === '' || v === null || v === undefined) return null; const x = Number(v); return isNaN(x) ? null : x; };
  const cond = (c) => ERP.calc.poCond({ condition: c });
  const noTbd = (c) => sv(c).split(',').map(x => x.trim()).filter(x => x && !/^po\s*미정$/i.test(x)).join(', ');   // 'PO 미정' 빼기

  // ---------------- 계획 · 반영 (화면 자료만, 서버 없이도 됨) ----------------
  /** 작업지시서 시트 고르기: 수주 시트 (Po No · kind goods 표) 중 이름이 '작업지시서' 인 것, 없으면 하나뿐일 때 그것 → { sheet, withPo, noPo } | { error } */
  W.pick = function (jobs) {
    const po = (jobs || []).filter(j => j.id === 'po' && j.table === 'po');
    const sheets = Array.from(new Set(po.map(j => j.sheet)));
    const sheet = sheets.find(s => String(s).trim() === '작업지시서') || (sheets.length === 1 ? sheets[0] : null);
    if (!sheet) return { error: sheets.length ? L('수주 시트가 여러 개입니다 — 시트 이름을 "작업지시서" 로 하세요: ', 'Có nhiều sheet PO — hãy đặt tên sheet là "작업지시서": ') + sheets.join(', ') : L('작업지시서 시트 (Po No · kind goods 표) 가 없습니다', 'Không có sheet PO (bảng Po No · kind goods)') };
    const mine = po.filter(j => j.sheet === sheet); const a = mine.find(j => j.keys), b = mine.find(j => !j.keys);
    return { sheet, withPo: a ? a.rows : [], noPo: b ? b.rows : [] };
  };
  /** 시트 줄의 이름표 (시트에서 없어진 줄 찾기): [PO, PO 번호2, 품번, Color2, 품번이 없으면 '수주일 거래처 품목군'] */
  const idOf = (r) => { const it = sv(r.item_no).trim(); return [sv(r.po_no).trim(), sv(r.po_no2).trim(), it, sv(r.color2).trim(), it ? '' : [sv(r.date).slice(0, 10), sv(r.customer).trim(), sv(r.kind).trim()].filter(Boolean).join(' ')]; };
  W.keysOf = (src) => src.withPo.concat(src.noPo).filter(r => sv(r.po_no).trim() || sv(r.item_no).trim() || sv(r.customer).trim()).map(idOf);
  /** 품번도 PO 도 없는 줄 (예: 품번 없는 벌크 주문 — Color2 로 나뉨) ↔ ERP 의 같은 줄. 거래처가 없는 ERP 줄 (예전 생산관리 파일의 품목군별 월 합계) 과는 맞추지 않는다.
      단계마다 앞 단계에서 못 찾은 줄만: ① PO 번호2 · 수주일 · 거래처 · 품목군 · 구분2 · 색상수 · Color2 (작업지시서 정리 규칙: 품번이 없으면 kind goods · kind · color · Color2 가 모두 같아야 같은 품목, n번째 ↔ n번째)
      ② 수주일 · 거래처 · Color2 · set ③ … · 납기 (ERP 에서 품목군 등을 고친 줄, 하나뿐일 때만) */
  const bareKey = (ks) => (r) => ks.map(k => (k === 'customer' ? XL.norm(r[k]) : k === 'date' || k === 'due' ? sv(r[k]).slice(0, 10) : sv(r[k]).trim().toLowerCase())).join('\u0001');
  function matchBare(rows, base, used) {
    const P = XL.po; const cur = base.filter(e => !used.has(e) && P.isNone(e) && !P.hasItem(e) && sv(e.customer).trim()); const res = rows.map(() => null);
    [[['po_no2', 'date', 'customer', 'kind', 'kind2', 'color', 'color2'], false], [['po_no2', 'date', 'customer', 'color2', 'sets'], true], [['po_no2', 'date', 'customer', 'color2', 'due'], true]].forEach(([ks, only]) => {
      const kf = bareKey(ks); const idx = new Map(); cur.forEach(e => { if (used.has(e)) return; const k = kf(e); let a = idx.get(k); if (!a) idx.set(k, a = []); a.push(e); });
      const want = new Map(); rows.forEach((r, i) => { if (!res[i]) { const k = kf(r); want.set(k, (want.get(k) || 0) + 1); } }); const seen = new Map();
      rows.forEach((r, i) => { if (res[i]) return; const k = kf(r); const a = idx.get(k) || [];
        if (only) { if (a.length === 1 && want.get(k) === 1 && !used.has(a[0])) { res[i] = a[0]; used.add(a[0]); } return; }
        const j = seen.get(k) || 0; seen.set(k, j + 1); if (a[j] && !used.has(a[j])) { res[i] = a[j]; used.add(a[j]); } });
    });
    return res;
  }
  /** 새 줄: 거래처 · 국가 · 시장 표기는 ERP 에 이미 있는 표기로 (띄어쓰기 · 기호만 다를 때, 수주서 업로드와 같음) */
  const fresh = (r) => { const o = Object.assign({}, r); ['customer', 'country', 'market'].forEach(k => { if (o[k]) o[k] = XL.po.same(o[k], k); }); return o; };
  /** 이미 있는 줄 e 에 시트 줄 r 을 맞출 때 바뀌는 칸 → out.upd (없으면 같음) */
  function diff(out, e, r, confirm) {
    const lk = e.lock ? String(e.lock).split(',').map(s => s.trim()).filter(Boolean) : [];
    const set = {}; let held = false;
    // 수량 칸은 숫자로 비교 (빈칸 = 0 — 엑셀 업로드가 빈 pcs · set · CT 를 0 으로 읽음)
    const put = (k, v) => { if (NUMK.has(k) ? (num(e[k]) || 0) === (num(v) || 0) : sv(e[k]) === sv(v)) return; if (lk.includes(k)) { held = true; return; } set[k] = v; };
    const sets = lk.includes('sets') || r.sets === undefined ? e.sets : r.sets;
    UPD.forEach(k => {
      if (r[k] === undefined || r[k] === null || r[k] === '') return; let v = r[k];
      // ERP 에서 색상수를 고친 줄 (lock 에 color, 1.13.20) 은 pcs = set × ERP 색상수 (xl.js lockPcs 와 같음 — 반영할 때마다 바뀜으로 세지 않게)
      if (k === 'pcs' && lk.includes('color')) { const c = num(e.color), s = num(sets); if (c && s !== null && num(v) > 0) v = s * c; }
      put(k, v);
    });
    if (confirm) put('po_no', r.po_no);
    // 상태 (Condition): 시트에 값이 있고 ERP 와 뜻 (취소 · 보류 · 그 밖) 이 다르거나 ERP 가 비었으면 시트 값. 표기만 다르면 (Di hold ↔ DI HOLD) 그대로.
    //   PO 확정이면 'PO 미정' 은 지운다. 시트에서 상태를 지워도 ERP 상태는 지우지 않는다 (생산관리 파일에서 온 취소 등)
    const ec0 = sv(e.condition).trim(), ec = confirm ? noTbd(ec0) : ec0; const c = confirm ? noTbd(r.condition) : sv(r.condition).trim();
    const nc = c && (!ec || cond(c) !== cond(ec)) ? c : ec;
    if (nc !== ec0) put('condition', nc);
    if (Object.keys(set).length) out.upd.push({ e, set, confirm: !!confirm }); else out.same++;
    if (held) out.locked++;
  }
  /** 계획 (DB 를 바꾸지 않음): src = W.pick 결과, prev = 지난번 반영한 시트 줄 이름표 (W.keysOf) 또는 null
      → { sheet, rows, add: [줄], upd: [{ e: 있는 줄, set: {칸: 값}, confirm }], skip: [{ row, like }], same, locked, noItem, gone: ['PO 품번'] } */
  W.plan = function (src, prev) {
    const P = XL.po; const base = DB.rows('po'); const used = new Set();
    const out = { sheet: src.sheet, rows: src.withPo.length + src.noPo.length, add: [], upd: [], skip: [], same: 0, locked: 0, noItem: 0, gone: [] };
    // ① PO 번호가 있는 줄: PO · PO 번호2 · 품번 (같은 키가 여러 줄이면 n번째 ↔ n번째, DB.upsert 와 같음). 같은 수주로 보이는 줄은 뺌 (1.14.3, 수주 업로드와 같음)
    const sim = P.similar(src.withPo, P.keys, base); const simSet = new Set(sim.map(s => s.row)); out.skip = sim;
    const lists = new Map(); base.forEach(e => { const k = P.kv(e, P.keys); let a = lists.get(k); if (!a) lists.set(k, a = []); a.push(e); });
    const seen = new Map(); const rest = [];
    src.withPo.forEach(r => { if (simSet.has(r)) return; const k = P.kv(r, P.keys); const i = seen.get(k) || 0; seen.set(k, i + 1); const e = (lists.get(k) || [])[i];
      if (e) { used.add(e); diff(out, e, r, false); } else rest.push(r); });
    // ② PO 번호 없는 줄 (품번 있음): PO 번호2 · 품번 · set · 납기로 같은 줄 (matchPoNone, 1.14.3)
    const none = src.noPo.filter(P.hasItem); const addNone = [];
    P.matchNone(none, base).forEach(m => { const e = m._id ? base.find(x => x._id === m._id) : null; const r = Object.assign({}, m); delete r._id;
      if (e) { used.add(e); diff(out, e, r, false); } else addNone.push(fresh(r)); });
    //   품번도 없는 줄: 거래처가 있으면 matchBare, 거래처도 없으면 (작업지시서 줄이 아님) 읽지 않음
    const bare = src.noPo.filter(r => !P.hasItem(r) && sv(r.customer).trim()); out.noItem = src.noPo.length - none.length - bare.length;
    matchBare(bare, base, used).forEach((e, i) => { if (e) diff(out, e, bare[i], false); else addNone.push(fresh(bare[i])); });
    // ③ PO 확정: 새 PO 줄과 PO 번호2 · 품번이 같은 ERP 의 PO 미정 줄이 하나뿐이고 그 키의 새 줄도 하나면 그 줄에 PO 번호 (작업지시서 정리 규칙: 한쪽이 PO 미정이면 Po No2 끼리)
    const K2 = ['po_no2', 'item_no']; const cand = new Map(), want = new Map();
    base.forEach(e => { if (used.has(e) || !P.isNone(e) || !sv(e.po_no2).trim() || !P.hasItem(e)) return; const k = P.kv(e, K2); let a = cand.get(k); if (!a) cand.set(k, a = []); a.push(e); });
    rest.forEach(r => { if (sv(r.po_no2).trim()) { const k = P.kv(r, K2); want.set(k, (want.get(k) || 0) + 1); } });
    rest.forEach(r => { const a = sv(r.po_no2).trim() ? (cand.get(P.kv(r, K2)) || []) : [];
      if (a.length === 1 && want.get(P.kv(r, K2)) === 1 && !used.has(a[0])) { used.add(a[0]); diff(out, a[0], r, true); } else out.add.push(fresh(r)); });
    out.add = out.add.concat(addNone);
    const ord = new Map(base.map((e, i) => [e, i])); out.upd.sort((a, b) => ord.get(a.e) - ord.get(b.e));
    // 시트에서 없어진 줄 (지난번에 있던 이름표) — ERP 수주는 지우지 않고 알리기만. PO 미정 줄이 PO 번호를 받은 것은 빼고
    if (Array.isArray(prev)) {
      const cur = new Map(); W.keysOf(src).forEach(k => { const s = k.join('\u0001'); cur.set(s, (cur.get(s) || 0) + 1); });
      const got = new Set(src.withPo.map(r => [sv(r.po_no2).trim(), sv(r.item_no).trim()].join('\u0001')));
      prev.forEach(k => { const s = k.join('\u0001'); const n = cur.get(s) || 0; if (n > 0) { cur.set(s, n - 1); return; }
        if (!k[0] && k[1] && got.has([k[1], k[2]].join('\u0001'))) return;
        out.gone.push((k[0] || k[1] || ERP.calc.poNone()) + ' ' + (k[2] || [k[4], k[3]].filter(Boolean).join(' '))); });
    }
    return out;
  };
  W.summary = (p) => ({ rows: p.rows, added: p.add.length, changed: p.upd.length, confirmed: p.upd.filter(u => u.confirm).length, same: p.same, skipped: p.skip.length, locked: p.locked, gone: p.gone.length, noItem: p.noItem });
  /** 반영 → 되돌리기 기록 { added: [_id], updated: [{ _id, before, after }] } */
  W.apply = function (plan) {
    const log = { added: [], updated: [] }; const t = DB.rows('po');
    plan.upd.forEach(u => { const before = {}, after = {};
      Object.keys(u.set).forEach(k => { before[k] = u.e[k]; const v = u.set[k]; if (v === '' || v === null || v === undefined) delete u.e[k]; else u.e[k] = v; after[k] = u.e[k]; });
      delete u.e._ex; log.updated.push({ _id: u.e._id, before, after }); });
    plan.add.forEach(r => { const row = Object.assign({ _id: F.uid() }, r); t.push(row); log.added.push(row._id); });
    if (plan.upd.length || plan.add.length) { DB.touch('po'); XL.po.lockPcs(); }
    return log;
  };
  /** 되돌리기: 넣은 줄은 지우고, 바꾼 칸은 전 값으로 — 그 뒤에 (사람 · 다른 PC 가) 다시 고친 칸은 그대로 → { removed, restored, kept } */
  W.undoLog = function (log) {
    const res = { removed: 0, restored: 0, kept: 0 }; const add = new Set((log && log.added) || []);
    const gone = DB.rows('po').filter(r => add.has(r._id)).map(r => r._id); if (gone.length) { DB.remove('po', gone); res.removed = gone.length; }
    ((log && log.updated) || []).forEach(u => { const e = DB.rows('po').find(r => r._id === u._id); if (!e) return; let any = false;
      new Set(Object.keys(u.before || {}).concat(Object.keys(u.after || {}))).forEach(k => {
        if (sv(e[k]) !== sv((u.after || {})[k])) { res.kept++; return; }
        const b = (u.before || {})[k]; if (b === undefined || b === null) delete e[k]; else e[k] = b; any = true; });
      if (any) res.restored++; });
    if (res.restored) DB.touch('po');
    return res;
  };

  // ---------------- 이 PC 의 파일 (서버) ----------------
  W.own = () => DB.mode === 'server' && !!(DB.ping && DB.ping.loopback);
  async function api(method, url, body) {
    const r = await fetch(url, Object.assign({ method, cache: 'no-store' }, body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}));
    const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; } return j;
  }
  W.status = async (keys) => (W.st = await api('GET', '/api/wo' + (keys ? '?keys=1' : '')));
  /** 파일 경로 · 켜기 (켜면 이 PC 가 맡음 = 설정 woPc) */
  W.set = async function (o) {
    const s = W.st = await api('PUT', '/api/wo', o);
    if (o.on === true) DB.setSetting('woPc', s.pc); else if (o.on === false && DB.setting('woPc', '') === s.pc) DB.setSetting('woPc', '');
    return s;
  };
  W.mine = (s) => !!s && sv(DB.setting('woPc', '')) === sv(s.pc);
  async function readFile() {
    const r = await fetch('/api/wo/file', { cache: 'no-store' });
    if (!r.ok) { const j = await r.json().catch(() => ({})); const e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
    return { buf: new Uint8Array(await r.arrayBuffer()), sig: r.headers.get('X-Wo-Sig') || '', hash: r.headers.get('X-Wo-Hash') || '', name: decodeURIComponent(r.headers.get('X-Wo-Name') || '') };
  }
  const sourceOf = (f) => { const src = W.pick(XL.analyze(XL.readBuf(f.buf), { file: f.name })); if (src.error) throw new Error(src.error); return src; };
  const rowLab = (r) => (sv(r.po_no).trim() || sv(r.po_no2).trim() || ERP.calc.poNone()) + ' ' + (sv(r.item_no).trim() || [sv(r.customer).trim(), sv(r.kind).trim(), sv(r.color2).trim()].filter(Boolean).join(' '));
  const note = (s) => [L('작업지시서 자동 반영', 'Tự áp dụng lệnh SX'), s.confirmed ? L('PO 확정 ', 'có PO ') + s.confirmed : '', s.skipped ? L('같은 수주로 보여 뺌 ', 'bỏ dòng giống đơn ') + s.skipped : '',
    s.gone ? L('시트에서 없어진 줄 ', 'dòng không còn trong sheet ') + s.gone : '', s.locked ? L('고친 칸 그대로 ', 'giữ ô đã sửa ') + s.locked : ''].filter(Boolean).join(' · ');
  /** 미리보기 (DB 를 바꾸지 않음) */
  W.preview = async function () {
    const s = await W.status(true); const f = await readFile(); const src = sourceOf(f); const plan = W.plan(src, s.keys);
    return { file: f.name, sheet: src.sheet, plan, sum: W.summary(plan) };
  };
  /** 반영: 한 번에 하나 (서버 claim = 반영 전 수주 백업) → 계획 → 반영 → 업로드 이력 → 저장 → 기록 (되돌리기용). opt.auto = 파일이 바뀌어서 (내용이 같으면 기록만) */
  W.run = async function (opt) {
    opt = opt || {}; if (W.busy) return null; W.busy = true;
    try {
      const s = await W.status(true); if (!s.file) throw new Error(L('작업지시서 파일을 고르세요', 'Hãy chọn file lệnh SX'));
      const f = await readFile();
      if (opt.auto && s.last && s.last.hash && s.last.hash === f.hash) { await api('POST', '/api/wo/done', { sig: f.sig, hash: f.hash, same: true }); return { same: true }; }
      const src = sourceOf(f);
      await api('POST', '/api/wo/claim', { sig: f.sig });
      let plan, sum, log;
      try {
        plan = W.plan(src, s.keys); sum = W.summary(plan); log = W.apply(plan);   // 계획과 반영은 같은 순간에 (그 사이 다른 PC 자료가 들어와 줄이 바뀌지 않게)
        if (sum.added || sum.changed) DB.add('uploads', { at: F.now(), kind: 'po', file: f.name, mode: 'auto', rows: sum.rows, added: sum.added, changed: sum.changed, note: note(sum) });
        await DB.flush();
      } catch (e) { await api('POST', '/api/wo/fail', { error: e.message }).catch(() => {}); throw e; }
      const result = Object.assign({}, sum, { skipList: plan.skip.map(x => rowLab(x.row) + ' = ' + rowLab(x.like)).slice(0, 30), goneList: plan.gone.slice(0, 30) });
      await api('POST', '/api/wo/done', { sig: f.sig, hash: f.hash, result, log, keys: W.keysOf(src) });
      W.notify(result, s.last && s.last.result);
      if ((sum.added || sum.changed) && ERP.onRemote) ERP.onRemote(['po']);   // 보고 있는 화면을 새로 (입력 중이면 '새로 고침' 링크)
      return result;
    } finally { W.busy = false; }
  };
  /** 알림: 반영한 것 · 새로 생긴 경고만 (같은 경고를 저장할 때마다 다시 띄우지 않게) */
  W.notify = function (res, prev) {
    const parts = [];
    if (res.added) parts.push(L('추가 ' + res.added + '줄', 'thêm ' + res.added + ' dòng'));
    if (res.changed) parts.push(L('바뀜 ' + res.changed + '줄', 'sửa ' + res.changed + ' dòng') + (res.confirmed ? L(' (PO 확정 ' + res.confirmed + ')', ' (có PO ' + res.confirmed + ')') : ''));
    if (parts.length) ERP.toast(L('작업지시서 → 수주 반영: ', 'Đã áp dụng lệnh SX → PO: ') + parts.join(' · '), 'ok');
    const fresh2 = (k) => (res[k] || []).filter(x => !((prev && prev[k]) || []).includes(x));
    const sk = fresh2('skipList'), gn = fresh2('goneList');
    if (sk.length) ERP.toast(L('같은 수주로 보여 넣지 않은 줄 (다른 수주이면 엑셀 업로드에서 "비슷한 줄도 넣기"): ', 'Dòng giống đơn có sẵn — chưa thêm (nếu là đơn khác: tải Excel, chọn "Thêm cả dòng giống"): ') + sk.join(', '), 'warn');
    if (gn.length) ERP.toast(L('작업지시서에서 없어진 줄 — ERP 수주는 그대로입니다 (필요하면 수주 관리에서 지우세요): ', 'Dòng không còn trong file lệnh SX — PO trong ERP giữ nguyên (xóa ở Đơn hàng nếu cần): ') + gn.join(', '), 'warn');
  };
  /** 되돌리기 (기록 하나) */
  W.undo = async function (at) {
    const h0 = await api('GET', '/api/wo/entry?at=' + encodeURIComponent(at));
    const r = W.undoLog(h0.log); DB.add('uploads', { at: F.now(), kind: 'undo', file: h0.name, mode: 'auto', rows: 0, removed: r.removed, changed: r.restored, note: L('작업지시서 자동 반영 되돌리기', 'Hoàn tác tự áp dụng lệnh SX') + (r.kept ? L(' · 그 뒤에 고친 칸 그대로 ', ' · giữ ô sửa sau đó ') + r.kept : '') });
    await DB.flush(); await api('POST', '/api/wo/undone', { at }); return r;
  };

  // ---------------- 자동 (1분마다 · 창으로 돌아올 때) ----------------
  const once = new Set(); const toastOnce = (k, msg, tone) => { if (once.has(k)) return; once.add(k); ERP.toast(msg, tone); };
  let laterT = null; const later = (ms) => { clearTimeout(laterT); laterT = setTimeout(() => { W.check().catch(() => {}); }, ms); };
  /** 확인 한 번: 켜져 있고 · 이 PC 가 맡았고 · 첫 반영을 했고 · 파일이 바뀌었고 · 저장이 끝났으면 (수정 시각 · 크기가 cfg.stable 동안 그대로) 반영 */
  W.check = async function () {
    if (!W.own() || W.busy) return null;
    let s; try { s = await W.status(); } catch (e) { return null; }
    if (!s.on || !s.file) return null;
    if (!s.exists) { toastOnce('missing:' + s.file, L('작업지시서 파일을 찾을 수 없습니다 — 엑셀 · 구글 연동 → 엑셀 업로드에서 다시 고르세요: ', 'Không tìm thấy file lệnh SX — chọn lại ở Excel · Google → Tải Excel: ') + s.file, 'warn'); return null; }
    if (!W.mine(s) || !s.last || s.last.sig === s.sig) { W.pend = null; return null; }   // 다른 PC 가 맡음 · 첫 반영 전 (미리보기 + 확인) · 이미 반영한 파일
    if (!W.pend || W.pend.sig !== s.sig) W.pend = { sig: s.sig, at: Date.now() };
    const wait = W.cfg.stable - (Date.now() - W.pend.at); if (wait > 0) { later(wait + 300); return null; }
    try { return await W.run({ auto: true }); }
    catch (e) {
      if (e.status === 409) { later(10000); return null; }   // 저장 중 · 다른 창이 반영 중
      api('POST', '/api/wo/fail', { error: e.message }).catch(() => {});
      toastOnce('err:' + e.message, L('작업지시서 자동 반영을 못 했습니다: ', 'Không tự áp dụng được file lệnh SX: ') + e.message, 'bad'); return null;
    }
  };
  W.start = function () {
    if (W.started || !W.own()) return; W.started = true;
    const tick = () => { W.check().catch(() => {}); };
    setTimeout(tick, 3000); const t = setInterval(tick, W.cfg.every); t.unref && t.unref(); window.addEventListener('focus', tick);
  };

  // ---------------- 화면: 엑셀 업로드 탭의 카드 (이 PC 에서만) ----------------
  const tm = (iso) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return String(iso); return F.today() === d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const resText = (r) => !r ? '' : [L('추가 ', 'Thêm ') + F.n(r.added || 0), L('바뀜 ', 'Sửa ') + F.n(r.changed || 0) + (r.confirmed ? L(' (PO 확정 ' + r.confirmed + ')', ' (có PO ' + r.confirmed + ')') : ''),
    r.skipped ? L('뺌 ', 'Bỏ ') + r.skipped : '', r.gone ? L('시트에서 없어짐 ', 'Mất khỏi sheet ') + r.gone : ''].filter(Boolean).join(' · ');
  const LAB = { date: () => L('수주일', 'Ngày đặt'), pcs: () => 'pcs', sets: () => 'set', cs: () => 'CT', due: () => L('납기', 'Ngày giao'), condition: () => L('조건', 'Điều kiện'), po_no: () => L('PO 번호', 'Số PO') };
  const val = (v) => (v === undefined || v === null || v === '' ? '–' : typeof v === 'number' ? F.n(v) : String(v));
  /** 미리보기 표: 추가 · 바뀜 · PO 확정 · 뺌 · 없어진 줄 */
  function prevTable(p) {
    const rows = [];
    p.plan.add.forEach(r => rows.push(['info', L('추가', 'Thêm'), rowLab(r), [r.customer, r.kind, r.sets !== undefined ? F.n(r.sets) + ' set' : '', r.due ? L('납기 ', 'giao ') + r.due : ''].filter(Boolean).join(' · ')]));
    p.plan.upd.forEach(u => rows.push([u.confirm ? 'ok' : 'neutral', u.confirm ? L('PO 확정', 'Có PO') : L('바뀜', 'Sửa'), rowLab(u.e), Object.keys(u.set).map(k => (LAB[k] ? LAB[k]() : k) + ' ' + val(u.e[k]) + ' → ' + val(u.set[k])).join(' · ')]));
    p.plan.skip.forEach(x => rows.push(['warn', L('뺌', 'Bỏ'), rowLab(x.row), L('있는 줄 ', 'dòng có sẵn ') + rowLab(x.like) + L(' 과 같은 수주로 보임', ' — giống đơn có sẵn')]));
    p.plan.gone.forEach(g => rows.push(['warn', L('시트에서 없어짐', 'Mất khỏi sheet'), g, L('ERP 수주는 그대로', 'PO trong ERP giữ nguyên')]));
    return rows.length ? ERP.simpleTable([{ label: L('구분', 'Loại'), render: x => ERP.chip(x[0], x[1]) }, { label: L('수주', 'PO'), render: x => x[2] }, { label: L('내용', 'Nội dung'), render: x => x[3] }], rows.slice(0, 200))
      : h('p', { class: 'help' }, L('바뀔 것이 없습니다 (수주가 작업지시서와 같음).', 'Không có gì thay đổi (PO đã khớp file lệnh SX).'));
  }
  W.card = function () {
    const box = h('div', { class: 'card', id: 'woCard', style: { marginBottom: '16px' } });
    const out = h('div');
    const draw = (s, err) => {
      box.replaceChildren(); const mine = W.mine(s); const other = s && s.on && !mine && sv(DB.setting('woPc', '')).trim();
      const fileIn = h('input', { class: 'inp', type: 'text', value: (s && s.file) || '', placeholder: L('예: D:\\업무\\작업지시서 정리.xlsx', 'VD: D:\\work\\lenh_sx.xlsx'), style: { flex: '1 1 360px', minWidth: '220px' } });
      const saveFile = async (f) => { try { draw(await W.set({ file: f })); ERP.toast(L('저장됨', 'Đã lưu'), 'ok'); } catch (e) { ERP.toast(e.message, 'bad'); } };
      const onBox = h('input', { type: 'checkbox', checked: !!(s && s.on && mine), disabled: !(s && s.file), onchange: async (e) => {
        try { const on = e.target.checked; const s2 = await W.set({ on }); draw(s2); if (on && !s2.last) await showPreview(true); } catch (x) { ERP.toast(x.message, 'bad'); draw(await W.status().catch(() => s)); } } });
      const last = s && s.last; const hist = (s && s.history) || []; const undoable = hist.find(x => !x.undone);
      ERP.put(box,
        h('div', { class: 'card-head' }, h('h3', { style: { margin: 0 } }, L('작업지시서 자동 반영', 'Tự áp dụng lệnh sản xuất')),
          s ? ERP.chip(s.on && mine ? 'ok' : other ? 'warn' : 'neutral', s.on && mine ? L('켜짐 · 이 PC', 'Bật · máy này') : other ? L('다른 PC 가 맡음: ', 'Máy khác: ') + other : L('꺼짐', 'Tắt')) : null),
        h('p', { class: 'help' }, L('이 PC 의 작업지시서 정리 파일 (작업지시서 시트) 이 바뀌면 1분 안에 수주에 반영합니다. 새 줄은 모든 칸을 넣고, 이미 있는 줄은 수량 (pcs · set · CT) · 납기 · 취소/보류만 바꿉니다 — 품목군 · 구분2 · 국가 · 비고 · 포장수량은 ERP 값 그대로. PO 미정 줄이 PO 번호를 받으면 그 줄에 넣고, 같은 수주로 보이는 줄 · 시트에서 지운 줄은 알리기만 합니다. 반영 전에 수주를 백업하고, 기록에서 되돌릴 수 있습니다.',
          'Khi file lệnh sản xuất (sheet 작업지시서) trên máy này thay đổi, ERP áp dụng vào PO trong 1 phút. Dòng mới: thêm đủ cột; dòng có sẵn: chỉ sửa số lượng (pcs · set · CT) · ngày giao · hủy/tạm dừng — nhóm hàng · loại 2 · nước · ghi chú · số đã đóng gói giữ theo ERP. Dòng chưa có PO nhận số PO thì điền vào dòng đó; dòng giống đơn có sẵn · dòng bị xóa khỏi sheet chỉ báo. Sao lưu PO trước khi áp dụng, có thể hoàn tác.')),
        err ? h('p', { class: 'help', style: { color: 'var(--bad, #b42318)' } }, err) : null,
        s ? h('div', { class: 'toolbar' }, fileIn, s.picker ? h('button', { class: 'btn', onclick: async () => { try { const r = await api('POST', '/api/wo/pick', {}); if (r.file) { fileIn.value = r.file; await saveFile(r.file); } } catch (e) { ERP.toast(e.message, 'bad'); } } }, L('파일 고르기…', 'Chọn file…')) : null,
          h('button', { class: 'btn', onclick: () => saveFile(fileIn.value) }, L('경로 저장', 'Lưu đường dẫn'))) : null,
        s ? h('div', { class: 'toolbar' }, h('label', { class: 'chk' }, onBox, ' ', L('자동 반영 켜기 (이 PC)', 'Bật tự áp dụng (máy này)')),
          s.file ? ERP.chip(s.exists ? 'neutral' : 'bad', s.exists ? L('파일 저장 ', 'File lưu ') + tm(s.mtimeMs ? new Date(s.mtimeMs).toISOString() : '') : L('파일 없음', 'Không thấy file')) : null) : null,
        s && last ? h('p', { class: 'help' }, L('마지막 반영 ', 'Lần áp dụng gần nhất ') + tm(last.at) + (last.result ? ' · ' + resText(last.result) : '') + (s.exists && last.sig !== s.sig && s.on && mine ? L(' · 바뀐 파일 반영 대기 중', ' · đang chờ áp dụng file mới') : '')) : null,
        s && s.on && mine && !last ? h('p', { class: 'help' }, ERP.chip('warn', L('아직 반영 전', 'Chưa áp dụng')), ' ', L('[지금 확인] 으로 미리 보고 반영하면 그다음부터 자동입니다.', 'Bấm [Kiểm tra ngay] để xem trước và áp dụng; sau đó sẽ tự động.')) : null,
        s && s.error ? h('p', { class: 'help', style: { color: 'var(--bad, #b42318)' } }, L('못 한 것 ', 'Lỗi ') + tm(s.error.at) + ': ' + s.error.msg) : null,
        s ? h('div', { class: 'toolbar' }, h('button', { class: 'btn primary', disabled: !s.exists, onclick: () => showPreview(false) }, L('지금 확인', 'Kiểm tra ngay')),
          undoable ? h('button', { class: 'btn', onclick: async () => {
            if (!(await ERP.confirm(L('작업지시서 자동 반영 (' + tm(undoable.at) + ' · ' + resText(undoable.result) + ') 을 되돌릴까요?\n넣은 줄은 지우고 바꾼 칸은 전 값으로 돌립니다. 그 뒤에 다시 고친 칸은 그대로 둡니다.', 'Hoàn tác lần tự áp dụng (' + tm(undoable.at) + ')?\nXóa dòng đã thêm, trả ô đã sửa về giá trị cũ (ô sửa sau đó giữ nguyên).')))) return;
            try { const r = await W.undo(undoable.at); ERP.toast(L('되돌렸습니다: 지움 ' + r.removed + '줄 · 돌림 ' + r.restored + '줄', 'Đã hoàn tác: xóa ' + r.removed + ' · trả lại ' + r.restored + ' dòng'), 'ok'); ERP.render(); } catch (e) { ERP.toast(e.message, 'bad'); } } }, L('마지막 반영 되돌리기', 'Hoàn tác lần gần nhất')) : null) : null,
        hist.length ? h('details', h('summary', L('반영 기록 ', 'Lịch sử ') + hist.length), ERP.simpleTable([{ label: L('시각', 'Lúc'), render: x => tm(x.at) }, { label: L('결과', 'Kết quả'), render: x => resText(x.result) }, { label: '', render: x => x.undone ? ERP.chip('neutral', L('되돌림', 'Đã hoàn tác')) : '' }], hist)) : null,
        out);
    };
    async function showPreview(first) {
      out.replaceChildren(h('p', { class: 'help' }, L('작업지시서 읽는 중…', 'Đang đọc file lệnh SX…')));
      let p; try { p = await W.preview(); } catch (e) { out.replaceChildren(h('p', { class: 'help', style: { color: 'var(--bad, #b42318)' } }, e.message)); return; }
      const go = h('button', { class: 'btn primary', disabled: !(p.sum.added || p.sum.changed) && !!(W.st && W.st.last), onclick: async () => {
        go.disabled = true; try { const r = await W.run({}); ERP.toast(L('반영했습니다: ', 'Đã áp dụng: ') + resText(r), 'ok'); out.replaceChildren(); draw(await W.status()); } catch (e) { go.disabled = false; ERP.toast(e.message, 'bad'); } } },
        first || !(W.st && W.st.last) ? L('반영하고 자동 반영 시작', 'Áp dụng và bắt đầu tự động') : L('지금 반영', 'Áp dụng ngay'));
      out.replaceChildren(h('div', { class: 'card', style: { marginTop: '12px' } },
        h('div', { class: 'card-head' }, h('h3', { style: { margin: 0 } }, L('미리보기', 'Xem trước') + ' — ' + p.file + ' · ' + p.sheet), h('div', { class: 'toolbar', style: { margin: 0 } }, go, h('button', { class: 'btn', onclick: () => out.replaceChildren() }, L('닫기', 'Đóng')))),
        h('p', { class: 'help' }, L(F.n(p.sum.rows) + '줄 중 추가 ' + p.sum.added + ' · 바뀜 ' + p.sum.changed + (p.sum.confirmed ? ' (PO 확정 ' + p.sum.confirmed + ')' : '') + ' · 같음 ' + p.sum.same + (p.sum.skipped ? ' · 같은 수주로 보여 뺌 ' + p.sum.skipped : '') + (p.sum.locked ? ' · ERP 에서 고친 칸 그대로 ' + p.sum.locked + '줄' : '') + (p.sum.noItem ? ' · 품번 없는 줄 (읽지 않음) ' + p.sum.noItem : ''),
          F.n(p.sum.rows) + ' dòng: thêm ' + p.sum.added + ' · sửa ' + p.sum.changed + (p.sum.confirmed ? ' (có PO ' + p.sum.confirmed + ')' : '') + ' · giống ' + p.sum.same + (p.sum.skipped ? ' · bỏ (giống đơn) ' + p.sum.skipped : '') + (p.sum.locked ? ' · giữ ô sửa ' + p.sum.locked : '') + (p.sum.noItem ? ' · không mã ' + p.sum.noItem : ''))),
        prevTable(p)));
    }
    W.status().then(s => draw(s)).catch(e => draw(null, e.message));
    return box;
  };
})();
