/* 행 합치기 (3-way merge) · 행 지문 · _id 맞추기 — 화면 (db.js, 9차: 다른 PC 와 저장이 겹칠 때) 과 서버 (cloudsync.js, 18차: 구글 드라이브 공유) 가 같이 쓴다.
   1.13.4: 예전에는 두 곳에 따로 있어 조금씩 달라졌다 (같은 _id 두 행 · 양쪽에 새로 생긴 같은 _id 의 겹침 수). 규칙을 바꿀 때는 여기만.
   브라우저: ERP.merge (core.js 다음, db.js 앞에서 부름) · Node: require('./app/js/merge.js') */
(function (root, factory) {
  const M = factory();
  if (typeof module === 'object' && module.exports) module.exports = M;
  else (root.ERP = root.ERP || {}).merge = M;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  /** 53-bit string hash (cyrb53) — 행 지문 = 행 JSON 의 해시 */
  function hash(s) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  const sig = (r) => hash(JSON.stringify(r));
  /** _id 가 없는 행 (손으로 고친 파일): 같은 내용이면 어느 PC 에서나 같은 id → 합칠 때 맞춰진다.
      같은 _id 가 또 나오면 뒤의 것은 _id~순번 (합칠 때 행이 사라지지 않고, 화면에서도 따로 고칠 수 있게). 행 객체를 고치고 rows 를 돌려준다 */
  function ensureIds(rows) {
    const seen = new Set();
    rows.forEach((r, i) => {
      if (!r || typeof r !== 'object') return;
      if (!r._id) r._id = 'x' + hash(JSON.stringify(r)).toString(36) + '_' + i;
      else if (seen.has(String(r._id))) r._id = String(r._id) + '~' + i;
      seen.add(String(r._id));
    });
    return rows;
  }
  /** _id (글자) → 지문. 기준 (base) 을 만든다 — 파일 (JSON) 에 둬도 키가 같게 늘 글자 */
  const sigMap = (rows, sigOf) => { const s = sigOf || sig; const m = new Map(); rows.forEach(r => m.set(String(r._id), s(r))); return m; };
  // ---- 1.18.1: 반장 일보 묶음 (사용자 2026-12-23 "직원들이 같은 날짜를 수량만 수정해서 다시 업로드하면 덮어씌울수있게 … 수량중복되서 입력되지 않게")
  const norm = (s) => String(s === null || s === undefined ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9가-힣]+/g, '');
  /** 반장 일보 하나 = 날짜 · 공정 · (포장이면 박스 포장 PK 인지) · 작업장 */
  const placeKey = (r) => r.date + '|' + r.process + '|' + (r.process === 'PCK' && r.machine === 'PK' ? 'PK' : '') + '|' + norm(r.workplace);
  const upKey = (r) => hash(placeKey(r)).toString(36);
  /** 올린 묶음 표시 _up = 시각(36진 9자리) + 아무 글자 2 + '.' + 일보 지문 (+ '.' + 같이 비운 박스 포장의 지문). 이미 있는 묶음보다 늘 뒤가 되게 한다 (PC 시계가 달라도) */
  function upStamp(rows, now) {
    let t = now || Date.now(); rows.forEach(r => { if (r._up) { const x = parseInt(String(r._up).slice(0, 9), 36); if (x >= t && x < t + 864e5 * 366) t = x + 1; } });
    const s = t.toString(36).padStart(9, '0') + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0'); return (r, box) => s + '.' + upKey(r) + (box ? '.' + upKey({ date: r.date, process: 'PCK', machine: 'PK', workplace: r.workplace }) : '');
  }
  /** 되돌리기: 되살아난 반장 일보 줄은 지금 올린 것으로 본다 (다른 PC 가 되돌린 줄을 고쳤어도 되살린 일보가 남게). now = 지금 줄, back = 되살릴 줄 */
  function restamp(now, back) { const have = new Set(now.map(r => String(r._id))); const up = upStamp(now.concat(back)); return back.map(r => (r.source === 'foreman' && !have.has(String(r._id)) ? Object.assign({}, r, { _up: up(r, !!String(r._up || '').split('.')[2]) }) : r)); }
  /** 두 PC 가 같은 일보를 따로 올려 둘 다 남으면 나중에 올린 것만. 표시가 없는 예전 줄 · 날짜나 작업장을 손으로 옮긴 줄은 건드리지 않는다 */
  function latestUp(rows) {
    const last = new Map(), k = new Map(); let two = false;
    rows.forEach(r => { if (!r || !r._up) return; const p = String(r._up).split('.'); if (p[1] !== upKey(r)) return; k.set(r, p); p.slice(1).forEach(key => { const o = last.get(key); if (o === undefined) last.set(key, p[0]); else if (o !== p[0]) { two = true; if (p[0] > o) last.set(key, p[0]); } }); });
    return two ? rows.filter(r => { const p = k.get(r); return !p || last.get(p[1]) === p[0]; }) : rows;
  }
  /** 한 PC 가 반장 일보를, 다른 PC 가 생산관리 파일 (누적 이력) 을 같은 날 따로 올린 경우: 반장 일보가 우선 — 이번에 새로 들어온 이력 줄만 뺀다 (맞춘 적 있는 줄은 그대로) */
  const dayKey = (r) => r.date + '|' + r.process + (r.process === 'PCK' && norm(r.division) === 'glass' ? '|Glass' : '');
  function foremanFirst(rows, base) {
    const fresh = (r) => base.get(String(r._id)) === undefined; const older = (r) => r && (r.source === 'history' || r.source === 'daily-report' || r.source === 'template') && fresh(r);
    if (!rows.some(older)) return rows;
    const days = new Set(rows.filter(r => r && r._up && r.source === 'foreman' && String(r._up).split('.')[1] === upKey(r)).map(dayKey)); return days.size ? rows.filter(r => !(older(r) && days.has(dayKey(r)))) : rows;
  }
  /** base = 마지막으로 맞춘 행 지문 (_id → 지문), local = 이 PC, remote = 다른 쪽 (서버 · 구글).
      한쪽만 바꾼 행은 바꾼 쪽, 둘 다 고친 행은 이 PC 내용 (conflicts), 한쪽이 지우고 다른 쪽이 고친 행은 고친 행을 남긴다.
      양쪽에 새로 생긴 같은 _id 는 이 PC 내용 (저장 답을 못 받은 경우 등 — 동시에 고친 증거가 없어 겹침으로 세지 않음).
      o.sig: 지문 함수 (서버는 행마다 한 번만 계산), o.adopt(l, r): 이 PC 는 그대로이고 다른 쪽이 고친 행 → 넣을 행 (기본 r. 화면은 l 을 r 로 고쳐 같은 객체를 씀 — 열린 편집 창)
      반환 {rows, conflicts, changed (다른 쪽 변경을 받은 행 수)} */
  function merge3(base, local, remote, o) {
    o = o || {}; const s = o.sig || sig, adopt = o.adopt || ((l, r) => r);
    const lm = new Map(); local.forEach(r => lm.set(String(r._id), r));
    const rIds = new Set(); const out = []; let conflicts = 0, changed = 0;
    remote.forEach(r => {
      const id = String(r._id); rIds.add(id); const b = base.get(id); const l = lm.get(id);
      if (!l) {
        if (b === undefined) { out.push(r); changed++; return; }        // 다른 쪽이 더함
        if (s(r) === b) return;                                          // 이 PC 가 지움
        conflicts++; changed++; out.push(r); return;                     // 이 PC 는 지웠는데 다른 쪽이 고침 → 고친 행을 남김
      }
      if (b === undefined) { out.push(l); return; }                      // 양쪽에 같은 _id 가 새로 생김 → 이 PC
      const ls = s(l);
      if (ls === b) { if (s(r) !== b) { out.push(adopt(l, r)); changed++; } else out.push(l); return; }   // 이 PC 는 그대로 → 다른 쪽 내용
      const rs = s(r); if (rs !== b && rs !== ls) conflicts++;           // 둘 다 고침 → 이 PC 내용
      out.push(l);
    });
    local.forEach(l => {
      const id = String(l._id); if (rIds.has(id)) return;
      const b = base.get(id);
      if (b === undefined) { out.push(l); return; }                      // 이 PC 가 더함
      if (s(l) !== b) { conflicts++; out.push(l); return; }              // 다른 쪽은 지웠는데 이 PC 가 고침 → 남김
      changed++;                                                         // 다른 쪽이 지움
    });
    return { rows: foremanFirst(latestUp(out), base), conflicts, changed };
  }
  return { hash, sig, ensureIds, sigMap, merge3, norm, placeKey, upStamp, latestUp, foremanFirst, restamp };
});
