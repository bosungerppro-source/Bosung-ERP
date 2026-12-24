/* 6차 재고 엔진 (Inventory engine / Bộ máy tồn kho)
   · items       통합 품목 마스터 (ECOUNT 품목등록) — ERP CODE 로 단계·제품군·분류를 자동 분리
   · stock_open  기초재고 (ECOUNT 재고현황, 범위 WH=창고 / FAC=공장 별 기준일)
   · stock_tx    재고 수불 (입고 IN · 출고 OUT · 이동 MOVE · 조정 ADJ)
   · 생산 반영   생산일보(prod_log)에서 계산한다 (설정 prodPost: off / in / in_bom). 저장하지 않으므로 같은 일보를 다시 올려도 중복되지 않는다.
   현재고(범위별) = 기초재고 + 기준일 다음 날부터의 수불·생산 반영.  C.stock() 는 예전(원부자재) 화면·AI 비서와 같은 모양으로 돌려준다. */
(function () {
  'use strict';
  const ERP = window.ERP, DB = ERP.db, C = ERP.calc, F = ERP.fmt;
  const num = C.num;
  const INV = ERP.inv = {};
  /** local date-time 'YYYY-MM-DD HH:MM' (upload log) */
  F.now = F.now || (() => { const d = new Date(); return F.today() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); });
  const EPS = 1e-6;
  const str = (v) => (v === undefined || v === null ? '' : String(v)).trim();
  const up = (v) => str(v).toUpperCase();
  const normName = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  INV.normName = normName;
  const r4 = (x) => Math.round((+x || 0) * 10000) / 10000;

  // ------------------------------------------------------------------ ERP CODE dictionary (built-in; code_dict table overrides)
  // 12차: 확인되지 않은 코드(guessed · 끝의 1)는 이름을 비워 둔다 — 짐작한 이름을 쓰지 않고 코드만 보인다. 이름은 사용자가 정한다 (코드 사전 · ERP CODE 설명 파일)
  // 1.7.1 (2026-10-21 사용자 확인): CM = 소모품 (Vật tư tiêu hao), WIP06·x6 · WIP15·25·35 · WIP11 · WIP21·31… · WIP55 = 부품 (Linh kiện)
  // g: 'mat' = 자재 단계 (2번째 칸 = 분류), 그 외는 2번째 칸 = 제품군
  const STAGES = [
    { code: 'RM', ko: '원재료', vi: 'Nguyên vật liệu', g: 'mat', etype: '원재료' },
    { code: 'SM', ko: '부자재', vi: 'Vật liệu phụ', g: 'mat', etype: '부재료' },
    { code: 'CM', ko: '소모품', vi: 'Vật tư tiêu hao', g: 'mat', etype: '부재료' },
    { code: 'WIP00', ko: '심 (리필)', vi: 'Lõi (refill)', proc: 'REF', etype: '반제품' },
    { code: 'WIP01', ko: '배럴', vi: 'Barrel', proc: 'INJ', etype: '반제품' },
    { code: 'WIP02', ko: '노즈콘', vi: 'Nose cone', proc: 'INJ', etype: '반제품' },
    { code: 'WIP03', ko: '홀더/플러그', vi: 'Holder/plug', proc: 'INJ', etype: '반제품' },
    { code: 'WIP04', ko: '스푼', vi: 'Spoon', proc: 'INJ', etype: '반제품' },
    { code: 'WIPx6', ko: '부품', vi: 'Linh kiện', proc: 'INJ', etype: '반제품', note: 'WIP06 + WIP16·26·36·46·56' },
    { code: 'WIPx5', ko: '부품', vi: 'Linh kiện', proc: 'INJ', etype: '반제품', note: 'WIP15·25·35' },
    // 1.13.16: 핫포일 스탬핑은 생산 공정이 아님 (사용자 "생산 품목에 넣지 않는다") — 스탬핑 배럴 단계는 공정 없음 (현장 재고 · 피벗에서 기타)
    { code: 'WIP11', ko: '부품', vi: 'Linh kiện', etype: '반제품' },
    { code: 'WIPx1', ko: '부품', vi: 'Linh kiện', etype: '반제품', note: 'WIP21 · 31 · … — 배럴(WIP01) 계열 (11차)' },
    { code: 'WIP55', ko: '부품', vi: 'Linh kiện', proc: 'ASM', etype: '반제품' },
    { code: 'WIP', ko: '조립 완료', vi: 'Hoàn thành lắp ráp', proc: 'ASM', etype: '반제품' },
    { code: 'SG', ko: '마니라 포장 완료', vi: 'Đã đóng gói Manila', proc: 'PCK', etype: '반제품' },
    { code: 'FG', ko: '박스 포장 완료', vi: 'Đã đóng thùng (thành phẩm)', proc: 'PCK', etype: '제품' },
  ];
  const EXTRA_STAGES = [{ code: 'ETC', ko: '기타 (ERP CODE 없음)', vi: 'Khác (không có ERP CODE)' }, { code: 'TEST', ko: '테스트 품목', vi: 'Mã thử nghiệm' }];
  const LINES = [
    ['MINI', '미니', 'Mini'], ['REG', '레귤러', 'Regular'], ['PEN', '펜슬', 'Pencil'], ['CPC', '클릭펜슬', 'Click pencil'], ['GLA', '유리용', 'Glass'], ['MARKER', '마커', 'Marker'],
    ['GRA', '', '', 1], ['MIX', '', '', 1]];
  const SUBS = [['SUP', '스매쉬업', 'Smash Up'], ['SIL', '실리', 'Silly Scents'], ['NEON', '', '', 1], ['PAS', '', '', 1], ['CLA', '', '', 1],
    ['CRA', '', '', 1], ['HF', '', '', 1], ['RB', '', '', 1], ['BRR', '', '', 1], ['BARREL', '', '', 1], ['NCONE', '', '', 1],
    ['SP', '', '', 1], ['HD', '', '', 1], ['ASSY', '', '', 1], ['SYS', '', '', 1], ['PBAG', '', '', 1]];
  const CATS = [
    ['RM', 'SCOIL', '향기오일', 'Tinh dầu mùi hương'], ['RM', 'PIG', '안료', 'Sắc tố / Bột màu'], ['RM', 'WAX', '왁스', 'Sáp'], ['RM', 'CHE', '화학물질', 'Hóa chất'], ['RM', 'OC', '유기화학물', 'Chất hữu cơ'],
    ['RM', 'IC', '무기화학물', 'Chất vô cơ'], ['RM', 'EP', '엔지니어링 플라스틱', 'Nhựa kỹ thuật'], ['RM', 'OIL', '', '', 1],
    ['SM', 'SL', '슬리브/칸막이', 'Vỏ bọc / Tấm ngăn'], ['SM', 'CT', '박스', 'Hộp / Thùng carton'], ['SM', 'PCASE', '플라스틱 케이스', 'Hộp nhựa / Khay nhựa'], ['SM', 'MNA', '마니라', 'Manila'],
    ['SM', 'SRP', '리드트레이 박스', 'Hộp khay đựng'], ['SM', 'INR', '인너박스', 'Hộp bên trong'], ['SM', 'PAP', '종이', 'Giấy'], ['SM', 'PVC', 'PVC 포장지', 'Màng bọc PVC'],
    ['SM', 'PAPER', '', '', 1], ['SM', 'SRT', '', '', 1], ['SM', 'LB', '', '', 1], ['SM', 'BLISTER', '', '', 1], ['SM', 'PAD', '', '', 1],
    ['SM', 'CDU', '', '', 1], ['SM', 'MANILA', '', '', 1],
    ['CM', 'LB', '', '', 1], ['CM', 'PET', '', '', 1], ['CM', 'HOTFOIL', '', '', 1], ['CM', 'INMAY', '', '', 1],
    ['CM', 'GLUE', '', '', 1], ['CM', 'TAPE', '', '', 1], ['CM', 'FILM', '', '', 1], ['CM', 'POF', '', '', 1], ['CM', 'FOIL', '', '', 1], ['CM', 'TP', '', '', 1]];

  const BUILTIN = (() => {
    const rows = [];
    STAGES.concat(EXTRA_STAGES).forEach((s, i) => rows.push({ level: 'stage', code: s.code, ko: s.ko, vi: s.vi, order: i + 1, guessed: !!s.guessed }));
    LINES.forEach((l, i) => rows.push({ level: 'line', code: l[0], ko: l[1], vi: l[2], order: i + 1, guessed: !!l[3] }));
    SUBS.forEach((l, i) => rows.push({ level: 'sub', code: l[0], ko: l[1], vi: l[2], order: i + 1, guessed: !!l[3] }));
    CATS.forEach((c, i) => rows.push({ level: 'cat', code: c[1], parent: c[0], ko: c[2], vi: c[3], order: i + 1, guessed: !!c[4] }));
    return rows;
  })();
  INV.BUILTIN_DICT = BUILTIN;
  INV.STAGES = STAGES; INV.EXTRA_STAGES = EXTRA_STAGES;
  const STAGE_IDX = new Map(STAGES.concat(EXTRA_STAGES).map(s => [s.code, s]));
  const LINE_SET = new Set(LINES.map(l => l[0]));

  /** merged dictionary: built-in + code_dict table (table wins). key = level|parent|code */
  INV.dict = () => DB.memo('inv.dict', ['code_dict'], () => {
    const m = new Map(); const key = (r) => r.level + '|' + (r.level === 'cat' ? (r.parent || '') : '') + '|' + up(r.code);
    BUILTIN.forEach(r => m.set(key(r), Object.assign({}, r)));
    DB.rows('code_dict').forEach(r => { if (!r.level || !r.code) return; const k = key(r); m.set(k, Object.assign({}, m.get(k) || {}, r)); });
    const lines = new Set(LINE_SET); m.forEach(r => { if (r.level === 'line') lines.add(up(r.code)); });
    return { m, lines };
  });
  /** 단계 코드 보이는 모양: 묶음 단계는 실제 코드로 (WIPx6 → WIP06·x6, WIPx5 → WIP15·25·35, WIPx1 → WIP21·31…) */
  INV.stageCodeShow = (c) => (c === 'WIPx6' ? 'WIP06·x6' : c === 'WIPx5' ? 'WIP15·25·35' : c === 'WIPx1' ? 'WIP21·31…' : c);
  const codeShow = (level, code) => (level === 'stage' ? INV.stageCodeShow(code) : code);
  /** label of a code: level = stage | line | sub | cat (cat needs parent stage).
      12차: 이름이 확인되지 않은 코드(guessed — ECOUNT 코드 설명에도 없고 사용자가 정하지도 않음)는 짐작한 이름 대신 코드만 보인다 */
  INV.label = function (level, code, parent) {
    if (!code) return ''; const D = INV.dict().m;
    const r = D.get(level + '|' + (level === 'cat' ? (parent || '') : '') + '|' + up(code)) || (level === 'cat' ? Array.from(D.values()).find(x => x.level === 'cat' && up(x.code) === up(code)) : null);
    if (!r || r.guessed) return codeShow(level, code);
    const t = ERP.lang === 'vi' ? (r.vi || r.ko) : (r.ko || r.vi); return t || codeShow(level, code);
  };
  /** short label for chips / cards: a long dictionary name (e.g. "반제품 펜조립 완료상태") falls back to the built-in short name (확인된 이름만); the full name stays in tooltips */
  const BUILTIN_IDX = new Map(BUILTIN.map(r => [r.level + '|' + (r.level === 'cat' ? (r.parent || '') : '') + '|' + r.code, r]));
  INV.labelShort = function (level, code, parent) {
    const full = INV.label(level, code, parent); const max = ERP.lang === 'vi' ? 20 : 9;
    if (String(full).length <= max || INV.isGuessed(level, code, parent)) return full;
    const b = BUILTIN_IDX.get(level + '|' + (level === 'cat' ? (parent || '') : '') + '|' + up(code)) || (level === 'cat' ? BUILTIN.find(r => r.level === 'cat' && r.code === up(code)) : null);
    if (b && !b.guessed) { const t = ERP.lang === 'vi' ? (b.vi || b.ko) : (b.ko || b.vi); if (t && t.length < String(full).length) return t; }
    return full;
  };
  INV.isGuessed = (level, code, parent) => { const r = INV.dict().m.get(level + '|' + (level === 'cat' ? (parent || '') : '') + '|' + up(code)); return !!(r && r.guessed); };
  INV.stageList = () => STAGES.map(s => s.code);
  /** 단계의 공정 (내장 사전: 심 → 리필 성형, 배럴 · 노즈콘 · 홀더 · 스푼 · 부품(x6 · x5) → 사출, 부품(WIP11 · x1) → 스탬핑, 부품(WIP55) · 조립 완료 → 조립, 마니라 · 박스 포장 → 포장) */
  INV.procOfStage = (st) => { const s = STAGES.find(x => x.code === st); return s && s.proc ? s.proc : ''; };
  /** 1.11.4: 현장 재고 대분류 이름 — 생산 일보의 품목군 이름 (사용자: "조립 Mini/Dial/Pencil/Click pencil", 일보 Dial → 제품군 REG) */
  INV.LINE_DIV = { MINI: 'Mini', REG: 'Dial', PEN: 'Pencil', CPC: 'Click pencil', GLA: 'Glass', MARKER: 'Marker' };
  INV.LINE_ORDER = ['MINI', 'REG', 'PEN', 'CPC', 'GLA', 'MARKER'];
  INV.lineDivName = (ln) => (ln ? INV.LINE_DIV[ln] || INV.label('line', ln) || ln : L('기타', 'Khác'));
  INV.stageInfo = (code) => STAGE_IDX.get(code) || STAGE_IDX.get('ETC');
  INV.stageName = (code) => INV.label('stage', code);
  /** 목록 · 필터용: 이름 · 코드 (여러 단계가 같은 이름 — 예: 부품 — 을 쓸 수 있어 코드를 같이 보인다). 이름이 없으면 코드만 */
  INV.stageTitle = (code) => { const n = INV.label('stage', code), c = INV.stageCodeShow(code); return !code ? '' : (n === c ? c : n + ' · ' + c); };

  // ------------------------------------------------------------------ 20차 (1.15.0): 현장 분류 = 공정 · 구분 · 품목군 — ERP CODE 를 쓰지 않는다
  // 사용자 2026-11-06: "사출현장재고따로 리필성형 현장재고 따로 조립현장재고 따로 포장 현장재고 따로" · "이카운터에서 가져온 erp코드는 무시하고 너가 만들어"
  // ERP CODE (단계 · 제품군 · 세부) 대신 ERP 가 가진 자료로 정한다. 앞의 것이 이긴다:
  //   공정  = 품목 기준 정보 '생산 공정' (사람) → 단위 세트 · 박스 (SET · CT = 포장) → 생산 일보 (전체 기간, 가장 많이 만든 공정)
  //           → 공장 자료의 역할 (색상별 BOM · 리필 규격 · 품목 구성) → 반제품 목록 CL → BOM 구조 (부모 · 자식) → 이름 낱말
  //           (ECOUNT BOM 줄의 비고 (사출 · 조립 · 포장 …) 는 쓰지 않는다 — 박스 BOM 은 모든 줄이 '포장' 이라 펜 · 부품까지 포장이 됨. 사용자 "erp코드는 무시")
  //   구분  = 사람 → 공장 자료의 역할 → 반제품 목록 CL → 사출 일보의 부품 이름 → 이름 낱말 (사출: 배럴 · 노즈콘 · 홀더 · 스푼 · 그 밖의 부품)
  //   품목군 = 사람 → 공장 자료 (색상별 BOM 품목군 · 리필 규격 구분 · 품목 구성 품목군) → 반제품 목록 CL → 생산 일보 품목군 → BOM 부모 · 자식 → 이름
  //   사출 일보가 묶음 이름 (Barrel · Holder …) 으로 여러 품목군을 만든 품목은 multi — 현장 카드가 생산 입고를 일보 줄의 품목군으로 나눈다 (INV.floorSplit)
  INV.FLOOR_KINDS = [
    { k: 'BARREL', proc: 'INJ', ko: '배럴', vi: 'Barrel' }, { k: 'NOSE', proc: 'INJ', ko: '노즈콘', vi: 'Nose cone' }, { k: 'HOLDER', proc: 'INJ', ko: '홀더', vi: 'Holder' },
    { k: 'SPOON', proc: 'INJ', ko: '스푼', vi: 'Spoon' }, { k: 'PART', proc: 'INJ', ko: '그 밖의 부품', vi: 'Linh kiện khác' },
    { k: 'CORE', proc: 'REF', ko: '심', vi: 'Lõi' },
    { k: 'ASSY', proc: 'ASM', ko: '조립품', vi: 'Hàng lắp ráp' }, { k: 'SUB', proc: 'ASM', ko: '부속품', vi: 'Phụ kiện' },
    { k: 'WRAP', proc: 'WRP', ko: '권취품', vi: 'Hàng quấn giấy' },
    { k: 'SET', proc: 'PCK', ko: '세트', vi: 'Bộ (set)' }, { k: 'BOX', proc: 'PCK', ko: '박스', vi: 'Thùng' }];
  const FK = new Map(INV.FLOOR_KINDS.map(k => [k.k, k]));
  INV.floorKindName = (k) => { const x = FK.get(k); return x ? L(x.ko, x.vi) : L('분류 안 됨', 'Chưa phân loại'); };
  const nk = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');
  /** 공정 이름 · 코드 → 공정 (사출 · INJ · Injection · Ép nhựa …). BOM 비고 '원료 kg (MRP 소요량)' 같은 글은 '' */
  INV.procOfText = (t) => { const n = nk(t); if (!n) return ''; const p = ERP.PROC.find(x => [x.id, x.ko, x.vi, x.en].some(v => nk(v) === n)); return p ? p.id : ''; };
  /** 글 (부품 이름 · 반제품 목록 CL · 품명) → 구분. 부품 낱말이 먼저 (REFILL CONTAINER = 그 밖의 부품) */
  INV.kindOfText = (t) => { const n = up(t); if (!n) return '';
    if (/CONTAINER|TUBE|PLUNGER|CONNECTOR|\bCAP\b|CLIP|ERASER/.test(n)) return 'PART';
    if (/REFILL|\bLEAD\b|\bCORE\b/.test(n)) return 'CORE';
    if (/HOLDER|PLUG/.test(n)) return 'HOLDER'; if (/SPOON/.test(n)) return 'SPOON'; if (/NOSE/.test(n)) return 'NOSE'; if (/BARREL/.test(n)) return 'BARREL'; return ''; };
  /** 글 (일보 품목군 · 공장 자료 품목군 · CL · 품명) → 품목군 (MINI · REG · PEN · CPC · GLA · MARKER) */
  INV.floorLine = (t) => { const c = up(t); if (INV.LINE_ORDER.includes(c)) return c;   // 품목군 코드 그대로 (품목 '현장 품목군' 고르기 값 — Codex 검토: GLA)
    if (/^PEEL/.test(normName(t))) return 'GLA';   // Peel = 종이 권취 연필 (1.13.13: 종이 권취 품목군 = Glass) — 리필 규격 '구분 Peel' 심도 Glass
    const d = INV.lineOfDiv(ERP.normDiv ? ERP.normDiv(t) : t); if (d) return d; const n = up(t); if (!n) return '';   // 1.13.15: Dial Mini = Mini · Regular = Dial
    if (/CLICK/.test(n)) return 'CPC'; if (/MINI/.test(n)) return 'MINI'; if (/GLASS/.test(n)) return 'GLA'; if (/MARKER/.test(n)) return 'MARKER';
    if (/\b(DIAL|REGULAR|BIC|FREEDOM)\b/.test(n)) return 'REG'; if (/PENCIL/.test(n)) return 'PEN'; return ''; };
  const NO_CLASS = Object.freeze({ proc: '', kind: '', line: '', multi: false, src: '' });
  /** 품목코드 → { proc, kind, line, multi, src } (모든 품목. 정하지 못하면 없음) */
  INV.floorClass = () => DB.memo('inv.fclass', ['items', 'prod_log', 'bom', 'bom_lines', 'semi_items', 'refill_specs', 'item_bom', 'code_map'], () => {
    const IT = INV.items(); const MAP = INV.codeMap(); const T = new Map();
    const t = (c) => { let o = T.get(c); if (!o) T.set(c, o = { logP: {}, logK: {}, logL: {}, role: {}, roleL: {}, semiK: '', semiL: '' }); return o; };
    const add = (m, k, w) => { if (k) m[k] = (m[k] || 0) + (w || 1); };
    const top = (m) => { let b = '', v = -Infinity; Object.keys(m || {}).forEach(k => { if (m[k] > v) { v = m[k]; b = k; } }); return b; };
    // 생산 일보 (전체 기간) — 재고 반영과 같은 품목 찾기 (코드 → 코드 연결)
    DB.rows('prod_log').forEach(r => { if (!r || !r.process || r.process === 'STP') return; const code = str(r.code); let it = (str(r.item) && IT.get(r.item)) || (code ? IT.get(code) : null);
      const src = code || str(r.part) || str(r.name); if (!it && src) { const mc = MAP.daily(r.process, r.division, src); if (mc) it = IT.get(mc); } if (!it) return;
      const q = Math.abs(C.qty(r)) || 1; const o = t(str(it.code)); add(o.logP, r.process, q);
      if (r.process === 'INJ') add(o.logK, INV.kindOfText(r.part || r.name || code) || 'PART', q); add(o.logL, INV.floorLine(r.division), q); });
    // BOM 줄 (부모 → 자식) — 구조만 쓴다 (비고는 안 씀)
    const kids = new Map(), pars = new Map();
    DB.rows('bom_lines').forEach(r => { const p = str(r.parent), c = str(r.child); if (!p || !c) return;
      (kids.get(p) || kids.set(p, []).get(p)).push(c); (pars.get(c) || pars.set(c, []).get(c)).push(p); });
    // 공장 자료: 색상별 BOM (조립품 · 심 · 노즈콘 · 배럴 · 홀더 · 스푼) · 리필 규격 (심) · 품목 구성 (박스)
    const role = (c, kind, ln) => { c = str(c); if (!c || c === '0') return; const o = t(c); add(o.role, kind); add(o.roleL, ln); };
    DB.rows('bom').forEach(r => { const ln = INV.floorLine(r.division); role(r.color_code, 'ASSY', ln); role(r.refill_code, 'CORE', ln); role(r.nose_code, 'NOSE', ln); role(r.barrel_code, 'BARREL', ln); role(r.holder, 'HOLDER', ln); role(r.spoon, 'SPOON', ln); });
    DB.rows('refill_specs').forEach(r => role(r.erp_code, 'CORE', INV.floorLine(r.kind)));
    DB.rows('item_bom').forEach(r => role(r.item, 'BOX', INV.floorLine(r.kind)));
    // 반제품 목록 CL-1 · CL-2 · CL-3 (예: Barrel / Barrel / MINI · Refill / Mini / V2 · Mini/Dial / Holder / Mini)
    DB.rows('semi_items').forEach(r => { const c = str(r.code); if (!c) return; const o = t(c); const cl = [r.cl1, r.cl2, r.cl3].map(str);
      o.semiK = cl.map(INV.kindOfText).find(Boolean) || ''; o.semiL = [cl[2], cl[1], cl[0]].map(INV.floorLine).find(Boolean) || ''; });
    const isSet = (it) => INV.unitN(it.unit) === 'SET';
    const kindFor = (proc, it, o, manualK) => {
      if (manualK && FK.has(manualK) && FK.get(manualK).proc === proc) return manualK;
      if (proc === 'INJ') { const inj = (k) => (k && FK.has(k) && FK.get(k).proc === 'INJ' ? k : ''); return inj(o && top(o.role)) || inj(o && o.semiK) || inj(o && top(o.logK)) || inj(INV.kindOfText(it.name)) || 'PART'; }
      if (proc === 'REF') return 'CORE'; if (proc === 'WRP') return 'WRAP'; if (proc === 'PCK') return isSet(it) ? 'SET' : 'BOX'; return 'ASSY'; };
    const out = new Map();
    IT.m.forEach((it, code) => { const o = T.get(code);
      let proc = INV.procOfText(it.proc), src = proc ? 'manual' : '';
      const step = (p, s) => { if (!proc && p) { proc = p; src = s; } };
      const mk = str(it.fkind); if (FK.has(mk)) step(FK.get(mk).proc, 'manual');   // 사람이 정한 구분 → 그 공정 (Codex 검토: 스푼으로 정하면 사출 · 스푼)
      // 단위가 세트 · 박스 (SET · CT) 인 현장 품목 = 포장 (마니라 세트 · 박스). ECOUNT BOM 비고가 '조립' 이어도 (세트 BOM 줄) 포장으로 본다
      if (/^(SET|CT)$/.test(INV.unitN(it.unit))) step('PCK', 'unit');
      if (o) { step(top(o.logP), 'log'); const rk = top(o.role); step(rk && FK.get(rk).proc, 'master'); step(o.semiK && FK.get(o.semiK).proc, 'semi'); }
      if (!proc) return;
      const manualL = INV.floorLine(it.fline); let line = manualL || (o && top(o.roleL)) || (o && o.semiL) || ''; let multi = false;
      if (!line && o) { const ls = Object.keys(o.logL).filter(Boolean); if (proc === 'INJ' && ls.length > 1) multi = true; else line = top(o.logL); }
      if (!line && !multi) line = INV.floorLine(it.name);
      out.set(code, { proc, kind: kindFor(proc, it, o, str(it.fkind)), line, multi, src });
    });
    // BOM 구조로 나머지: 부모가 조립품 · 권취품이면 부품 (심 이름이면 심), 부모가 사출 부품이면 같은 부품, 부모가 포장이면 조립품 (세트 단위면 세트), 자식만 있으면 조립품 · 세트
    const lineOf = (list) => { const m = {}; list.forEach(x => add(m, x.line)); return top(m); };
    for (let pass = 0; pass < 6; pass++) {
      let changed = 0;
      IT.m.forEach((it, code) => { if (out.has(code)) return;
        const ps = (pars.get(code) || []).map(p => out.get(p)).filter(Boolean), ks = (kids.get(code) || []).map(k => out.get(k)).filter(Boolean); let d = null;
        if (ps.length) { const ln = lineOf(ps) || INV.floorLine(it.name);
          if (ps.some(x => x.proc === 'ASM' || x.proc === 'WRP')) { const k = INV.kindOfText(it.name); d = k === 'CORE' ? { proc: 'REF', kind: 'CORE' } : { proc: 'INJ', kind: k || 'PART' }; d.line = ln; }
          else if (ps.some(x => x.proc === 'INJ')) d = { proc: 'INJ', kind: ps.find(x => x.proc === 'INJ').kind, line: ln };
          else if (ps.some(x => x.proc === 'PCK')) d = isSet(it) ? { proc: 'PCK', kind: 'SET', line: ln } : { proc: 'ASM', kind: 'ASSY', line: ln };
          if (d) d.src = 'bom_parent'; }
        if (!d && ks.length) d = Object.assign(isSet(it) ? { proc: 'PCK', kind: 'SET' } : { proc: 'ASM', kind: 'ASSY' }, { line: lineOf(ks) || INV.floorLine(it.name), src: 'bom_child' });
        if (!d) { const k = INV.kindOfText(it.name); if (k) d = { proc: FK.get(k).proc, kind: k, line: INV.floorLine(it.name), src: 'name' }; }
        if (d) { d.multi = false; if (INV.floorLine(it.fline)) d.line = INV.floorLine(it.fline); out.set(code, d); changed++; } });
      if (!changed) break;
    }
    // 1.18.2 (사용자 2026-12-23 "응, 고쳐줘"): 여러 색 조립품만 묶은 코드 (예: 24색 묶음) 는 조립품이 아니라 세트 — 안의 색연필이 부속품으로 나뉘지 않게.
    //   BOM 구조로만 정한 품목 (일보 · 공장 자료 · 사람이 정한 것은 그대로) · 단위가 비었을 때만. 그 묶음을 담은 코드는 박스
    const loose = (code, d) => d.proc === 'ASM' && /^bom_/.test(d.src) && !str((IT.get(code) || {}).unit), kidsOf = (code) => Array.from(new Set(kids.get(code) || []));
    const packs = []; out.forEach((d, code) => { if (!loose(code, d)) return; const ks = kidsOf(code); if (ks.length > 1 && ks.every(k => { const x = out.get(k); return x && (x.proc === 'ASM' || x.proc === 'WRP'); })) packs.push(code); });
    if (packs.length) { const ps = new Set(packs), box = []; out.forEach((d, code) => { if (loose(code, d) && kidsOf(code).some(k => ps.has(k))) box.push(code); });   // 묶음을 담은 코드 (묶음 두 개여도) = 박스
      packs.forEach(code => Object.assign(out.get(code), { proc: 'PCK', kind: 'SET' })); box.forEach(code => Object.assign(out.get(code), { proc: 'PCK', kind: 'BOX' })); }
    // 품목군이 빈 품목은 BOM 부모 · 자식의 품목군으로 채운다 (공정이 먼저 정해진 품목도 — Codex 검토: 이름이 RED 인 세트 = 자식 조립품의 Mini). 묶음 이름 (multi) 은 그대로
    for (let pass = 0; pass < 4; pass++) {
      let changed = 0;
      out.forEach((d, code) => { if (d.line || d.multi) return; const ln = lineOf((pars.get(code) || []).concat(kids.get(code) || []).map(x => out.get(x)).filter(x => x && x.line && !x.multi)); if (ln) { d.line = ln; changed++; } });
      if (!changed) break;
    }
    // 다른 조립품의 자식인 조립품 = 부속품 (사람이 정한 구분은 그대로)
    out.forEach((d, code) => { if (d.proc === 'ASM' && d.kind === 'ASSY' && !str((IT.get(code) || {}).fkind) && (pars.get(code) || []).some(p => { const x = out.get(p); return x && x.proc === 'ASM'; })) d.kind = 'SUB'; });
    return out;
  });
  INV.floorClassOf = (code) => INV.floorClass().get(code) || NO_CLASS;
  /** multi 품목 (사출 일보의 묶음 이름) 의 생산 입고를 일보 줄의 품목군으로: 품목코드 → Map(품목군 → 양) */
  INV.floorSplit = () => DB.memo('inv.fsplit:' + INV.prodMode() + ':' + calcSig(), ['prod_log', 'items', 'stock_open', 'bom', 'bom_lines', 'recipes', 'products', 'item_bom', 'materials', 'code_map', 'semi_items', 'refill_specs'], () => {
    const CL = INV.floorClass(); const byId = new Map(DB.rows('prod_log').map(r => [r._id, r])); const out = new Map();
    INV.prodPost().rows.forEach(p => { if (p.kind !== 'PROD') return; const c = CL.get(p.code); if (!c || !c.multi) return; const r = byId.get(p.ref); const ln = r ? INV.floorLine(r.division) : '';
      let m = out.get(p.code); if (!m) out.set(p.code, m = new Map()); m.set(ln, r4((m.get(ln) || 0) + p.qty)); });
    return out;
  });

  // ------------------------------------------------------------------ ERP CODE parser
  function stageOf(seg1) {
    const s = up(seg1); if (!s) return 'ETC';
    if (STAGE_IDX.has(s) && s !== 'WIPx6' && s !== 'WIPx5') return s;
    if (/^WIP[2-9]1$/.test(s)) return 'WIPx1';      // 11차: WIP21 · 31 … = 배럴(WIP01) 계열 (WIP11 은 위에서 그대로)
    if (/^WIP[0-9]6$/.test(s)) return 'WIPx6';
    if (/^WIP[1-9]5$/.test(s)) return 'WIPx5';      // WIP55 is matched exactly above
    if (s === 'FD') return 'FG';                     // 접두어 FD- 는 FG 오타로 본다 (자료 점검에 표시)
    if (/^T(\d+|T\d*|CT)$/.test(s)) return 'TEST';
    return 'ETC';
  }
  /** "SM-MNA-MINI-52-0708" -> {stage:'SM', cat:'MNA', line:'MINI', sub:''} */
  INV.parse = function (erp, itemCode) {
    const raw = str(erp); if (!raw) return { stage: 'ETC', line: '', sub: '', cat: '', segs: [] };
    const segs = raw.split('-').map(x => x.trim());
    const stage = stageOf(segs[0]);
    if (stage === 'TEST') return { stage, line: '', sub: '', cat: '', segs };
    const lines = INV.dict().lines; const s2 = up(segs[1]), s3 = up(segs[2]);
    const info = STAGE_IDX.get(stage) || {};
    let line = '', sub = '', cat = '';
    if (info.g === 'mat') {
      if (lines.has(s2)) { line = s2; cat = s3; } else { cat = s2; if (lines.has(s3)) line = s3; else sub = s3; }
    } else { line = s2; sub = s3; }
    // the remaining segments are normally the item code itself; a short code is not a sub-type
    if (itemCode && sub && up(itemCode).startsWith(sub) && sub.length >= 2 && /\d/.test(sub)) sub = '';
    return { stage, line, sub, cat, segs };
  };
  const TYPE_STAGE = { RAW: 'RM', PACK: 'SM', PART: 'WIP01', SEMI: 'WIP', FG: 'FG' };
  /** parsed info for an item row (uses stored fields first) */
  INV.info = function (m) {
    if (!m) return { stage: 'ETC', line: '', sub: '', cat: '' };
    if (m.stage) return { stage: m.stage, line: m.line || '', sub: m.sub || '', cat: m.cat || '' };
    if (m.erp_code) return INV.parse(m.erp_code, m.code);
    return { stage: TYPE_STAGE[m.type] || 'ETC', line: '', sub: '', cat: '' };
  };
  /** fill stage/line/sub/cat of an item row from its ERP CODE (mutates) */
  INV.classify = function (m) {
    const p = m.erp_code ? INV.parse(m.erp_code, m.code) : { stage: TYPE_STAGE[m.type] || 'ETC', line: '', sub: '', cat: '' };
    m.stage = p.stage; m.line = p.line || undefined; m.sub = p.sub || undefined; m.cat = p.cat || undefined;
    if (p.stage === 'TEST' && m.hidden === undefined) m.hidden = true;
    return m;
  };

  // ------------------------------------------------------------------ units / scopes
  INV.unitN = function (u) { const x = up(u); if (!x) return ''; if (x === 'KG' || x === 'KGS') return 'kg'; if (x === 'PCS' || x === 'PC' || x === 'EA' || x === 'CÁI') return 'PCS'; return x; };
  INV.unitShow = (u) => INV.unitN(u) || '';
  INV.scopeOf = function (v) {
    const s = String(v === undefined || v === null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/đ/gi, 'd').toLowerCase().trim();
    if (!s) return null;
    if (s === 'wh' || /창고|^kho|warehouse/.test(s)) return 'WH';
    if (s === 'fac' || /공장|xuong|san xuat|factory|^sx|production|외주|gia cong/.test(s)) return 'FAC';
    return null;
  };
  INV.kindOf = function (v) {
    const s = String(v === undefined || v === null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/đ/gi, 'd').toLowerCase().trim();
    if (!s) return null;
    if (/^(in|입고|nhap|nhap kho|receive)$/.test(s) || /입고|^nhap/.test(s)) return 'IN';
    if (/^(out|출고|xuat|xuat kho|ship)$/.test(s) || /출고|출하|^xuat/.test(s)) return 'OUT';
    if (/^(move|이동|chuyen|chuyen kho|transfer)$/.test(s) || /이동|chuyen/.test(s)) return 'MOVE';
    if (/^(adj|조정|dieu chinh|adjust)$/.test(s) || /조정|dieu chinh|실사/.test(s)) return 'ADJ';
    return null;
  };

  // ------------------------------------------------------------------ lookups
  INV.items = () => DB.memo('inv.items', ['items'], () => {
    const m = new Map(), u = new Map();
    DB.rows('items').forEach(r => { const c = str(r.code); if (!c) return; m.set(c, r); if (!u.has(c.toUpperCase())) u.set(c.toUpperCase(), r); });
    return { m, u, get: (c) => { const k = str(c); return m.get(k) || u.get(k.toUpperCase()) || null; } };
  });
  INV.item = (c) => INV.items().get(c);
  // 1.15.4: 대체 자재 (mat_alt) — 같은 자재 · 다른 수입지 코드. 양쪽으로 이어지고, 이어진 코드끼리 한 묶음 (A ↔ B, B ↔ C 면 A · B · C).
  //   소요량 계산 (MRP) · 생산 계획 모자랄 자재만 묶음의 남는 재고를 같이 센다 — 실제 재고 · 수불 · 안전재고 · 해외 주문은 코드마다 그대로
  INV.altGroups = () => DB.memo('inv.altGroups', ['mat_alt', 'items'], () => {
    const par = new Map(); const root = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
    const key = (c) => { const it = INV.item(c); return it ? str(it.code) : str(c); };   // 품목 코드 (대소문자) 로 맞춤
    (ERP.TABLES.mat_alt ? DB.rows('mat_alt') : []).forEach(r => { const a = key(r.code), b = key(r.alt); if (!a || !b || a === b) return;
      [a, b].forEach(x => { if (!par.has(x)) par.set(x, x); }); const ra = root(a), rb = root(b); if (ra !== rb) par.set(ra, rb); });
    const groups = new Map(); par.forEach((_, c) => { const r = root(c); let g = groups.get(r); if (!g) groups.set(r, g = []); g.push(c); });
    const of = new Map(); groups.forEach(g => { g.sort(); g.forEach(c => of.set(c, g)); });
    return of;   // 코드 → 묶음 (자기 포함, 코드 순)
  });
  /** 모자람을 같은 묶음의 남는 재고로 메움 (계산만). list: [{code, need, have}] — have = 그 코드가 지금 가진 양 (재고, 마이너스면 그만큼 더 모자람 — MRP 와 같음).
      같은 코드가 여러 줄이면 필요량을 합친다 (Codex 검토 2026-11-12 — 첫 줄만 보면 없는 재고를 빌려줌).
      남는 재고 = list 에 있는 코드는 have − need, 없는 코드는 stockOf(code). 줄마다 자기 재고를 먼저 쓰고, 모자란 만큼만 list 순서대로 빌림.
      돌려줌: Map 코드 → { from: [{code, qty}], got } */
  INV.altCover = function (list, stockOf) {
    const G = INV.altGroups(); const out = new Map(); if (!G.size) return out;
    const byCode = new Map(); (list || []).forEach(x => { if (!x || !x.code) return; const e = byCode.get(x.code); if (e) e.need += num(x.need); else byCode.set(x.code, { code: x.code, need: num(x.need), have: num(x.have) }); });
    const spare = new Map(); const spareOf = (c) => { if (!spare.has(c)) { const x = byCode.get(c); spare.set(c, Math.max(0, x ? x.have - x.need : num(stockOf ? stockOf(c) : 0))); } return spare.get(c); };
    // 단위가 같은 품목끼리만 (kg ↔ kg) — 단위가 다르거나 · 비었거나 · 품목 마스터에 없으면 이어 두어도 재고를 합치지 않는다 (INV.altBad 가 대체 자재 탭에 알림)
    const unitOf = (c) => { const it = INV.item(c); return it ? INV.unitN(it.unit) : null; };
    byCode.forEach(x => { const g = G.get(x.code); if (!g) return; let lack = x.need - x.have; if (!(lack > 1e-9)) return; const u = unitOf(x.code); if (!u) return;
      const from = []; g.forEach(c => { if (c === x.code || lack <= 1e-9 || unitOf(c) !== u) return; const s = spareOf(c); if (!(s > 1e-9)) return; const t = Math.min(s, lack); spare.set(c, s - t); lack -= t; from.push({ code: c, qty: t }); });
      if (from.length) out.set(x.code, { from, got: from.reduce((a, f) => a + f.qty, 0) }); });
    return out;
  };
  /** 재고를 합치지 않는 대체 자재 줄 (화면 알림): [{code, alt, why: 'missing' | 'unit', units: [a, b], miss: [코드]}] */
  INV.altBad = function () {
    const out = []; if (!ERP.TABLES.mat_alt) return out;
    DB.rows('mat_alt').forEach(r => { const a = str(r.code), b = str(r.alt); if (!a || !b) return;
      const ia = INV.item(a), ib = INV.item(b);
      if (!ia || !ib) { out.push({ code: a, alt: b, why: 'missing', miss: [!ia ? a : null, !ib ? b : null].filter(Boolean) }); return; }
      const ua = INV.unitN(ia.unit), ub = INV.unitN(ib.unit);
      if (!ua || !ub || ua !== ub) out.push({ code: a, alt: b, why: 'unit', units: [ua, ub] }); });
    return out;
  };
  /** RM items by normalized name (for recipe materials) */
  INV.rmByName = () => DB.memo('inv.rmByName', ['items', 'materials'], () => {
    const m = new Map();
    DB.rows('items').forEach(r => { const st = INV.info(r).stage; if (st !== 'RM') return; const k = normName(r.name); if (k && !m.has(k)) m.set(k, r); });
    // legacy material master names (EN/VN/KR) -> item with the same code
    const IT = INV.items();
    DB.rows('materials').forEach(r => { const it = IT.get(r.code); if (!it) return; [r.name_en, r.name_vn, r.name_kr].forEach(n => { const k = normName(n); if (k && !m.has(k)) m.set(k, it); }); });
    return m;
  });
  /** 1.15.5: 원료 이름 → 품목 (배합표 → 소요량 계산): 사용자가 연결한 것 (code_map raw — 코드 연결 · 원료 이름) 이 먼저, 그다음 이름이 같은 RM (rmByName).
      생산 반영 (postRows 의 rawItem) 과 같은 순서. 사용자 2026-11-13 "네, 고쳐줘": 배합표 CARMINE 6B 가 품목 표에서 먼저 나온 BIC 코드 BC6B 를 봐서 MRP 가 BIC 재고로 셈 */
  INV.rawByName = () => DB.memo('inv.rawByName', ['items', 'materials', 'code_map'], () => {
    const m = new Map(INV.rmByName()); const IT = INV.items();
    // INV.codeMap().raw 와 같은 줄을 고름 (같은 이름이 여러 줄이면 마지막 줄) → 그 품목이 없으면 이름으로 (생산 반영 rawItem 과 같음 — Codex 검토 2026-11-13)
    const last = new Map(); DB.rows('code_map').forEach(r => { if (!str(r.src) || !str(r.item)) return; if (r.kind === 'raw') last.set(normName(r.src), str(r.item)); });
    last.forEach((c, k) => { const it = IT.get(c); if (k && it) m.set(k, it); });
    return m;
  });
  /** 1.15.5: 배합표 원료 이름 중 원재료 여러 코드와 같은 이름 (또는 원료 연결이 있는 이름) — 배합표 탭에서 소요량 계산이 볼 코드를 고름.
      [{key, name, n (배합표 줄), cands: [품목], cur: 지금 보는 품목, link: code_map 줄 | null}] */
  INV.rawChoices = () => DB.memo('inv.rawChoices', ['recipes', 'items', 'materials', 'code_map'], () => {
    const names = new Map(); DB.rows('recipes').forEach(r => { const k = normName(r.material); if (!k) return; const e = names.get(k); if (e) e.n++; else names.set(k, { key: k, name: str(r.material), n: 1 }); });
    const byName = new Map(); DB.rows('items').forEach(r => { if (INV.info(r).stage !== 'RM') return; const k = normName(r.name); if (!k) return; const a = byName.get(k) || []; a.push(r); byName.set(k, a); });
    const links = new Map(); DB.rows('code_map').forEach(r => { if (r.kind === 'raw' && str(r.src) && str(r.item)) links.set(normName(r.src), r); });
    const cur = INV.rawByName(); const out = [];
    names.forEach(x => { const c = (byName.get(x.key) || []).slice(); const it = cur.get(x.key) || null; if (it && !c.some(y => y.code === it.code)) c.push(it);
      const link = links.get(x.key) || null; if (c.length < 2 && !link) return;
      out.push({ key: x.key, name: x.name, n: x.n, cands: c, cur: it, link, eff: !!(link && INV.item(link.item)) }); });   // eff = 연결한 품목이 있어 연결대로 셈
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
  /** 1.15.5: 원료 이름 → 품목 연결 (code_map raw) 저장 — 같은 이름 (대소문자 · 기호 무시) 줄이 있으면 그 줄들을 모두 고침 (줄이 늘지 않음 · 어느 줄이 이겨도 고른 코드, Codex 검토 2026-11-13) */
  INV.setRawLink = function (src, code, note) {
    const k = normName(src), c = str(code); if (!k || !c) return null;
    const ex = DB.rows('code_map').filter(r => r.kind === 'raw' && normName(r.src) === k);
    ex.forEach(r => { if (str(r.item) !== c) DB.update('code_map', r._id, { item: c }); });
    const row = ex.length ? ex[ex.length - 1] : DB.add('code_map', Object.assign({ kind: 'raw', src: str(src), item: c }, note ? { note } : {}));
    DB.ver.prod_log++;   // 생산 반영 진단도 다시 (p_stock.js saveMap 과 같음)
    return row;
  };

  /** 1.18.6 (사용자 "반제품 재고, 조립품 차감에는 영향을 주지 않는다"): 재고관리파일 (KHO NVL) 의 기초재고 · 입출고 줄은 원부자재 품목에만 센다 */
  const isFloorCode = (c) => { const m = INV.item(c); return !m || INV.groupOf(Object.assign({ m }, INV.info(m))) !== 'mat'; };
  INV.whSkip = (r) => (r.grp === 'wh' || r.src === 'wh') && isFloorCode(r.code);
  /** 현장 재고 품목의 창고 기준일: 재고관리파일이 기준일을 바꿨으면 현장 품목 기초재고의 날짜를 그대로 쓴다 */
  const floorWH = (op) => (op.max.WHX && op.date.WH === op.max.WHX && op.max.WHF ? op.max.WHF : op.date.WH);
  const openRows = () => DB.memo('inv.open', ['stock_open', 'items'], () => {
    // 11차: grp 'floor' = 현장 실사(TỒN KHO) 로 올린 공정 중 재고 — ECOUNT 기초재고(창고 · 공장)와 따로 모은다
    // 1.10.1: whl = 창고 입출고장 기초재고(grp 'wh') — 현장 실사가 있어도 공정 중 품목의 창고 재고는 이것으로 (외주에서 받아 창고에 있는 반제품)
    const by = { WH: new Map(), FAC: new Map() }, floor = new Map(), whl = new Map(), date = { WH: null, FAC: null, FLOOR: null, WHX: null, WHF: null }, n = { WH: 0, FAC: 0, FLOOR: 0 };
    const add = (m, r, c) => {
      const o = m.get(c) || { qty: 0, sets: null, pcs: null, unit: r.unit, name: r.name };
      o.qty += num(r.qty);
      if (r.sets !== undefined && r.sets !== null && r.sets !== '') o.sets = (o.sets || 0) + num(r.sets);
      if (r.pcs !== undefined && r.pcs !== null && r.pcs !== '') o.pcs = (o.pcs || 0) + num(r.pcs);
      m.set(c, o);
    };
    DB.rows('stock_open').forEach(r => {
      const c = str(r.code); if (!c) return; if (r.grp === 'wh' && r.date && (!date.WHX || r.date > date.WHX)) date.WHX = r.date; if (INV.whSkip(r)) return;
      const sc = r.grp === 'floor' ? 'FLOOR' : r.scope === 'FAC' ? 'FAC' : 'WH';
      add(sc === 'FLOOR' ? floor : by[sc], r, c); n[sc]++;
      if (sc === 'WH' && r.grp === 'wh') add(whl, r, c);
      if (r.date && (!date[sc] || r.date > date[sc])) date[sc] = r.date;
      if (sc === 'WH' && r.grp !== 'wh' && r.date && (!date.WHF || r.date > date.WHF) && isFloorCode(c)) date.WHF = r.date;
    });
    return { by, floor, whl, max: date, n };
  });
  /** 기초재고: 범위별 수량 + 기준일. 기준일은 설정(meta.openDate, 기초재고를 올릴 때 저장)이 이기고, 없으면 행 날짜의 최댓값 —
      행 하나를 나중 날짜로 더하거나 고쳐도 그 범위 전체의 기준일이 바뀌지 않는다. FLOOR = 현장 실사 기준일 (현장 실사 행이 있을 때만) */
  INV.opening = () => { const o = openRows(); const md = DB.meta.openDate || {};
    return { by: o.by, floor: o.floor, whl: o.whl, n: o.n, max: o.max, date: { WH: md.WH || o.max.WH, FAC: md.FAC || o.max.FAC, FLOOR: o.n.FLOOR ? (md.FLOOR || o.max.FLOOR) : null } }; };
  /** 현장 실사(공정 중 재고)를 올렸는가 */
  INV.floorActive = () => INV.opening().n.FLOOR > 0;
  /** 이 품목의 기준일 {WH, FAC}: 현장 실사가 있으면 공정 중 품목은 현장 실사일, 그 밖(원부자재 · 포장품)은 ECOUNT 기초재고 기준일.
      1.10.1: 공정 중 품목이라도 창고 입출고장에 있으면(외주에서 받아 창고에 있는 것) 창고 칸은 창고 입출고장 기준일 */
  INV.openDateFor = (m) => { const op = INV.opening(), d = op.date;
    if (!(d.FLOOR && m && INV.inProcess(m))) return { WH: m && isFloorCode(m.code) ? floorWH(op) : d.WH, FAC: d.FAC };
    return { WH: m.code && op.whl.has(str(m.code)) ? d.WH : d.FLOOR, FAC: d.FLOOR }; };
  /** 이동 전표 등 자동 수불의 날짜: 오늘 — 단, 오늘이 기초재고 기준일 이전 · 당일이면 기준일 다음 날 (기준일 당일 수불은 기초재고에 들어 있다고 보므로) */
  INV.suggestDate = () => { const od = INV.openDates(); const t = F.today(); return !od.any || t > od.any ? t : F.addDays(od.any, 1); };
  /** 계산 캐시 키에 넣는 값: 기초재고 기준일(현장 실사 포함) · 공정 단위 (설정만 바뀌어도 다시 계산되게) */
  const calcSig = () => { const d = INV.opening().date; return (d.WH || '') + '/' + (d.FAC || '') + '/' + (d.FLOOR || '') + '|' + ERP.PROC.map(p => p.id + ':' + (p.unit || '')).join(','); };
  /** {WH, FAC, FLOOR, any, first} opening dates (any · first = ECOUNT 기초재고 기준일 중 가장 늦은 · 이른 날) */
  INV.openDates = () => { const d = INV.opening().date; const arr = [d.WH, d.FAC].filter(Boolean).sort(); return { WH: d.WH, FAC: d.FAC, FLOOR: d.FLOOR, any: arr.length ? arr[arr.length - 1] : null, first: arr[0] || null }; };

  // ------------------------------------------------------------------ transaction effects
  /** signed effects of one transaction on the scopes: [[scope, qty], ...] */
  INV.effects = function (t) {
    const q = num(t.qty); const o = [];
    switch (t.kind) {
      case 'IN': o.push([t.to_scope || 'WH', q]); break;
      case 'PROD': o.push([t.to_scope || 'FAC', q]); break;
      case 'OUT': o.push([t.from_scope || 'WH', -q]); break;
      case 'USE': o.push([t.from_scope || 'FAC', -q]); break;
      case 'MOVE': o.push([t.from_scope || 'WH', -q]); o.push([t.to_scope || (t.from_scope === 'FAC' ? 'WH' : 'FAC'), q]); break;
      case 'ADJ': o.push([t.to_scope || t.from_scope || 'WH', q]); break;
      default: break;
    }
    return o;
  };
  /** does a dated effect on `scope` count after the opening stock? (same-day rows are part of the opening) */
  const counts = (date, scope, od) => { const d = od[scope]; return !d || !date || date > d; };
  INV.countsAfterOpen = (date, scope, item) => counts(date, scope, item ? INV.openDateFor(item) : INV.opening().date);

  // ------------------------------------------------------------------ 7차: 원부자재 / 생산현장 구분
  const MAT_STAGES = new Set(['RM', 'SM', 'CM']);
  /** 'mat' = 원부자재 (RM·SM·CM, 코드 없는 원재료·부재료) · 'floor' = 생산현장 (반제품·완제품) · 'test' */
  INV.groupOf = function (s) {
    const st = s && s.stage; if (MAT_STAGES.has(st)) return 'mat'; if (st === 'TEST') return 'test';
    if (st === 'ETC') { const m = s.m || s; const et = str(m && m.etype).replace(/[[\]]/g, ''); return /원재료|부재료|원자재|소모품/.test(et) ? 'mat' : 'floor'; }
    return 'floor';
  };
  INV.MAT_STAGES = ['RM', 'SM', 'CM'];
  INV.FLOOR_STAGES = ['WIP00', 'WIP01', 'WIP02', 'WIP03', 'WIP04', 'WIPx6', 'WIPx5', 'WIP11', 'WIPx1', 'WIP55', 'WIP', 'SG', 'FG'];
  // 1.15.6 (사용자 2026-11-25 "현장재고 마이너스로 표시안되게해줘 마이너스 수량이되면 그냥 0으로 표시되게 바꿔줘"):
  //   현장 재고 (groupOf 'floor') 의 재고 수량은 화면 · 엑셀 · 휴대폰 요약 · AI 비서에서 0 아래면 0 으로 보인다 (± 같은 흐름 숫자는 그대로).
  //   계산 (C.stock · 카드 칸의 품목군 합 · 생산 계획 · 소요량) 은 바뀌지 않는다 — 보이는 숫자만. 원부자재는 그대로 (마이너스가 보임)
  INV.isFloorRow = (s) => !!s && INV.groupOf(s) === 'floor';
  /** 보이는 재고 수량: 현장 재고는 0 아래면 0 (s = 재고 줄, v = 그 줄의 수량 — bal · by.WH · by.FAC · 기초 · set · pcs) */
  INV.showQty = (s, v) => (typeof v === 'number' && v < -EPS && INV.isFloorRow(s) ? 0 : v);
  /** 계산은 0 아래인데 0 으로 보이는 현장 재고 품목 (창고+공장 합계 기준) */
  INV.floorZero = (s) => INV.isFloorRow(s) && !!s && s.bal < -EPS;
  // 11차: 배럴 계열 = WIP01 + WIP11 + WIP21 · 31 … (WIPx1). 조립품(WIP) = 심(WIP00) + 배럴 계열 + 노즈콘(WIP02) + 그 밖의 WIP0x 부품
  INV.BARREL_STAGES = ['WIP01', 'WIP11', 'WIPx1'];
  INV.isBarrel = (st) => INV.BARREL_STAGES.includes(st);
  // 11차: 공정 중 재고 = WIP 단계 (마니라 · 박스 포장은 아님). 현장 실사(TỒN KHO)를 올리면 이 단계는 현장 실사 기준일 · 수량을 쓴다
  INV.WIP_STAGES = ['WIP00', 'WIP01', 'WIP02', 'WIP03', 'WIP04', 'WIPx6', 'WIPx5', 'WIP11', 'WIPx1', 'WIP55', 'WIP'];
  const WIP_SET = new Set(INV.WIP_STAGES);
  /** 공정 중 품목인가 (단계 코드 · 품목 행 · 재고 행 모두 받음) */
  INV.inProcess = (x) => WIP_SET.has(typeof x === 'string' ? x : INV.info(x).stage);

  // ------------------------------------------------------------------ 7차: 코드 연결 (생산일보 코드 · 원료 이름 → ECOUNT 품목코드)
  const mk3 = (proc, div, src) => up(proc) + '|' + normName(div) + '|' + normName(src);
  INV.codeMap = () => DB.memo('inv.codeMap', ['code_map'], () => {
    const daily = new Map(), raw = new Map();
    DB.rows('code_map').forEach(r => { if (!str(r.src) || !str(r.item)) return; if (r.kind === 'raw') raw.set(normName(r.src), str(r.item)); else daily.set(mk3(r.proc, r.div, r.src), str(r.item)); });
    return {
      n: daily.size + raw.size,
      daily: (proc, div, src) => daily.get(mk3(proc, div, src)) || daily.get(mk3(proc, '', src)) || daily.get(mk3('', div, src)) || daily.get(mk3('', '', src)) || null,
      raw: (name) => raw.get(normName(name)) || null,
    };
  });
  /** ERP 품목군(일보 division) → ERP CODE 제품군 */
  INV.lineOfDiv = function (div) {
    const d = normName(div);
    if (!d) return ''; if (/^MINI/.test(d)) return 'MINI'; if (/^(PENCIL|PEN|LEAD)$/.test(d) || d === 'PEEL') return 'PEN'; if (/^(DIAL|REGULAR|REG|BIC|FREEDOM|FD)/.test(d)) return 'REG';
    if (/^(CLICK|CPCL|CPLEAD|CP)/.test(d)) return 'CPC'; if (/^GLASS/.test(d)) return 'GLA'; if (/^MARKER/.test(d)) return 'MARKER'; return '';
  };
  const digits = (c) => String(c || '').replace(/\D/g, '');
  /** how close two item codes are by their digits (shared tail + same leading series digit) */
  function digitScore(a, b) {
    const x = digits(a), y = digits(b); if (!x || !y) return 0;
    let k = 0; while (k < x.length && k < y.length && x[x.length - 1 - k] === y[y.length - 1 - k]) k++;
    const lead = x.replace(/^0+/, '')[0]; return Math.min(k, 3) + (lead && y[0] === lead ? 1 : 0);
  }
  INV.digitScore = digitScore;
  /** items grouped by stage|line (for suggestions and the assembly BOM builder) */
  const byStageLine = () => DB.memo('inv.bySL', ['items', 'code_dict'], () => {
    const m = new Map(); DB.rows('items').forEach(r => { if (r.hidden) return; const inf = INV.info(r); const k = inf.stage + '|' + (inf.line || ''); let a = m.get(k); if (!a) m.set(k, a = []); a.push(r); }); return m;
  });
  const toks = (v) => String(v || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z0-9]+/).filter(t => t.length >= 2);
  const LINE_WORD = { MINI: 'MINI', PEN: 'PENCIL', REG: 'REGULAR', CPC: 'CLICK', GLA: 'GLASS', MARKER: 'MARKER' };
  /** pick the best item of the given stages within a product line for a part/colour name. returns {code, name, conf:'high'|'review'|'none', how, cands} */
  function pickPart(stages, line, name, sub, ref, shared) {
    const SL = byStageLine(); const nn = normName(name);
    for (const stg of stages) {
      const c = SL.get(stg + '|' + line) || []; if (!c.length) continue;
      const same = nn ? c.filter(x => normName(x.name) === nn) : [];
      if (same.length) {
        const sc = same.map(x => [x, digitScore(ref, x.code) + (sub && up(INV.info(x).sub) === up(sub) ? 1 : 0)]).sort((a, b) => b[1] - a[1]);
        const best = sc[0]; const tie = sc.length > 1 && sc[1][1] === best[1];
        return { code: best[0].code, name: best[0].name, conf: tie ? 'review' : 'high', how: same.length === 1 ? 'name' : 'name+code', cands: sc.slice(0, 6).map(x => x[0].code) };
      }
    }
    // a single (shared) part for the whole product line, e.g. MINI HOLDER, MINI SPOON
    for (const stg of stages) { const c = (SL.get(stg + '|' + line) || []); if (c.length === 1) return { code: c[0].code, name: c[0].name, conf: 'high', how: 'shared', cands: [c[0].code] }; }
    // several parts in the line, one of them named after the line ("PENCIL HOLDER")
    for (const stg of stages) { const c = (SL.get(stg + '|' + line) || []); const w = LINE_WORD[line]; if (c.length > 1 && w) { const hit = c.filter(x => toks(x.name).includes(w)); if (hit.length === 1) return { code: hit[0].code, name: hit[0].name, conf: shared ? 'high' : 'review', how: 'line-name', cands: c.slice(0, 6).map(x => x.code) }; } }
    const pool = stages.flatMap(stg => SL.get(stg + '|' + line) || []);
    if (!pool.length) return null;   // this product line has no such part at all
    const sc = pool.map(x => [x, digitScore(ref, x.code)]).filter(x => x[1] >= 3).sort((a, b) => b[1] - a[1]);
    return { code: '', name: '', conf: 'none', how: 'none', cands: sc.slice(0, 6).map(x => x[0].code) };
  }
  INV.pickPart = pickPart;
  const PART_OF_INJ = { BARREL: 'WIP01', NOSECONE: 'WIP02', NOSE: 'WIP02', HOLDER: 'WIP03', PLUG: 'WIP03', BACKPLUG: 'WIP03', CASE: 'WIP03', SPOON: 'WIP04' };
  /** 1.13.15 (사용자 2026-10-28 사출 생산일보 "품명은 barrel 은 wip01 spoon 은 wip04 erp code 와 매칭 … 색상명은 barrel blue 이면 bom에서 검색해서 코드와 erp코드 매칭"):
   *  사출 부품 (품명) + 품목군 (종류품명) + 색상명 → 품목. 단계 = PART_OF_INJ, 계열 = 품목군, 품목 이름 = 색. 같은 색이 여럿이면 Dial barrel 은 BR 계열 (사용자 "BR 계열").
   *  색 칸이 비었거나 원료 이름 (PP · PS · HDPE …, 사용자 "pp/ps/hdpe는 무시") 이면 색 없는 부품 (홀더 · 케이스) 만: 이름에 계열 · 부품이 든 품목 → 부품 이름 그대로인 품목 → 그 계열에 하나뿐인 품목.
   *  → { item } 또는 { why: 'part' (단계 모르는 부품) · 'none' (품목에 없는 색) · 'many' (cands) · 'raw' (색 칸이 원료 이름) · 'nocolor' } */
  const RAW_WORD = /^(PP|PS|GPPS|HIPS|HDPE|LDPE|ABS|PE|PVC|PET)(WHITE|NATURAL)?$/;   // 22차: PPWHITE = 색을 안 넣은 원료
  // 22차 (반장 사출 파일): 색 이름 견주기 — 꼬리말 ([Nose cone] · (BIC)) 을 떼고 LIGHT · L.T = LT. 그래도 없으면 한 글자만 다른 색 하나 (첫 글자가 같을 때만: YELLOW 와 F.YELLOW 를 섞지 않게)
  const colorKey = (s) => normName(String(s || '').replace(/CLASSIC|클래식|NEON|네온|PASTEL|파스텔/gi, ' ').replace(/[\[(（][^\])）]*[\])）]?/g, ' ')).replace(/^LIGHT(?=.)/, 'LT');
  const oneOff = (a, b) => { if (a === b || a[0] !== b[0] || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; let x = a.length - 1, y = b.length - 1; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; } return x - i <= 0 && y - i <= 0; };
  const INJ_FIXED = [{ part: 'CASE', div: 'PENCIL25', color: /^(VIOLET|PURPLE)$/, code: '04-1421-0-900' }];   // 사용자 2026-12-22 (25색 가방, PURPLE PLASTIC CASE — 부자재라 일보에 코드만 적고 재고에는 넣지 않음)
  INV.injItem = function (part, div, color) {
    const fx = INJ_FIXED.find(f => f.part === normName(part) && f.div === normName(div) && f.color.test(normName(color))); const fi = fx && INV.items().get(fx.code); if (fi) return { item: fi };
    const stg = PART_OF_INJ[normName(part)]; if (!stg) return { why: 'part' };
    const line = INV.lineOfDiv(div); let c = byStageLine().get(stg + '|' + line) || []; const col = normName(color);
    // 클릭펜슬은 같은 색이 클래식 · 네온 · 파스텔에 — 색 칸에 적으면 그 종류에서만 찾는다 (다른 종류로 넣지 않게)
    if (line === 'CPC' && stg === 'WIP01') { const sr = (String(color + ' ' + div).match(/CLASSIC|클래식|NEON|네온|PASTEL|파스텔/i) || [''])[0].toUpperCase(); const pre = { CLASSIC: 'CPBCL', '클래식': 'CPBCL', NEON: 'CPBNO', '네온': 'CPBNO', PASTEL: 'CPBPS', '파스텔': 'CPBPS' }[sr]; if (pre) c = c.filter(x => String(x.code).toUpperCase().startsWith(pre)); }
    if (col && !RAW_WORD.test(col)) {
      const ck = colorKey(color); let hit = /[\[(（]/.test(String(color)) ? c.filter(x => normName(x.name) === col) : [], typo = false;
      if (!hit.length) hit = c.filter(x => (ck ? colorKey(x.name) === ck : normName(x.name) === col));   // 꼬리말만 다른 같은 색이 둘이면 헷갈리는 것 (many)
      if (!hit.length && ck) { hit = c.filter(x => oneOff(ck, colorKey(x.name))); typo = hit.length > 0; }
      if (hit.length === 1) return typo ? { item: hit[0], typo: true } : { item: hit[0] };
      if (hit.length > 1) { const br = line === 'REG' && stg === 'WIP01' ? hit.filter(x => /^BR/i.test(String(x.code))) : []; if (typo && new Set(hit.map(x => colorKey(x.name))).size > 1) return { why: 'many', cands: hit.map(x => x.code) }; return br.length === 1 ? (typo ? { item: br[0], typo: true } : { item: br[0] }) : { why: 'many', cands: hit.map(x => x.code) }; }
      return { why: 'none' };
    }
    const pn = normName(part); const w = LINE_WORD[line];
    const bare = w ? c.filter(x => { const n = normName(x.name); return n === w + pn || n === pn + w; }) : []; if (bare.length === 1) return { item: bare[0] };   // 22차: BARREL PENCIL (색 없는 연필대) — Graphite Pencil - Barrel 과 헷갈리지 않게
    const named = w ? c.filter(x => toks(x.name).includes(w) && normName(x.name).includes(pn)) : []; if (named.length === 1) return { item: named[0] };
    const own = c.filter(x => normName(x.name) === pn); if (own.length === 1) return { item: own[0] };
    if (c.length === 1) return { item: c[0] };
    return { why: col ? 'raw' : 'nocolor' };
  };
  /** suggestions for a daily-report code that is not an item code */
  INV.suggestDaily = function (proc, div, src, name, remark) {
    const out = []; const add = (r, conf, how) => { if (r && r.code && !out.some(x => x.code === r.code)) out.push({ code: r.code, name: r.name, conf, how }); };
    const line = INV.lineOfDiv(div); const IT = INV.items();
    // the report remark "BM:BM01012" names the assembled pen → its line / sub
    const pm = String(remark || '').match(/BM\s*:\s*([A-Z0-9-]+)/i); const parent = pm ? IT.get(pm[1]) : null; const pinf = parent ? INV.info(parent) : null;
    if (proc === 'REF') { const p = pickPart(['WIP00'], (pinf && pinf.line) || line, name, pinf && pinf.sub, src); if (p && p.code) add(IT.get(p.code), p.conf, p.how); if (p && p.cands) p.cands.forEach(c => add(IT.get(c), 'review', 'code')); }
    else if (proc === 'INJ') { const stg = PART_OF_INJ[normName(src)]; if (stg) { const c = byStageLine().get(stg + '|' + line) || []; const w = LINE_WORD[line]; const named = w ? c.filter(x => toks(x.name).includes(w)) : [];
      if (c.length === 1) add(c[0], 'high', 'shared'); else if (named.length === 1) add(named[0], stg === 'WIP03' || stg === 'WIP04' ? 'high' : 'review', 'line-name'); c.slice(0, 5).forEach(x => add(x, 'review', 'line')); } }
    else if (proc === 'ASM' || proc === 'WRP') { const p = pickPart(['WIP', 'WIP55'], line, name, '', src); if (p && p.code) add(IT.get(p.code), p.conf === 'high' ? 'review' : p.conf, p.how); }
    else if (proc === 'PCK') { const k = normName(src); DB.rows('items').forEach(r => { const st = INV.info(r).stage; if ((st === 'SG' || st === 'FG') && k.length >= 4 && normName(r.erp_code).includes(k)) add(r, 'review', 'erp'); }); }
    INV.search(src, 4).forEach(r => add(r, 'review', 'search'));
    if (name && name !== src) INV.search(name, 3).forEach(r => add(r, 'review', 'search'));
    return out.slice(0, 6);
  };
  const RAW_SYN = { PP: ['POLYPROPYLENE', 'PP'], HDPE: ['HDPE', 'HIGHDENSITY'], LDPE: ['LDPE', 'LOWDENSITY'], GPPS: ['GPPS', 'POLYSTYRENE'], ABS: ['ABS'], PS: ['POLYSTYRENE'], PE: ['POLYETHYLENE'], PVC: ['PVC'] };
  /** suggestions for a raw-material name (recipe material / injection resin): synonyms, shared words, word starts */
  INV.suggestRaw = function (name) {
    const k = normName(name); if (!k) return [];
    const rm = DB.rows('items').filter(r => !r.hidden && INV.info(r).stage === 'RM');
    const syn = RAW_SYN[k]; const qt = Array.from(new Set(toks(name)));
    const sc = rm.map(r => {
      const rt = toks(r.name); let v = 0;
      if (normName(r.code) === k) v += 6;
      if (syn && syn.some(w => (w.length <= 4 ? rt.includes(w) : normName(r.name).includes(w)))) v += 5;
      qt.forEach(t => { if (rt.includes(t)) v += t.length >= 4 ? 2 : 1; else if (t.length >= 5 && rt.some(x => x.length >= 5 && x.slice(0, 5) === t.slice(0, 5))) v += 1; });
      return [r, v];
    }).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    if (!sc.length) return [];
    const top = sc[0][1]; const unique = sc.length === 1 || sc[1][1] < top;
    return sc.slice(0, 6).map((x, i) => ({ code: x[0].code, name: x[0].name, conf: i === 0 && unique && top >= 5 ? 'high' : 'review', how: 'name' }));
  };

  // ------------------------------------------------------------------ 7차: 조립 BOM 자동 구성 (ECOUNT 품목코드로). 1.13.16: 스탬핑 BOM 은 없앰 (핫포일 스탬핑은 생산 공정이 아님) — 배럴은 배럴 (WIP01) 에서만
  const ROLES = [
    { role: 'refill', st: ['WIP00'], old: 'refill_code', ko: '심 (리필)', vi: 'Lõi' }, { role: 'barrel', st: ['WIP01'], old: 'barrel_code', ko: '배럴', vi: 'Barrel' },
    { role: 'nose', st: ['WIP02'], old: 'nose_code', ko: '노즈콘', vi: 'Nose cone' }, { role: 'holder', st: ['WIP03'], old: 'holder', ko: '홀더', vi: 'Holder' }, { role: 'spoon', st: ['WIP04'], old: 'spoon', ko: '스푼', vi: 'Spoon' }];
  INV.ASM_ROLES = ROLES;
  INV.roleName = (role) => { const r = ROLES.find(x => x.role === role); return r ? L(r.ko, r.vi) : role; };
  /** proposals for every assembled pen (WIP · WIP55). Existing BOM lines are reported, never overwritten here. */
  INV.asmPlan = () => DB.memo('inv.asmPlan', ['items', 'bom', 'bom_lines', 'code_dict'], () => {
    const old = new Map(); DB.rows('bom').forEach(b => { const c = up(b.color_code); if (c && !old.has(c)) old.set(c, b); });
    const have = new Map(); DB.rows('bom_lines').forEach(l => { const p = str(l.parent); if (!p) return; let a = have.get(p); if (!a) have.set(p, a = []); a.push(l); });
    const out = [];
    DB.rows('items').forEach(m => {
      if (m.hidden) return; const inf = INV.info(m); if (!(inf.stage === 'WIP' || inf.stage === 'WIP55')) return;
      const ob = old.get(up(m.code)); const parts = [];
      ROLES.forEach(R => {
        if (ob && R.old && !str(ob[R.old])) return;   // the example BOM says this pen has no such part
        const pk = pickPart(R.st, inf.line, m.name, inf.sub, m.code, R.role === 'holder' || R.role === 'spoon'); if (!pk) return;
        parts.push(Object.assign({ role: R.role }, pk));
      });
      const ex = have.get(m.code) || [];
      const conf = !parts.length ? 'none' : parts.every(p => p.conf === 'high') ? 'high' : parts.some(p => p.conf === 'high') ? 'part' : (parts.some(p => p.conf === 'review') ? 'review' : 'none');
      out.push({ parent: m.code, name: m.name, stage: inf.stage, line: inf.line, sub: inf.sub, parts, conf, existing: ex.length, auto: ex.length > 0 && ex.every(l => l.src === 'auto') });
    });
    return out;
  });
  /** write the proposals of the given parents into bom_lines (src 'auto'). onlyHigh: skip parts that need review. Manual BOMs are kept unless force. */
  INV.applyAsm = function (parents, opt) {
    opt = opt || {}; const plan = new Map(INV.asmPlan().map(x => [x.parent, x])); const pick = opt.pick || {};
    const lines = DB.rows('bom_lines'); const drop = []; const add = []; let done = 0, skipped = 0;
    parents.forEach(pc => {
      const x = plan.get(pc); if (!x) return;
      const cur = lines.filter(l => str(l.parent) === pc);
      if (cur.some(l => l.src !== 'auto') && !opt.force) { skipped++; return; }
      const kids = x.parts.map(p => ({ role: p.role, code: pick[pc + '|' + p.role] !== undefined ? pick[pc + '|' + p.role] : ((p.conf === 'high' || (!opt.onlyHigh && p.conf === 'review')) ? p.code : '') })).filter(k => k.code);
      if (!kids.length) { skipped++; return; }
      cur.forEach(l => drop.push(l._id));
      kids.forEach(k => add.push({ parent: pc, child: k.code, qty: 1, src: 'auto', note: INV.roleName(k.role) }));
      done++;
    });
    if (drop.length) DB.remove('bom_lines', drop);
    if (add.length) DB.addMany('bom_lines', add);
    return { done, skipped, lines: add.length };
  };

  // ------------------------------------------------------------------ production postings (computed from prod_log)
  INV.prodMode = () => { const v = DB.setting('prodPost', 'in_bom'); return v === 'off' || v === 'in' ? v : 'in_bom'; };
  INV.PROD_MODES = () => [{ v: 'in_bom', label: L('생산량 입고 + BOM 현장 부품 차감 (원부자재 제외)', 'Nhập SX + trừ linh kiện hiện trường theo BOM (không trừ NVL)') }, { v: 'in', label: L('생산량만 입고', 'Chỉ nhập sản lượng') }, { v: 'off', label: L('반영 안 함', 'Không cập nhật') }];
  /** 11차: 원부자재(원재료 · 부자재 · 소모품)인가 — 생산 반영은 이 품목을 절대 차감하지 않는다 */
  const isMatItem = (it) => !!it && INV.groupOf(Object.assign({ m: it }, INV.info(it))) === 'mat';

  function bomIndex() {
    return DB.memo('inv.bomIdx', ['bom', 'bom_lines', 'recipes', 'products'], () => {
      const byColor = new Map(), byRefill = new Map(), byRetail = new Map(), lines = new Map(), rec = new Map(), prod = new Map();
      DB.rows('bom').forEach(b => {
        const cc = up(b.color_code); if (cc && !byColor.has(cc)) byColor.set(cc, b);
        const rf = up(b.refill_code); if (rf && !byRefill.has(rf)) byRefill.set(rf, b);
        const rt = str(b.retail_no); if (rt) { let a = byRetail.get(rt); if (!a) byRetail.set(rt, a = []); a.push(b); }
      });
      DB.rows('products').forEach(p => { const c = up(p.code); if (c && !prod.has(c)) prod.set(c, p); });
      DB.rows('bom_lines').forEach(l => { const p = str(l.parent); if (!p) return; let a = lines.get(p); if (!a) lines.set(p, a = []); a.push(l); });
      DB.rows('recipes').forEach(r => { const c = up(r.code); let a = rec.get(c); if (!a) rec.set(c, a = []); a.push(r); });
      return { byColor, byRefill, byRetail, lines, rec, prod };
    });
  }
  /** 24차 (1.17.2): 수주 품번과 BOM 코드가 다른 같은 제품 (사용자 2026-12-22 "연결해줘 같은거다"). 품번에 BOM 이 직접 있으면 그것이 먼저 */
  INV.BOM_SAME = { '8805085': 'BIC' };
  INV.bomCode = (code) => { const c = str(code), t = INV.BOM_SAME[c]; const ln = bomIndex().lines; return t && !ln.has(c) && ln.has(t) ? t : c; };
  /** 1.17.2: 조립품 1자루 = 핫포일 1개 (사용자 "조립수량으로 계산한다"). 제품군 · 세부 → 핫포일 코드. MARLIN 등 다른 다이알 · 클릭 펜슬은 이 핫포일을 쓰지 않는다 */
  INV.FOILS = ['R-200', 'R-201', 'R-203', 'R-204', 'R-205', 'R-206', 'R-209'];
  INV.foilOf = (line, sub) => { const s = up(sub);
    if (line === 'MINI') return s === 'SIL' || s === 'SUP' ? 'R-203' : 'R-201';
    if (line === 'PEN') return s === 'SIL' ? 'R-205' : s === 'NEON' ? 'R-206' : 'R-204';
    if (line === 'REG') return s === 'BIC' ? 'R-209' : !s || s === 'CRA' ? 'R-200' : '';
    return ''; };
  /** one-level components of an item for a production row. kids: [{code, per, basis:'main'|'pcs'|'set', raw?}] */
  function bomOf(item, proc, diag) {
    const B = bomIndex(); const code = item.code; const C0 = up(code); const st = INV.info(item).stage;
    const custom = B.lines.get(code) || B.lines.get(C0) || B.lines.get(INV.bomCode(code));
    if (custom && custom.length) return { src: 'custom', kids: custom.map(l => ({ code: str(l.child), per: num(l.qty || 1) * (1 + num(l.loss) / 100), basis: 'main' })) };
    // assembled pen (color code) -> parts
    const b = B.byColor.get(C0); const p = B.prod.get(C0);
    if ((proc === 'ASM' || proc === 'WRP' || st === 'WIP' || st === 'WIP55') && (b || p)) {
      const src = b || p; const parts = b ? [b.nose_code, b.refill_code, b.barrel_code, b.holder, b.spoon] : [p.nose_code, p.refill_code, p.barrel_code];
      return { src: 'color', kids: parts.filter(Boolean).map(x => ({ code: str(x), per: 1, basis: 'pcs' })), ref: src.color_code || src.code };
    }
    // refill (core) -> recipe of its color
    if (proc === 'REF' || st === 'WIP00') {
      const rb = B.byRefill.get(C0); const rr = rb ? (B.rec.get(up(rb.color_code)) || []) : [];
      if (rr.length) return { src: 'recipe', kids: rr.map(r => ({ raw: r.material, per: num(r.coef) / 1000, basis: 'pcs' })), ref: rb.color_code };
    }
    // finished / manila-packed item -> one pencil of every colour per set
    if (proc === 'PCK' || st === 'FG' || st === 'SG') {
      let rows = B.byRetail.get(code), alt = null;
      if (!rows && ERP.bomFor) { const bf = ERP.bomFor(code); rows = bf.rows; if (rows && rows.length && bf.key && bf.key !== code) alt = bf.key; }
      rows = rows || [];
      if (rows.length) {
        if (alt && diag) { diag.similar = diag.similar || new Map(); diag.similar.set(code, alt); }   // 같은 품번 BOM 이 없어 비슷한 품번의 색상 구성을 썼다 (진단에 표시)
        return { src: alt ? 'retail-similar' : 'retail', kids: rows.map(r => ({ code: str(r.color_code), per: 1, basis: 'set' })), ref: alt || undefined };
      }
    }
    return null;
  }

  /** compute postings for prod_log-like rows. returns {rows, diag}. rows: stock_tx-like objects with kind PROD / USE
      11차: BOM 으로 차감하는 것은 현장 재고(반제품 · 완제품)뿐 — 원재료 · 부자재 · 소모품(사출 수지 · 배합표 원료 · BOM 의 부자재)은 절대 차감하지 않고 diag.matSkip 에만 남긴다.
      현장 실사가 있으면 공정 중 품목은 현장 실사일 다음 날부터, 그 밖의 품목은 ECOUNT 기초재고 기준일 다음 날부터 반영한다. */
  INV.postRows = function (prodRows, opt) {
    opt = opt || {};
    const mode = opt.mode || INV.prodMode(); const od = INV.opening().date; const IT = INV.items(); const rmBy = INV.rmByName(); const MAP = INV.codeMap();
    const diag = { mode, open: od.FAC || od.WH || od.FLOOR || null, openFloor: od.FLOOR || null, considered: 0, before: 0, beforeFloor: 0, prod: 0, use: 0, mapped: 0, resin: 0,
      notItem: new Map(), noBom: new Map(), noConv: new Map(), missingPart: new Map(), rawUnmatched: new Map(), matSkip: new Map(), matProd: new Map(), setPass: new Map(), sgNoBom: new Map(), similar: new Map(), bomSrc: {} };
    // 원료 이름 → RM 품목: 사용자가 연결한 것(code_map raw)이 먼저, 그다음 이름이 같은 RM (차감하지 않고 진단에 이름만 쓴다)
    const rawItem = (name) => { const c = MAP.raw(name); const a = c ? IT.get(c) : null; return a || rmBy.get(normName(name)) || null; };
    const out = [];
    if (mode === 'off') return { rows: out, diag };
    const openDate = [od.FAC, od.WH, od.FLOOR].filter(Boolean).sort()[0];
    if (!openDate) { diag.noOpen = true; return { rows: out, diag }; }
    const bump = (m, k, q) => { const o = m.get(k) || { n: 0, qty: 0 }; o.n++; o.qty += q || 0; m.set(k, o); };
    const procOf = (id) => ERP.PROC.find(x => x.id === id);
    /** 이 품목의 기준일 다음 날인가 (현장 실사 품목은 현장 실사일) */
    const after = (date, it) => counts(date, 'FAC', INV.openDateFor(it));
    /** 재고 품목: 일보의 재고 품목코드(item, 예: 포장 일보의 완제품 코드) → 코드 → 코드 연결(code_map) */
    const itemOf = (r) => { const code = str(r.code); const pck = r.process === 'PCK', real = (x) => (x && x.src === 'wh' ? null : x);   // 1.18.6: 재고관리파일이 만든 품목은 생산 일보의 품목으로 쓰지 않는다
      let item = (str(r.item) && real(IT.get(r.item))) || (code ? real(IT.get(code)) : null), mapped = false;
      const src = code || str(r.part) || str(r.name);
      if (!item && src) { const mc = MAP.daily(r.process, r.division, src); if (mc) { item = IT.get(mc); mapped = !!item; } }
      if (!item && code && r.process === 'ASM') item = IT.get(ERP.cpCode(code)) || null;   // 1.18.5: 예전 버전 PC 가 올린 클릭 펜슬 코드 (끝 A) 도 같은 품목으로 센다 (코드 연결이 먼저)
      // 1.18.6: 등록된 제품이 없어도 그 번호의 BOM 이 있으면 포장한 만큼 조립품을 뺀다 (재고관리파일을 올렸든 안 올렸든 같게). 제품 자체는 입고하지 않음
      if (!item && code) { const w = IT.get(code), B = bomIndex().lines;
        if (pck && (B.get(code) || B.get(up(code)) || B.get(INV.bomCode(code)))) item = { code: w ? w.code : code, name: w ? w.name : r.name, unit: 'CT', _bomOnly: !w, _noStock: true };
        else if (w) item = Object.assign({}, w, { _noBom: true }); }   // BOM 이 없으면 알림 (matProd) 만 — 차감하지 않음
      return { item, src, mapped }; };
    // 1.13.9: 일보가 직접 만든 SG(마니라 세트) — 이 SG 만 박스 포장에서 예전처럼 차감한다 (아래 setPass)
    const madeSG = new Set(); (prodRows || []).forEach(r => { if (!r || !r.date || r.date <= openDate) return; const it = itemOf(r).item; if (it && INV.info(it).stage === 'SG') madeSG.add(it.code); });
    (prodRows || []).forEach(r => {
      if (!r || !r.date) return;
      if (r.process === 'STP') return;   // 1.13.16: 핫포일 스탬핑은 생산이 아님 — 재고에 넣지 않고 해결할 항목에도 없음 (예전 자료 · 다른 PC 의 일보)
      if (r.date <= openDate) { diag.before++; return; }
      diag.considered++;
      const { item, src, mapped } = itemOf(r); if (mapped) diag.mapped++;
      const pcs = C.qty(r); const P = procOf(r.process); const setProc = r.process === 'PCK' || (P && P.unit === 'set');
      const base0 = { date: r.date, scope: 'FAC', proc: r.process, ref: r._id, src: 'daily:' + (r.process || '') + ':' + r.date };
      // injection: the resin weight written on the report is NOT deducted (11차: 원재료는 생산 반영으로 건드리지 않는다) — only noted
      const resin = () => {
        if (mode !== 'in_bom' || r.process !== 'INJ' || !str(r.raw_material) || !(num(r.raw_kg) > 0)) return;
        if (item && bomIndex().lines.get(item.code)) return;
        const rm = rawItem(r.raw_material); bump(diag.matSkip, rm ? rm.code : str(r.raw_material), num(r.raw_kg));
      };
      if (!item) { bump(diag.notItem, (r.process || '') + '|' + str(r.division) + '|' + (src || '(' + L('코드 없음', 'không mã') + ')'), pcs); resin(); return; }
      // 1.10.2: 원부자재(원재료 · 부자재 · 소모품)에는 생산량을 입고하지 않는다 — 창고 입출고장에 완제품 번호로 적힌 포장 카톤이 원부자재 품목이 되어
      //         같은 번호의 포장 일보와 겹친다. 진단(matProd)에만 일보 수량(포장은 set)을 남기고, BOM 현장 부품 차감은 예전처럼 한다.
      const matIt = isMatItem(item) || !!item._noStock;
      if (item._bomOnly) bump(diag.notItem, (r.process || '') + '|' + str(r.division) + '|' + src, pcs); else if (matIt) bump(diag.matProd, item.code, setProc ? num(r.ok_qty) : pcs);
      if (item._noBom) { resin(); return; }
      const unit = INV.unitN(item.unit); const spc = num(item.set_per_ct), pps = num(item.pcs_per_set);
      let sets = setProc ? num(r.ok_qty) : (pps ? pcs / pps : null);
      let mainQ = null;
      if (unit === 'CT') mainQ = num(r.ok_ct) > 0 ? num(r.ok_ct) : ((sets !== null && spc) ? sets / spc : null);   // 일보에 박스(CT) 실적이 있으면 그대로
      else if (unit === 'SET') mainQ = sets;
      else if (unit === 'kg') mainQ = num(r.weight_kg) || null;
      else mainQ = pcs;
      // 1.13.10: 포장 (set 공정) 은 박스 수를 몰라도 (CT당 set · 일보 CT 없음) 포장 set 으로 셀 수 있는 BOM 차감 (세트 안 조립품 · 세트 구성) 은 한다 — 박스 입고만 못 함 (noConv)
      const noMain = mainQ === null || !isFinite(mainQ);
      if (noMain) { if (!matIt) bump(diag.noConv, item.code, setProc ? num(r.ok_qty) : pcs); if (!(setProc && sets > 0)) { resin(); return; } }
      else if (!mainQ) { resin(); return; }   // 양품 0 (전부 불량 · 시험 사출)
      const base = base0;
      if (matIt || noMain) { /* 입고하지 않음 (위 matProd · noConv) */ }
      else if (after(r.date, item)) { out.push(Object.assign({ kind: 'PROD', to_scope: 'FAC', code: item.code, name: item.name, qty: r4(mainQ), unit: INV.unitShow(item.unit) }, base)); diag.prod++; }
      else diag.beforeFloor++;   // 현장 실사일 이전 생산 — 실사 수량에 이미 들어 있다
      if (mode !== 'in_bom') return;
      if (r.process === 'INJ' && !bomIndex().lines.get(item.code)) { resin(); return; }
      const bm = bomOf(item, r.process, diag);
      if (!bm || !bm.kids.length) { if (!matIt && !noMain) bump(diag.noBom, item.code, mainQ); return; }
      diag.bomSrc[bm.src] = (diag.bomSrc[bm.src] || 0) + 1;
      // 1.13.9 · 1.13.10: 포장 일보에는 박스(완제품) 코드만 적힌다 — 박스 BOM 의 세트(SG · 마니라)는 같은 포장에서 만들어 바로 박스에 들어가므로 세트는 빼지 않고
      //   (세트를 만든 일보가 없어 빼면 마이너스만 쌓인다 · 카톤 코드 줄은 pcs × 박스당 세트로 커진다), 세트 BOM 안의 현장 부품 (조립품) 을 포장 set 만큼 뺀다
      //   (사용자 "포장한 만큼 조립 재고가 줄도록"). 세트가 여러 가지면 박스 BOM 수량 비율로 나눈다. 일보가 직접 만든 세트는 예전처럼 세트를 뺀다
      // 1.18.5 (사용자 "바로잡아줘"): 단계가 없는 (BOM 에서 직접 만든) 코드도 BOM 안에 조립 색연필이 있으면 세트로 본다 (527412K200)
      const isPack = (x) => { const s = INV.info(x).stage; if (s === 'SG') return true; if (s !== 'ETC' || str(x.erp_code)) return false; return (bomIndex().lines.get(x.code) || []).some(l => { const c = IT.get(str(l.child)); return !!c && /^WIP(55)?$/.test(INV.info(c).stage); }); };
      const openSG = (k) => { if (!setProc || k.raw) return null; const x = IT.get(k.code); return x && !isMatItem(x) && isPack(x) && !madeSG.has(x.code) ? x : null; };
      const sgPer = bm.kids.reduce((a, k) => a + (openSG(k) ? k.per : 0), 0);
      const passSG = (sg, q, path) => {
        if (diag.openFloor && r.date <= diag.openFloor) return;   // 현장 실사일까지의 포장 — 세트 안 조립품은 실사 수량에 이미 빠져 있다
        bump(diag.setPass, sg.code, q);
        const b2 = bomOf(sg, 'PCK', diag);
        if (!b2 || !b2.kids.length) { bump(diag.sgNoBom, sg.code, q); return; }
        b2.kids.forEach(k2 => {
          if (k2.basis === 'pcs') return;   // 세트 BOM 은 set 기준 (조립품 색상 BOM 은 해당 없음)
          const q2 = q * k2.per; if (!q2) return;
          if (k2.raw) { const rk = rawItem(k2.raw); bump(diag.matSkip, rk ? rk.code : k2.raw, q2); return; }
          const kid = IT.get(k2.code); if (!kid) { bump(diag.missingPart, k2.code, q2); return; }
          if (isMatItem(kid)) { bump(diag.matSkip, kid.code, q2); return; }   // 마니라 · 카드 등 원부자재는 빼지 않는다 (11차)
          if (isPack(kid)) { const pa = (path || []).concat(sg.code); if (!madeSG.has(kid.code) && !pa.includes(kid.code) && (bomIndex().lines.get(kid.code) || []).length) passSG(kid, q2, pa); return; }   // 1.18.5: 세트 안의 세트도 그 안의 조립품까지 뺀다 (04-5225-0-005)
          if (path && !/^WIP(55)?$/.test(INV.info(kid).stage)) return;   // 안쪽 세트에서는 조립 색연필만 (리필 통 · 심은 예전처럼 그대로)
          if (!after(r.date, kid)) return;
          out.push(Object.assign({ kind: 'USE', from_scope: 'FAC', code: kid.code, name: kid.name, qty: r4(q2), unit: INV.unitShow(kid.unit), parent: item.code, via: sg.code }, base)); diag.use++;
        }); };
      bm.kids.forEach(k => {
        const sg = openSG(k); if (sg) { if (sets > 0 && sgPer > 0) passSG(sg, sets * k.per / sgPer); return; }
        const basisQ = k.basis === 'main' ? mainQ : k.basis === 'set' ? (sets !== null ? sets : (pps ? pcs / pps : null)) : (pcs || (sets !== null && pps ? sets * pps : 0));
        if (!basisQ) return;
        // 11차: 배합표 원료(g/개)는 원재료 — 차감하지 않는다 (소요량 · 신고서 계산용)
        if (k.raw) { const rk = rawItem(k.raw); bump(diag.matSkip, rk ? rk.code : k.raw, basisQ * k.per); return; }
        const kid = IT.get(k.code); if (!kid) { bump(diag.missingPart, k.code, basisQ * k.per); return; }
        if (isMatItem(kid)) { bump(diag.matSkip, kid.code, basisQ * k.per); return; }   // 11차: BOM 에 원부자재가 있어도 차감하지 않는다
        if (!after(r.date, kid)) return;   // 현장 실사일 이전 소모 — 실사 수량에 이미 빠져 있다
        out.push(Object.assign({ kind: 'USE', from_scope: 'FAC', code: kid.code, name: kid.name, qty: r4(basisQ * k.per), unit: INV.unitShow(kid.unit), parent: item.code }, base)); diag.use++;
      });
    });
    return { rows: out, diag };
  };
  INV.prodPost = () => { const mode = INV.prodMode(); return DB.memo('inv.post:' + mode + ':' + calcSig(), ['prod_log', 'items', 'stock_open', 'bom', 'bom_lines', 'recipes', 'products', 'item_bom', 'materials', 'code_map'], () => INV.postRows(DB.rows('prod_log'), { mode })); };

  // ------------------------------------------------------------------ the stock map (replaces the old material-only C.stock)
  function mk(code, m) {
    const inf = INV.info(m);
    const unit = m ? INV.unitShow(m.unit) : '';
    return { code, m, name: m ? str(m.name) : '', unit, prim: unit || 'PCS', stage: inf.stage, line: inf.line, sub: inf.sub, cat: inf.cat,
      open: { WH: 0, FAC: 0 }, by: { WH: 0, FAC: 0 }, openSets: null, openPcs: null,
      in: 0, out: 0, move: 0, prod: 0, use: 0, adj: 0, n: 0, last: '', hidden: !!(m && m.hidden), unknown: !m };
  }
  C.stock = function (upTo) {
    const mode = INV.prodMode();
    return DB.memo('stock6:' + (upTo || '') + ':' + mode + ':' + calcSig(), ['items', 'stock_open', 'stock_tx', 'prod_log', 'bom', 'bom_lines', 'recipes', 'products', 'item_bom', 'materials', 'code_dict', 'code_map'], () => {
      const IT = INV.items(), op = INV.opening(), od = op.date, map = new Map();
      // 11차: 현장 실사가 있으면 공정 중 품목은 현장 실사 수량 · 기준일만 쓴다 (ECOUNT 기초재고의 같은 품목 숫자는 쓰지 않음)
      const fl = op.n.FLOOR > 0 && !!od.FLOOR; const odF = { WH: od.FLOOR, FAC: od.FLOOR };
      const floorItem = (s) => fl && WIP_SET.has(s.stage);
      const get = (code) => { const m = IT.get(code); const key = m ? m.code : str(code); let s = map.get(key); if (!s) { s = mk(key, m); map.set(key, s); } return s; };
      IT.m.forEach((m, c) => { map.set(c, mk(c, m)); });
      const open = (s, sc, o) => {
        s.open[sc] += o.qty; s.by[sc] += o.qty;
        if (o.sets !== null) s.openSets = (s.openSets || 0) + o.sets; if (o.pcs !== null) s.openPcs = (s.openPcs || 0) + o.pcs;
        if (!s.name && o.name) s.name = str(o.name); if (!s.unit && o.unit) { s.unit = INV.unitShow(o.unit); s.prim = s.unit || 'PCS'; }
      };
      ['WH', 'FAC'].forEach(sc => op.by[sc].forEach((o, c) => { const s = get(c); if (!floorItem(s)) open(s, sc, o); }));
      op.floor.forEach((o, c) => { const s = get(c); s.floorOpen = true; open(s, 'FAC', o); });
      // 1.10.1: 공정 중 품목의 창고 칸 = 창고 입출고장 기초재고 + 그 뒤 입출고 (공장 칸은 현장 실사) — 외주에서 받아 창고에 있는 반제품
      const odWF = { WH: od.WH, FAC: od.FLOOR }, odN = { WH: floorWH(op), FAC: od.FAC };
      op.whl.forEach((o, c) => { const s = get(c); if (floorItem(s)) { s.whlOpen = true; open(s, 'WH', o); } });
      const apply = (t) => {
        if (!t.code || (upTo && t.date > upTo) || INV.whSkip(t)) return;
        const s = get(t.code); let any = false; const odS = floorItem(s) ? (s.whlOpen ? odWF : odF) : INV.groupOf(s) !== 'mat' ? Object.assign({}, od, odN) : od;
        INV.effects(t).forEach(([sc, q]) => { if (!counts(t.date, sc, odS)) return; s.by[sc] += q; any = true; });
        if (!any) return;
        const q = num(t.qty);
        if (t.kind === 'IN') s.in += q; else if (t.kind === 'OUT') s.out += q; else if (t.kind === 'MOVE') s.move += q; else if (t.kind === 'PROD') s.prod += q; else if (t.kind === 'USE') s.use += q; else if (t.kind === 'ADJ') s.adj += q;
        s.n++; if (t.date > s.last) s.last = t.date;
      };
      DB.rows('stock_tx').forEach(apply);
      INV.prodPost().rows.forEach(apply);
      map.forEach(s => {
        s.by.WH = r4(s.by.WH); s.by.FAC = r4(s.by.FAC);
        s.bal = r4(s.by.WH + s.by.FAC); s.openTot = r4(s.open.WH + s.open.FAC);
        if (s.prim === 'kg') { s.bal_kg = s.bal; s.bal_ea = 0; s.open_kg = s.openTot; s.open_ea = 0; } else { s.bal_ea = s.bal; s.bal_kg = 0; s.open_ea = s.openTot; s.open_kg = 0; }
        const m = s.m; const spc = m ? num(m.set_per_ct) : 0, pps = m ? num(m.pcs_per_set) : 0;
        if (s.prim === 'CT' && spc) { s.sets = r4(s.bal * spc); s.pcs = pps ? r4(s.sets * pps) : null; }
        else if (s.prim === 'SET') { s.sets = s.bal; s.pcs = pps ? r4(s.bal * pps) : null; }
        else if (!s.n && s.openSets !== null) { s.sets = s.openSets; s.pcs = s.openPcs; }
        else { s.sets = null; s.pcs = null; }
        const sf = m && m.safety !== undefined && m.safety !== null && m.safety !== '' ? num(m.safety) : null;
        s.safety = sf;
        s.status = sf === null || sf === 0 ? 'na' : (s.bal < 0 ? 'neg' : (s.bal < sf ? 'low' : (s.bal < sf * 1.2 ? 'near' : 'ok')));
        s.negative = s.bal < -EPS;
        s.susp = (s.by.WH > EPS && s.by.FAC < -EPS) || (s.by.WH < -EPS && s.by.FAC > EPS);
        s.usage = 0; s.cover = null;
        s.active = s.n > 0 || Math.abs(s.openTot) > EPS || Math.abs(s.bal) > EPS;
      });
      return map;
    });
  };
  /** visible stock rows (not hidden, optionally only rows with stock or movement) */
  INV.rows = function (opt) {
    opt = opt || {}; const out = [];
    C.stock(opt.upTo).forEach(s => { if (s.hidden && !opt.hidden) return; if (opt.active && !s.active) return; out.push(s); });
    return out;
  };
  /** meta: opening dates, last manual transaction, last production posting, counts */
  INV.meta = function () {
    const od = INV.openDates(); const tx = DB.rows('stock_tx'); let last = '';
    tx.forEach(t => { if (t.date > last) last = t.date; });
    const pp = INV.prodPost(); let lastP = ''; pp.rows.forEach(r => { if (r.date > lastP) lastP = r.date; });
    return { open: od, lastTx: last || null, lastProd: lastP || null, txCount: tx.length, postCount: pp.rows.length, mode: pp.diag.mode, items: DB.rows('items').length };
  };

  // ------------------------------------------------------------------ ledger (수불부)
  INV.ledger = function (code) {
    const m = INV.item(code); const key = m ? m.code : str(code); const op = INV.opening();
    // 11차: 현장 실사가 있는 공정 중 품목은 현장 실사 수량 · 기준일에서 시작한다 (1.10.1: 창고 입출고장에 있으면 창고 칸은 그 기초재고 · 기준일)
    const fl = op.n.FLOOR > 0 && !!op.date.FLOOR && !!m && INV.inProcess(m); const wl = fl ? op.whl.get(key) : null;
    const od = fl ? { WH: wl ? op.date.WH : op.date.FLOOR, FAC: op.date.FLOOR } : isFloorCode(key) ? Object.assign({}, op.date, { WH: floorWH(op) }) : op.date;
    const evs = [];
    DB.rows('stock_tx').forEach(t => { if (INV.whSkip(t)) return; const it = t.code ? INV.item(t.code) : null; if ((it ? it.code : str(t.code)) === key) evs.push(Object.assign({ _manual: true }, t)); });
    INV.prodPost().rows.forEach(t => { if (t.code === key) evs.push(t); });
    evs.sort((a, b) => String(a.date).localeCompare(String(b.date)) || ((a.kind === 'PROD' ? 0 : 1) - (b.kind === 'PROD' ? 0 : 1)));
    const ow = fl ? wl : op.by.WH.get(key), of = fl ? op.floor.get(key) : op.by.FAC.get(key);
    const bal = { WH: ow ? ow.qty : 0, FAC: of ? of.qty : 0 };
    const rows = [{ open: true, floor: fl, date: fl && !wl ? op.date.FLOOR : (od.WH || od.FAC || ''), kind: 'OPEN', wh: bal.WH, fac: bal.FAC, balWH: bal.WH, balFAC: bal.FAC, bal: bal.WH + bal.FAC }];
    evs.forEach(t => {
      const eff = { WH: 0, FAC: 0 }; let before = true;
      INV.effects(t).forEach(([sc, q]) => { if (counts(t.date, sc, od)) { eff[sc] += q; before = false; } });
      bal.WH += eff.WH; bal.FAC += eff.FAC;
      rows.push({ date: t.date, kind: t.kind, doc_no: t.doc_no, partner: t.partner, partner_code: t.partner_code, purpose: t.purpose, lot: t.lot, color: t.color, note: t.note || (t.parent ? L('상위: ', 'Cha: ') + t.parent : ''), src: t.src, proc: t.proc, manual: !!t._manual, _id: t._id,
        wh: eff.WH, fac: eff.FAC, balWH: r4(bal.WH), balFAC: r4(bal.FAC), bal: r4(bal.WH + bal.FAC), before });
    });
    return { code: key, item: m, rows, open: { WH: ow ? ow.qty : 0, FAC: of ? of.qty : 0, date: od } };
  };

  // ------------------------------------------------------------------ stage summary (공정 흐름 카드)
  INV.stageSummary = function (rows) {
    const by = new Map(); STAGES.concat(EXTRA_STAGES).forEach(s => by.set(s.code, { stage: s.code, items: 0, withStock: 0, negative: 0, low: 0, susp: 0 }));
    rows.forEach(s => { const o = by.get(s.stage) || by.get('ETC'); o.items++; if (Math.abs(s.bal) > EPS) o.withStock++; if (s.negative) o.negative++; if (s.status === 'low' || s.status === 'neg') o.low++; if (s.susp) o.susp++; });
    return Array.from(by.values());
  };

  // ------------------------------------------------------------------ data checks (자료 점검)
  INV.checks = function () {
    return DB.memo('inv.checks', ['items', 'stock_open'], () => {
      const rows = DB.rows('items').filter(r => r.src !== 'local');
      const out = { space: [], emptySeg: [], notEnding: [], dup: [], typeMismatch: [], noUnit: [], unitVariant: [], fd: [], missing: [], test: [], noErp: [], unknownStock: [] };
      const byErp = new Map();
      rows.forEach(r => {
        const e = str(r.erp_code); const inf = INV.info(r);
        if (inf.stage === 'TEST') { out.test.push(r); return; }
        if (!e) { out.noErp.push(r); } else {
          if (/\s/.test(String(r.erp_code).trim())) out.space.push(r);
          if (/--/.test(e)) out.emptySeg.push(r);
          if (!up(e).replace(/\s/g, '').endsWith(up(r.code).replace(/\s/g, ''))) out.notEnding.push(r);
          const k = up(e); let a = byErp.get(k); if (!a) byErp.set(k, a = []); a.push(r);
          if (/^FD-/i.test(e)) out.fd.push(r);
        }
        const exp = (STAGE_IDX.get(inf.stage) || {}).etype; const et = str(r.etype).replace(/[[\]]/g, '');
        if (exp && et && et !== exp) out.typeMismatch.push(Object.assign({ _exp: exp }, r));
        if (!str(r.unit)) out.noUnit.push(r); else if (INV.unitN(r.unit) !== str(r.unit) && !['PCS', 'kg'].includes(str(r.unit))) out.unitVariant.push(r);
        if (r.missing) out.missing.push(r);
      });
      byErp.forEach((a, k) => { if (a.length > 1) out.dup.push({ erp: k, items: a }); });
      const IT = INV.items(); DB.rows('stock_open').forEach(o => { if (!IT.get(o.code)) out.unknownStock.push(o); });
      return out;
    });
  };

  // ------------------------------------------------------------------ helpers for screens
  /** suggested transfer rows that clear "+ in one scope / − in the other" pairs */
  INV.suggestMoves = function (date) {
    const out = [];
    C.stock().forEach(s => {
      if (!s.susp || s.hidden) return;
      const from = s.by.WH > 0 ? 'WH' : 'FAC', to = from === 'WH' ? 'FAC' : 'WH';
      const q = r4(Math.min(Math.abs(s.by[from]), Math.abs(s.by[to]))); if (q <= EPS) return;
      out.push({ date: date || F.today(), kind: 'MOVE', from_scope: from, to_scope: to, code: s.code, name: s.name, qty: q, unit: s.unit, note: L('이동 누락 정리', 'Bổ sung phiếu chuyển kho'), src: 'auto:susp' });
    });
    return out;
  };
  /** next document number like MV251016-03 */
  INV.nextDoc = function (prefix, date) {
    const d = String(date || F.today()).replace(/-/g, '').slice(2); const head = prefix + d + '-';
    let n = 0; DB.rows('stock_tx').forEach(t => { if (t.doc_no && t.doc_no.indexOf(head) === 0) { const k = parseInt(t.doc_no.slice(head.length), 10); if (k > n) n = k; } });
    return head + String(n + 1).padStart(2, '0');
  };
  INV.DOC_PREFIX = { IN: 'IN', OUT: 'OUT', MOVE: 'MV', ADJ: 'ADJ' };

  /** search items by code / ERP CODE / Mã XNK / name (spaces & case ignored) */
  INV.search = function (q, limit) {
    const k = normName(q); if (!k) return [];
    const hits = []; DB.rows('items').forEach(r => {
      if (r.hidden) return;
      const c = normName(r.code), e = normName(r.erp_code), x = normName(r.xnk), n = normName(r.name);
      let score = -1; if (c === k) score = 0; else if (c.startsWith(k)) score = 1; else if (e.includes(k)) score = 2; else if (c.includes(k)) score = 3; else if (x === k) score = 4; else if (n.includes(k)) score = 5;
      if (score >= 0) hits.push([score, r]);
    });
    hits.sort((a, b) => a[0] - b[0] || String(a[1].code).localeCompare(String(b[1].code)));
    return hits.slice(0, limit || 20).map(x => x[1]);
  };

  /** convert legacy KHO NVL ledger / slip rows (inout format) into stock_tx rows */
  INV.ledgerToTx = function (rows, opt) {
    opt = opt || {}; const IT = INV.items(); const out = []; const unmapped = [];
    const byXnk = DB.memo('inv.byXnk', ['items'], () => { const m = new Map(); DB.rows('items').forEach(r => { const x = up(r.xnk); if (!x) return; let a = m.get(x); if (!a) m.set(x, a = []); a.push(r); }); return m; });
    const outMode = opt.outMode || 'move';
    // 원부자재 창고 장부이므로 원부자재 품목으로만 넣는다. 공장 장부의 '품번' 칸에는 카톤 · 마니라가 들어가는 완제품 코드가 적혀 있다 (예: 52-9824-0-006 → 카톤 52-9824-0-808)
    const isMat = (it) => !!it && INV.groupOf({ stage: INV.info(it).stage, m: it }) === 'mat';
    const prefix = (c) => { const p = str(c).toUpperCase().split('-'); return p.length >= 3 ? p.slice(0, 3).join('-') : ''; };
    rows.forEach((r, i) => {
      let it = null; let cands = [];
      const wh = IT.get(r.wh_code), ic = IT.get(r.item_code);
      if (isMat(wh)) it = wh;                                   // 1) 창고코드가 원부자재 품목
      else if (isMat(ic)) it = ic;                              // 2) 품번이 원부자재 품목
      if (!it) {                                                // 3) Mã XNK(공용 세관 코드) 후보를 제품코드 앞부분 · 품명으로 좁힌다
        cands = (byXnk.get(up(r.wh_code)) || []).filter(isMat);
        const pre = prefix(r.item_code), icode = up(r.item_code);
        const narrow = pre ? cands.filter(c => up(c.code).indexOf(pre + '-') === 0 || (icode && up(c.name).indexOf(icode) >= 0)) : [];
        const pool = narrow.length ? narrow : cands;
        if (pool.length === 1) it = pool[0];
        else if (pool.length > 1) { const nn = normName(r.name); const exact = pool.filter(c => normName(c.name) === nn); const part = exact.length ? exact : pool.filter(c => nn && (normName(c.name).includes(nn) || nn.includes(normName(c.name)))); if (part.length === 1) it = part[0]; else cands = pool; }
        if (!it) { const alt = up(r.wh_code).replace(/\s+/g, '').replace(/VN$/, ''); const a = IT.get(alt) || IT.get(up(r.item_code).replace(/\s+/g, '').replace(/VN$/, '')); if (isMat(a)) it = a; }   // 4) 'R-103VN' → R-103
      }
      const isIn = r.type === 'IN';
      const kg = isIn ? num(r.in_kg) : num(r.out_kg), ea = isIn ? num(r.in_ea) : num(r.out_ea);
      const unit = it ? INV.unitN(it.unit) : '';
      const qty = unit === 'kg' ? (kg || ea) : (ea || kg);
      const date = F.parseDate(r.date);
      const tx = { date: date || r.date, doc_no: r.doc_no, kind: isIn ? 'IN' : (outMode === 'move' ? 'MOVE' : 'OUT'), from_scope: isIn ? undefined : 'WH', to_scope: isIn ? 'WH' : (outMode === 'move' ? 'FAC' : undefined),
        code: it ? it.code : undefined, name: it ? it.name : r.name, qty: r4(qty), unit: it ? INV.unitShow(it.unit) : undefined, partner: r.partner_name || undefined, note: r.content || undefined, src: opt.src || 'ledger',
        _orig: { item_code: r.item_code, wh_code: r.wh_code, name: r.name }, _cands: it ? undefined : cands.map(c => c.code) };
      if (!qty) return;
      if (!date) tx._badDate = true;   // 날짜를 읽지 못함 → 반영하지 않고 미리보기에 보인다
      if (!it) unmapped.push(i);
      out.push(tx);
    });
    return { rows: out, unmapped: unmapped.length };
  };
})();
