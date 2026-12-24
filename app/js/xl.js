/* Excel import / export: generic table I/O + parsers for the factory's own report formats */
(function () {
  'use strict';
  const ERP = window.ERP;
  const XL = ERP.xl = {};
  const XLSX = () => window.XLSX;
  const rnd = (v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v);

  // ---------------- low-level reading ----------------
  function serialToStr(v) {
    if (v < 1) { const m = Math.round(v * 1440); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
    const ms = Math.round((v - 25569) * 86400) * 1000; const d = new Date(ms);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function cellVal(cell) {
    if (!cell) return null;
    switch (cell.t) {
      case 'n': if (cell.z && typeof cell.z === 'string' && XLSX().SSF.is_date(cell.z) && cell.v >= 0 && cell.v < 80000) return serialToStr(cell.v); return rnd(cell.v);
      case 's': { const s = String(cell.v).trim(); if (s === '') return null; if (/^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!)/.test(s)) return null; return s; }
      case 'b': return cell.v;
      case 'e': return null;
      case 'd': { const d = cell.v; return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
      default: return cell.v === undefined ? null : cell.v;
    }
  }
  /** worksheet → array of rows (index = excel row-1). maxRows limits rows, maxCols limits columns */
  function matrix(ws, maxRows, maxCols) {
    if (!ws || !ws['!ref']) return [];
    const X = XLSX(); const rg = X.utils.decode_range(ws['!ref']);
    const cmax = Math.min(rg.e.c, (maxCols || 60) - 1); const rmax = Math.min(rg.e.r, maxRows ? maxRows - 1 : rg.e.r);
    const M = [];
    for (let r = 0; r <= rmax; r++) {
      const row = new Array(cmax + 1).fill(null);
      if (r >= rg.s.r) for (let c = rg.s.c; c <= cmax; c++) { const cell = ws[X.utils.encode_cell({ r, c })]; if (cell) { row[c] = cellVal(cell); if (row[c] === null && (cell.t === 'e' || /^#/.test(String(cell.v)))) (M.err = M.err || new Set()).add(r + ',' + c); } }
      M.push(row);
    }
    return M;
  }
  XL.matrix = matrix;
  /** 엑셀 파일 내용 (바이트) → 통합 문서. 21차: 작업지시서 자동 반영 (서버가 읽어 준 파일) 도 같은 방식으로 */
  XL.readBuf = (u8) => XLSX().read(u8, { type: 'array', cellNF: true, cellDates: false, cellStyles: false, cellFormula: false, sheetRows: 40000, bookVBA: false });
  XL.readFile = async function (file) {
    const buf = await file.arrayBuffer();
    return XL.readBuf(new Uint8Array(buf));
  };
  const norm = ERP.merge.norm;
  XL.norm = norm;
  /** 파일 이름 속 날짜: 2026-10-08 · 08-10-2026 · 08.10.26 (일-월-년) → ISO, 없으면 null */
  XL.fileDate = function (name) {
    const s = String(name || '');
    let m = s.match(/(?:^|\D)(\d{4})[-.](\d{1,2})[-.](\d{1,2})(?!\d)/); if (m) return ERP.fmt.ymd(+m[1], +m[2], +m[3]);
    m = s.match(/(?:^|\D)(\d{1,2})[-.](\d{1,2})[-.](\d{4}|\d{2})(?!\d)/); if (m) return ERP.fmt.ymd(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    return null;
  };
  const S = (r, i) => (r && r[i] !== undefined ? r[i] : null);
  const N = (v) => { if (typeof v === 'number') return v; if (typeof v === 'string') { const x = parseFloat(v.replace(/,/g, '')); return isNaN(x) ? null : x; } return null; };
  const T = (v) => (v === null || v === undefined ? null : String(v));
  const rowText = (r) => r.filter(x => x !== null).join(' ');
  const findRow = (M, pred, from, to) => { for (let i = from || 0; i < Math.min(M.length, to || M.length); i++) if (pred(M[i], i)) return i; return -1; };
  const hasCell = (r, re) => r.some(x => typeof x === 'string' && re.test(x));
  const isoRe = /^\d{4}-\d\d-\d\d$/;
  const pick = (o) => { const out = {}; Object.keys(o).forEach(k => { if (o[k] !== null && o[k] !== undefined && o[k] !== '') out[k] = o[k]; }); return out; };
  const fixDiv = (d) => (d === null || d === undefined ? d : ERP.normDiv(d));   // 1.13.15: 품목군 이름 규칙 (Dail · Regular → Dial, Dial Mini → Mini)

  // ---------------- generic table export ----------------
  XL.exportRows = function (table, rows, cols) {
    const Sx = ERP.TABLES[table]; cols = cols || Sx.cols;
    const aoa = [cols.map(c => ERP.colLabel(c))].concat(rows.map(r => cols.map(c => r[c.k] === undefined ? null : r[c.k])));
    const ws = XLSX().utils.aoa_to_sheet(aoa); ws['!cols'] = cols.map(c => ({ wch: Math.max(10, Math.min(30, ERP.colLabel(c).length + 4)) }));
    const wb = XLSX().utils.book_new(); XLSX().utils.book_append_sheet(wb, ws, table);
    save(wb, table + '_' + ERP.fmt.today() + '.xlsx');
  };
  function save(wb, name) {
    const out = XLSX().write(wb, { bookType: 'xlsx', type: 'array' });
    ERP.download(name, new Blob([out], { type: 'application/octet-stream' }));
  }
  /** 만든 통합 문서를 저장 (16차: 해외 주문 파일 — 서식 · 수식이 있는 시트) */
  XL.saveBook = (wb, name) => save(wb, name);
  XL.exportAoa = function (name, header, rows) {
    const ws = XLSX().utils.aoa_to_sheet([header].concat(rows)); ws['!cols'] = header.map(h2 => ({ wch: Math.max(10, String(h2).length + 4) }));
    const wb = XLSX().utils.book_new(); XLSX().utils.book_append_sheet(wb, ws, name.slice(0, 31)); save(wb, name + '_' + ERP.fmt.today() + '.xlsx');
  };
  /** 20차: 여러 시트 [{ name, header, rows }] → 통합 문서 하나 (시트 이름 31자 · 같은 이름은 번호) */
  XL.exportSheets = function (name, sheets) {
    const wb = XLSX().utils.book_new(); const used = new Set();
    (sheets || []).forEach((s, i) => { let n = String(s.name || ('Sheet' + (i + 1))).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || ('Sheet' + (i + 1)); let k = 2; while (used.has(n)) n = n.slice(0, 27) + ' ' + (k++); used.add(n);
      const ws = XLSX().utils.aoa_to_sheet([s.header || []].concat(s.rows || [])); ws['!cols'] = (s.header || []).map(h2 => ({ wch: Math.max(10, String(h2).length + 4) })); XLSX().utils.book_append_sheet(wb, ws, n); });
    save(wb, name + '_' + ERP.fmt.today() + '.xlsx');
  };
  /** all tables → one workbook (sheet name = table key, header = localized labels) */
  XL.exportAll = function (tables) {
    const wb = XLSX().utils.book_new();
    (tables || Object.keys(ERP.TABLES)).forEach(n => {
      const Sx = ERP.TABLES[n]; const rows = ERP.db.rows(n);
      const aoa = [Sx.cols.map(c => ERP.colLabel(c))].concat(rows.map(r => Sx.cols.map(c => r[c.k] === undefined ? null : r[c.k])));
      XLSX().utils.book_append_sheet(wb, XLSX().utils.aoa_to_sheet(aoa), n);
    });
    save(wb, 'ERP_all_' + ERP.fmt.today() + '.xlsx');
  };
  XL.template = function () {
    const wb = XLSX().utils.book_new();
    const readme = [[L('ColorPencil ERP 업로드 양식', 'Mẫu tải lên ColorPencil ERP')],
      [L('시트 이름 = 테이블 이름입니다. 첫 줄(헤더)은 한국어/베트남어/영문 키 모두 인식합니다.', 'Tên sheet = tên bảng. Dòng đầu (tiêu đề) nhận cả tiếng Hàn/Việt/khóa tiếng Anh.')],
      [L('기존 데이터와 같은 키(예: 창고코드, PO번호)는 갱신되고 새 키는 추가됩니다.', 'Dòng trùng khóa (VD: mã kho, số PO) sẽ được cập nhật, khóa mới sẽ được thêm.')],
      [L('날짜는 YYYY-MM-DD 형식, 시간은 HH:MM 형식으로 입력하세요.', 'Ngày nhập theo YYYY-MM-DD, giờ theo HH:MM.')], [],
      [L('테이블', 'Bảng'), L('설명', 'Mô tả'), L('키 컬럼', 'Cột khóa')]];
    Object.keys(ERP.TABLES).forEach(n => { const Sx = ERP.TABLES[n]; readme.push([n, ERP.tableLabel(n), (Sx.nat || []).join(', ')]); });
    XLSX().utils.book_append_sheet(wb, XLSX().utils.aoa_to_sheet(readme), 'README');
    Object.keys(ERP.TABLES).forEach(n => {
      const Sx = ERP.TABLES[n]; const ex = ERP.db.rows(n)[0] || {};
      XLSX().utils.book_append_sheet(wb, XLSX().utils.aoa_to_sheet([Sx.cols.map(c => ERP.colLabel(c)), Sx.cols.map(c => ex[c.k] === undefined ? null : ex[c.k])]), n);
    });
    save(wb, 'ERP_upload_template.xlsx');
  };
  /** 일보 양식: 공정마다 시트 prod_<공정> (생산일 · 주/야 · 그 공정의 입력 칸). 채워서 올리면 'erp-daily' 인식기가 그 공정의 일보로 읽는다 */
  XL.dailyTemplateBook = function () {
    const wb = XLSX().utils.book_new();
    ERP.PROC.forEach(p => {
      const cols = ERP.entryCols(p.id).map(k => ERP.TABLES.prod_log.cols.find(c => c.k === k)).filter(Boolean);
      const hdr = [L('생산일', 'Ngày SX'), L('주/야', 'Ca')].concat(cols.map(c => ERP.colLabel(c)));
      XLSX().utils.book_append_sheet(wb, XLSX().utils.aoa_to_sheet([hdr, [ERP.fmt.today(), 'D']]), ('prod_' + p.id).slice(0, 31));
    });
    return wb;
  };
  XL.dailyTemplate = function () { save(XL.dailyTemplateBook(), 'ERP_daily_report_template.xlsx'); };

  // ---------------- generic table import (by header matching) ----------------
  function matchTable(sheetName, M) {
    const sn = norm(sheetName); let best = null;
    Object.keys(ERP.TABLES).forEach(n => {
      const Sx = ERP.TABLES[n];
      const byName = sn === norm(n) || sn === norm(Sx.ko) || sn === norm(Sx.vi);
      for (let hi = 0; hi < Math.min(M.length, 6); hi++) {
        const hdr = M[hi]; if (!hdr) continue;
        const map = {}; let hit = 0;
        hdr.forEach((h2, ci) => {
          if (h2 === null) return; const nh = norm(h2);
          const c = Sx.cols.find(cc => nh === norm(cc.k) || nh === norm(cc.ko) || nh === norm(cc.vi));
          if (c && !(c.k in map)) { map[c.k] = ci; hit++; }
        });
        const need = byName ? 2 : Math.max(3, Math.ceil(Sx.cols.length * 0.5));
        if (hit >= Math.min(need, Sx.cols.length) && (!best || hit > best.hit)) best = { table: n, hdrRow: hi, map, hit, byName };
      }
    });
    return best;
  }
  function genericParse(M, m) {
    const Sx = ERP.TABLES[m.table]; const rows = [];
    for (let i = m.hdrRow + 1; i < M.length; i++) {
      const r = M[i]; const o = {}; let any = false;
      Sx.cols.forEach(c => {
        if (!(c.k in m.map)) return; let v = r[m.map[c.k]]; if (v === null || v === undefined) return;
        if (c.t === 'n') { v = N(v); if (v === null) return; } else if (c.t === 'b') v = (v === true || /^(1|y|yes|true|✓|o|사용)$/i.test(String(v)));
        else if (c.t === 'd' || c.t === 'tm') v = String(v); else v = String(v);
        o[c.k] = v; any = true;
      });
      if (any) rows.push(o);
    }
    return rows;
  }

  // ---------------- specific format parsers ----------------
  // Each detector: (sheetName, Mhead, wb) -> truthy ; parser: (M, ctx) -> [{table, rows, label, mode, note}]
  const detectors = [];
  const D = (id, test, parse) => detectors.push({ id, test, parse });
  /** other modules (ecount.js) register detectors that must win over the older ones */
  XL.addDetector = (id, test, parse) => detectors.unshift({ id, test, parse });
  XL.helpers = { findRow, hasCell, S, N, T, pick, rowText, norm, matrix };
  /** KHO NVL ledger / warehouse slips: 6차부터 재고는 stock_tx 로 반영하고, 예전 입출고장(inout)에는 선택 시에만 저장 */
  const withTx = (jobs, how) => {
    if (!ERP.ecount || !ERP.inv) return jobs;
    const src = jobs[0]; const tx = ERP.ecount.txJobFromLedger(src.rows, how, src.label);
    jobs.forEach(j => { j.include = false; j.label = j.label + L(' · 예시 입출고장에 저장', ' · lưu vào sổ NXT mẫu'); });
    return [tx].concat(jobs);
  };

  // raw-material master
  D('materials', (n, M) => findRow(M, r => hasCell(r, /^WH code$/i) && hasCell(r, /MATERIAL NAME/i), 0, 8) >= 0, (M) => {
    const hi = findRow(M, r => hasCell(r, /^WH code$/i), 0, 8); const rows = [];
    for (let i = hi + 2; i < M.length; i++) {
      const r = M[i]; const code = T(S(r, 0)); if (!code || !S(r, 2)) continue;
      rows.push(pick({ code, acc_code: T(S(r, 1)), name_en: T(S(r, 2)), name_vn: T(S(r, 3)), kg_per_ea: N(S(r, 4)) || 0, kind: T(S(r, 17)), grp: T(S(r, 15)), cas_no: T(S(r, 14)), note: T(S(r, 13)) }));
    }
    return [{ table: 'materials', rows, mode: 'upsert', label: L('원부자재 마스터', 'Danh mục NVL') }];
  });
  // warehouse summary (opening stock)
  D('wh-summary', (n, M) => findRow(M, r => hasCell(r, /RAW MATERIAL WAREHOUSE REPORT/i), 0, 6) >= 0, (M) => {
    const rows = [];
    for (let i = 8; i < M.length; i++) { const r = M[i]; const code = T(S(r, 2)); if (!code || !/^[A-Za-z]/.test(code) || (S(r, 7) === null && S(r, 8) === null)) continue; rows.push({ code, open_kg: rnd(N(S(r, 7)) || 0), open_ea: rnd(N(S(r, 8)) || 0) }); }
    return [{ table: 'materials', rows, mode: 'upsert', label: L('원부자재 기초재고 (Tổng hợp)', 'Tồn đầu kỳ (Tổng hợp)'), note: L('기초재고(kg/ea)만 갱신합니다.', 'Chỉ cập nhật tồn đầu (kg/ea).') }];
  });
  D('partners', (n, M) => findRow(M, r => hasCell(r, /^Mã đơn vị$/) && hasCell(r, /^Tên đơn vị$/), 0, 8) >= 0, (M) => {
    const rows = []; const hi = findRow(M, r => hasCell(r, /^Mã đơn vị$/), 0, 8);
    for (let i = 0; i < M.length; i++) {
      const r = M[i];
      if (i === 1 && S(r, 2) && S(r, 3) && i < hi) rows.push(pick({ code: T(S(r, 2)), name: T(S(r, 3)) }));
      if (i > hi + 1 && S(r, 1) && S(r, 2)) rows.push(pick({ code: T(S(r, 1)), name: T(S(r, 2)), address: T(S(r, 3)), phone: T(S(r, 4)), note: T(S(r, 5)) }));
    }
    return [{ table: 'partners', rows, mode: 'upsert', label: L('거래처', 'Đơn vị / Đối tác') }];
  });
  // ledger
  D('ledger', (n, M) => findRow(M, r => hasCell(r, /^Số chứng từ$/), 0, 14) >= 0 && findRow(M, r => hasCell(r, /Nhập trong kỳ/), 0, 14) >= 0, (M) => {
    const hi = findRow(M, r => hasCell(r, /^Số chứng từ$/), 0, 14); const rows = []; let blank = 0;
    for (let i = hi + 2; i < M.length; i++) {
      const r = M[i]; if (!S(r, 0) || !S(r, 5)) { if (++blank > 30) break; continue; } blank = 0;
      const doc = String(S(r, 0)); const inq = (N(S(r, 11)) || 0) || (N(S(r, 12)) || 0); const outq = (N(S(r, 13)) || 0) || (N(S(r, 14)) || 0);
      rows.push(pick({ doc_no: doc, date: ERP.fmt.parseDate(S(r, 2)) || ERP.fmt.parseDate(S(r, 1)) || T(S(r, 2) || S(r, 1)), type: (inq || !outq) && !/^PXK/.test(doc) ? 'IN' : (outq ? 'OUT' : 'IN'), partner_code: T(S(r, 3)), partner_name: T(S(r, 4)), item_code: T(S(r, 5)), wh_code: T(S(r, 6)), name: T(S(r, 7)), content: T(S(r, 8)),
        kg_per_ea: N(S(r, 9)), in_kg: N(S(r, 11)) || 0, in_ea: N(S(r, 12)) || 0, out_kg: N(S(r, 13)) || 0, out_ea: N(S(r, 14)) || 0 }));
    }
    return withTx([{ table: 'inout', rows, mode: 'range', label: L('자재 입출고 장부 (Nhập - xuất)', 'Sổ nhập xuất NVL') }], 'range');
  });
  // slips (PNK / PXK)
  D('wh-slip', (n, M) => findRow(M, r => r.some(x => typeof x === 'string' && /PHI[ẾE]U\s+(NH[ẬA]P\s+KHO|XU[ẤA]T)/i.test(x.trim())), 0, 8) >= 0, (M) => {
    const ti = findRow(M, r => r.some(x => typeof x === 'string' && /PHI[ẾE]U\s+(NH[ẬA]P\s+KHO|XU[ẤA]T)/i.test(x)), 0, 8);
    const isIn = /NH[ẬA]P\s+KHO/i.test(rowText(M[ti]));
    let doc = null, date = null, partner = null;
    for (let i = 0; i < 16 && i < M.length; i++) {
      const r = M[i];
      r.forEach((x, ci) => {
        if (typeof x !== 'string') return;
        if (/^S[ốo]\s*:?$/i.test(x.trim()) && S(r, ci + 1)) doc = doc || T(S(r, ci + 1));
        const dm = x.match(/Ng[àa]y\s+(\d+)\s+th[áa]ng\s+(\d+)\s+n[ăa]m\s+(\d{4})/i); if (dm && !date) date = dm[3] + '-' + dm[2].padStart(2, '0') + '-' + dm[1].padStart(2, '0');
        const pm = x.match(/(?:Đơn vị cung cấp|Xuất cho)\s*:\s*(.+)$/i); if (pm) partner = pm[1].trim();
      });
      if (!date) { const d2 = r.find(x => typeof x === 'string' && isoRe.test(x)); if (d2 && /Input date|Ngày chứng/i.test(rowText(r))) date = d2; }
    }
    if (!doc) { for (let i = 0; i < 12 && i < M.length; i++) { const x = M[i].find(v => typeof v === 'string' && /^P[NX]K\d{6}-\d+/i.test(v.trim())); if (x) { doc = x.trim(); break; } } }
    const hi = findRow(M, r => hasCell(r, /^No\.?$/i) && (hasCell(r, /^Code/i)), ti, ti + 20);
    const rows = []; let blank = 0;
    for (let i = hi + 3; i < M.length; i++) {
      const r = M[i]; const idx = S(r, 0); const code = T(S(r, 1));
      if (!code || N(idx) === null) { if (++blank > 3) break; continue; } blank = 0;
      const kgpe = N(S(r, 4)) || 0; const kg = N(S(r, 5)) || 0; const ea = N(S(r, 6)) || 0;
      if (!kg && !ea) continue;
      rows.push(pick({ doc_no: doc, date, type: isIn ? 'IN' : 'OUT', partner_name: partner, item_code: code, wh_code: code, name: T(S(r, 2)), content: T(S(r, 3)), kg_per_ea: kgpe,
        in_kg: isIn ? kg : 0, in_ea: isIn ? ea : 0, out_kg: isIn ? 0 : kg, out_ea: isIn ? 0 : ea }));
    }
    return withTx([{ table: 'inout', rows, mode: 'slip', label: (isIn ? L('입고 전표 ', 'Phiếu nhập kho ') : L('출고 전표 ', 'Phiếu xuất kho ')) + (doc || ''), note: doc ? '' : L('전표번호를 찾지 못했습니다', 'Không tìm thấy số phiếu') }], 'slip');
  });
  D('order-korea', (n, M) => findRow(M, r => hasCell(r, /^Item Code$/i) && hasCell(r, /Safety stock/i), 0, 10) >= 0, (M) => {
    const hi = findRow(M, r => hasCell(r, /^Item Code$/i) && hasCell(r, /Safety stock/i), 0, 10); const rows = []; const seen = new Set();
    for (let i = hi + 2; i < M.length; i++) {
      const r = M[i]; const code = T(S(r, 2)); if (!code || !S(r, 3) || seen.has(code)) continue; seen.add(code);
      rows.push(pick({ code, category: T(S(r, 1)), name_kr: T(S(r, 4)), safety_stock: N(S(r, 5)), unit: T(S(r, 6)), usage_kg_month: N(S(r, 10)), usage_ea_month: N(S(r, 11)) }));
    }
    return [{ table: 'materials', rows, mode: 'update', label: L('안전재고/월사용량 (Oder Korea)', 'Tồn an toàn / mức dùng (Oder Korea)'), note: L('기존 자재 코드만 갱신합니다.', 'Chỉ cập nhật mã đã có.') }];
  });
  D('hangtra', (n, M) => findRow(M, r => hasCell(r, /^HÀNG TRẢ$/), 0, 6) >= 0, (M) => {
    const di = findRow(M, r => hasCell(r, /^NGÀY$/), 0, 6); const date = di >= 0 ? (M[di].find(x => typeof x === 'string' && isoRe.test(x)) || ERP.fmt.today()) : ERP.fmt.today();
    const rows = []; for (let i = 3; i < M.length; i++) { const r = M[i]; if (S(r, 1) && S(r, 2)) rows.push(pick({ date, code: T(S(r, 1)), name: T(S(r, 2)), qty_text: T(S(r, 3)) })); }
    return [{ table: 'returns', rows, mode: 'append', label: L('반품 전표', 'Phiếu hàng trả') }];
  });

  // PO
  // 1.13.11: PO 번호가 있는 수주 줄은 PO 번호 + PO 번호2 + 품번으로 같은 줄을 찾는다 — 수주서로 먼저 넣은 줄과 생산관리 파일의 줄이
  //          구분2 · 색상수 · 수주일 표기가 달라도 두 줄이 되지 않게 (같은 PO · 품번이 여러 줄이면 예전처럼 순번으로 맞춤). PO 번호 없는 줄은 예전 키 (TABLES.po.nat)
  const PO_KEYS = ['po_no', 'po_no2', 'item_no'];
  // 1.13.20: ERP 에서 BOM 에 맞게 고친 수주 줄은 lock 칸 (예: 'color,cs') 을 파일이 덮지 않는다 (DB.upsert). 색상수를 지키면 pcs = 세트 × 색상수 —
  //          11-03 08:36 생산관리 파일이 10-30 에 고친 44줄을 되돌림 (파일의 색상수 9 · 카톤 = set ÷ 12). pcs 0 줄 (취소 · 보류) 은 그대로
  const lockPcs = () => { const DB = ERP.db; let n = 0;
    DB.rows('po').forEach(p => { if (!p.lock || !String(p.lock).split(',').includes('color')) return; const c = N(p.color), s = N(p.sets); if (!c || s === null || !(N(p.pcs) > 0) || N(p.pcs) === s * c) return; p.pcs = s * c; n++; });
    if (n) DB.touch('po'); };
  // 1.14.3 (사용자 2026-11-06 "수주관리 수량이 중복되서 게속 들어가는거같아"): 수주가 겹쳐 들어가지 않게
  //   ① PO 번호 없는 줄 (품번 있음) 은 PO 번호2 · 품번 · set · 납기로 같은 줄을 찾는다 (set 이나 납기만 바뀌었으면 PO 번호2 · 품번 · 납기 → PO 번호2 · 품번 으로, 하나뿐일 때만).
  //      예전 키 (TABLES.po.nat — 수주일 · 품목군 · 구분2 · 색상수 포함) 는 파일의 구분2 표기 (0 · 3RRP) 가 ERP (빈칸 · RRP) 와 다르면 새 줄이 돼,
  //      11-06 생산관리 파일이 10-30 작업지시서의 PO 미정 16줄을 한 번 더 넣었다. 품번도 없는 줄 (예전 품목군별 월 합계) 은 예전 키 그대로.
  //   ② 새로 들어갈 PO 줄이 이미 있는 수주와 같은 수주로 보이면 넣지 않고 미리보기에 알린다 — 품번 · set · 납기가 같고 PO 번호의 이웃한 두 숫자만 바뀜 (11-06 5100356187 = 5100365187),
  //      같은 PO 에 품번 앞부분만 · 기호만 다르고 set 같음 (캐나다 수주서에서 앞부분만 읽은 68 = 68-7503-0-001). 다른 수주이면 반영 방식 "비슷한 줄도 넣기".
  const isNone = (p) => ERP.calc.isPoNone(p.po_no);
  const kv = (r, ks) => ks.map(k => String(r[k] === undefined || r[k] === null ? '' : r[k]).trim().toLowerCase()).join('\u0001');
  const alnum = (s) => String(s === undefined || s === null ? '' : s).toLowerCase().replace(/[^0-9a-z]/g, '');
  const basePo = (s) => String(s === undefined || s === null ? '' : s).trim().replace(/-\d{1,2}$/, '');
  const day10 = (v) => String(v === undefined || v === null ? '' : v).slice(0, 10);
  const swap1 = (a, b) => { if (a.length !== b.length || a === b) return false; const d = []; for (let i = 0; i < a.length && d.length < 3; i++) if (a[i] !== b[i]) d.push(i);
    return d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]; };   // 이웃한 두 글자만 서로 바뀜
  /** 새로 들어갈 PO 줄 중 이미 있는 수주 (base, 기본 = 지금 수주 표) 와 같은 수주로 보이는 것 [{ row, like }] (keys 로 맞는 줄 = 갱신은 빼고) */
  function similarPo(rows, keys, base) {
    const cur = (base || ERP.db.rows('po')).filter(p => !isNone(p)); const have = new Set(cur.map(p => kv(p, keys)));
    const by = (f) => { const m = new Map(); cur.forEach(p => { const k = f(p); if (!k) return; let a = m.get(k); if (!a) m.set(k, a = []); a.push(p); }); return m; };
    const byItem = by(p => alnum(p.item_no)), byPo = by(p => basePo(p.po_no)); const out = [];
    rows.forEach(r => { if (isNone(r) || have.has(kv(r, keys))) return;
      const it = alnum(r.item_no), po = basePo(r.po_no), sets = Number(r.sets);
      const like = (byItem.get(it) || []).find(p => Number(p.sets) === sets && day10(p.due) === day10(r.due) && swap1(basePo(p.po_no), po))
        || (it.length >= 2 ? (byPo.get(po) || []).find(p => { const a = alnum(p.item_no); return (a === it || a.startsWith(it) || it.startsWith(a)) && Number(p.sets) === sets; }) : null);
      if (like) out.push({ row: r, like }); });
    return out;
  }
  /** PO 번호 없는 줄 (품번 있음) ↔ 이미 있는 PO 번호 없는 줄 (base, 기본 = 지금 수주 표) — 맞으면 그 줄의 _id 를 붙인 사본 (DB.upsert 키 = _id) */
  function matchPoNone(rows, base) {
    const cur = (base || ERP.db.rows('po')).filter(p => isNone(p) && String(p.item_no || '').trim()); const used = new Set();
    const out = rows.map(r => Object.assign({}, r)); const done = out.map(() => false);
    [[['po_no2', 'item_no', 'sets', 'due'], false], [['po_no2', 'item_no', 'due'], true], [['po_no2', 'item_no'], true]].forEach(([ks, only]) => {
      const idx = new Map(); cur.forEach(p => { if (used.has(p._id)) return; const k = kv(p, ks); let a = idx.get(k); if (!a) idx.set(k, a = []); a.push(p); });
      const want = new Map(); out.forEach((r, i) => { if (!done[i]) { const k = kv(r, ks); want.set(k, (want.get(k) || 0) + 1); } });
      out.forEach((r, i) => { if (done[i]) return; const k = kv(r, ks); const a = (idx.get(k) || []).filter(p => !used.has(p._id));
        if (!a.length || (only && (a.length !== 1 || want.get(k) !== 1))) return; used.add(a[0]._id); r._id = a[0]._id; done[i] = true; });
    });
    return out;
  }
  const hasItem = (r) => !!String(r.item_no || '').trim();
  /** 같은 키의 n번째 줄 ↔ n번째 줄 (DB.upsert 의 여러 줄 표 규칙) 로 셈 — { add, upd } */
  const countAgainst = (rows, keys, base) => { const have = new Map(); base.forEach(p => { const k = kv(p, keys); have.set(k, (have.get(k) || 0) + 1); });
    const seen = new Map(); let add = 0, upd = 0; rows.forEach(r => { const k = kv(r, keys); const i = seen.get(k) || 0; seen.set(k, i + 1); if (i < (have.get(k) || 0)) upd++; else add++; }); return { add, upd }; };
  /** 같이 올린 수주 묶음 중 j 보다 먼저 반영되는 것 (고른 것, 화면 순서 = 반영 순서) 이 넣을 줄까지 더한 수주 — 미리보기 · 반영 방식이 반영 결과와 같게 (1.14.3 Codex 검토) */
  function batchBase(j) {
    let base = ERP.db.rows('po').slice();
    for (const x of (j.batch || [])) { if (x === j) break; if (x.table !== 'po' || !x.include || !(x.rows && x.rows.length)) continue;
      if (x.keys) { const sim = x.mode === 'all' ? new Set() : new Set(similarPo(x.rows, x.keys, base).map(s => s.row)); const have = new Set(base.map(p => kv(p, x.keys)));
        base = base.concat(x.rows.filter(r => !sim.has(r) && !have.has(kv(r, x.keys)))); }
      else base = base.concat(matchPoNone(x.rows.filter(hasItem), base).filter(r => !r._id)); }
    return base;
  }
  const poBatch = (jobs, self) => { self.batch = jobs; };   // p_data: 같이 올린 작업 목록 (화면이 쓰는 작업)
  /** 반영: PO 번호가 있는 줄 (생산관리 파일 · 수주서) — 같은 수주로 보이는 줄은 빼고 (반영 방식 all 이면 넣음) */
  function applyPo(job) {
    const sim = job.mode === 'all' ? [] : similarPo(job.rows, job.keys); const skip = new Set(sim.map(x => x.row));
    const r = ERP.db.upsert('po', job.rows.filter(x => !skip.has(x)), job.keys, { keep: job.keep, defaults: job.defaults });
    const res = { added: r.added, updated: r.updated }; if (r.locked) res.locked = r.locked; if (sim.length) res.skipped = sim.length;
    if (typeof job.after === 'function') job.after(job, res); return res;
  }
  /** 반영: PO 번호 없는 줄 (생산관리 파일) — 품번 있는 줄은 matchPoNone, 월 합계 줄은 예전 키 */
  function applyPoNone(job, dry) {
    const DB = ERP.db; const a = DB.upsert('po', matchPoNone(job.rows.filter(hasItem)), ['_id'], { dry }); const mo = job.rows.filter(r => !hasItem(r));
    const b = mo.length ? DB.upsert('po', mo, null, { dry }) : { added: 0, updated: 0 };
    const res = { added: a.added + b.added, updated: a.updated + b.updated }; if ((a.locked || 0) + (b.locked || 0)) res.locked = (a.locked || 0) + (b.locked || 0);
    if (!dry && typeof job.after === 'function') job.after(job, res); return res;
  }
  const poLab = (k) => { const c = ERP.TABLES.po.cols.find(x => x.k === k); return c ? ERP.colLabel(c) : k; };
  const poVal = (v) => (typeof v === 'number' ? ERP.fmt.n(v) : (v === undefined || v === null || v === '' ? '–' : String(v)));
  /** 미리보기: 추가 · 갱신 (· 같은 수주로 보여 뺌) — 같이 올린 앞 묶음이 넣을 줄까지 보고 셈 (batchBase). withDiff 면 바뀌는 값까지 (수주서) */
  function poPreview(j, withDiff) {
    const base = batchBase(j); const sim = j.mode === 'all' ? [] : similarPo(j.rows, j.keys, base); const skip = new Set(sim.map(x => x.row));
    const rest = j.rows.filter(x => !skip.has(x)); const c = countAgainst(rest, j.keys, base);
    const parts = [[L('추가', 'Thêm'), c.add, c.add ? 'info' : 'neutral'], [L('갱신', 'Cập nhật'), c.upd, 'neutral']];
    if (sim.length) parts.push([L('같은 수주로 보여 뺌', 'Giống đơn có sẵn — bỏ qua'), sim.length, 'warn']);
    const r = withDiff === false ? null : ERP.db.upsert('po', rest, j.keys, { keep: j.keep, defaults: j.defaults, dry: true });   // 바뀌는 값 = 지금 수주 표에 있는 줄
    const d = r ? [r.changes.map(c => c.row.po_no + ': ' + c.diff.map(x => poLab(x[0]) + ' ' + poVal(x[1]) + ' → ' + poVal(x[2])).join(' · ')).join(' / ')] : [];
    if (sim.length) d.push(L('넣지 않음 (오타 · 품번을 덜 읽음 — 다른 수주이면 반영 방식 "비슷한 줄도 넣기"): ', 'Không thêm (sai số · đọc thiếu mã — nếu là đơn khác chọn "Thêm cả dòng giống"): ')
      + sim.map(x => [x.row.po_no, x.row.item_no, ERP.fmt.n(Number(x.row.sets) || 0) + ' set'].join(' ') + ' = ' + L('있는 줄 ', 'dòng có sẵn ') + [x.like.po_no, x.like.item_no].join(' ')).join(' · '));
    return { parts, detail: d.filter(Boolean).join(' / ') };
  }
  /** 반영 방식: 같은 수주로 보이는 줄이 있을 때만 "비슷한 줄도 넣기" (this = 화면의 작업) */
  function poModes() {
    const one = L('PO · 품번 기준 갱신 · 추가', 'Cập nhật · thêm theo PO · mã');
    return this.mode === 'all' || similarPo(this.rows, this.keys, batchBase(this)).length ? { upsert: one + L(' (같은 수주로 보이는 줄은 빼고)', ' (bỏ dòng giống đơn có sẵn)'), all: L('비슷한 줄도 넣기', 'Thêm cả dòng giống') } : { upsert: one };
  }
  // 21차 (1.16.0): 19번째 칸 (Rate) 뒤는 머리글로 찾는다 — 작업지시서 정리 파일 (20칸: … Checking · Rate · mark) 은 20번째 칸이 mark,
  //   생산관리 파일 (23칸) 은 Packed · Diff · Y/N · Mark. 예전에는 칸 위치가 고정이라 작업지시서의 mark 를 포장수량으로 읽어 0 으로 덮었다
  //   (12-02 사본 시험: 포장수량 2,016 → 0) · mark 는 못 읽음. 머리글에 이름이 없으면 예전 위치 (그 위치에 다른 칸 이름이 있으면 그 칸은 없음)
  const PO_TAIL = { packed: [19, /^(packed|포장)/i], diff: [20, /^diff/i], yn: [21, /^y\s*\/?\s*n$/i], mark: [22, /^(mark|remark|비고)/i] };
  const poTail = (hdr) => { const at = {}; const name = (h) => (typeof h === 'string' ? h.trim() : '');
    Object.keys(PO_TAIL).forEach(k => { const [def, re] = PO_TAIL[k]; const i = hdr.findIndex((h, ci) => ci > 18 && re.test(name(h)));
      at[k] = i >= 0 ? i : (Object.keys(PO_TAIL).some(g => g !== k && PO_TAIL[g][1].test(name(hdr[def]))) ? -1 : def); });
    return at; };
  D('po', (n, M) => findRow(M, r => hasCell(r, /^Po No$/i) && hasCell(r, /^kind goods$/i), 0, 6) >= 0, (M) => {
    const hi = findRow(M, r => hasCell(r, /^Po No$/i), 0, 6); const rows = []; const at = poTail(M[hi] || []); const col = (r, k) => (at[k] >= 0 ? S(r, at[k]) : undefined);
    for (let i = hi + 1; i < M.length; i++) {
      const r = M[i]; if (!S(r, 0) || !isoRe.test(String(S(r, 0)))) continue;
      rows.push(pick({ date: S(r, 0), condition: T(S(r, 1)), customer: T(S(r, 2)), country: T(S(r, 3)), market: T(S(r, 4)), po_no: T(S(r, 5)), po_no2: T(S(r, 6)), item_no: T(S(r, 7)), manila_no: T(S(r, 8)), kind: fixDiv(T(S(r, 9))), color: T(S(r, 10)),
        rfid: T(S(r, 11)), kind2: T(S(r, 12)), color2: T(S(r, 13)), pcs: N(S(r, 14)) || 0, sets: N(S(r, 15)) || 0, cs: N(S(r, 16)) || 0, due: T(S(r, 17)), rate: N(S(r, 18)),
        packed: at.packed >= 0 ? N(col(r, 'packed')) || 0 : undefined, diff: N(col(r, 'diff')), yn: T(col(r, 'yn')), mark: T(col(r, 'mark')) }));
    }
    const noPo = rows.filter(r => !String(r.po_no || '').trim());
    const out = [{ table: 'po', rows: rows.filter(r => String(r.po_no || '').trim()), mode: 'upsert', keys: PO_KEYS, after: lockPcs, label: L('수주 (PO) 목록', 'Danh sách PO'),
      apply: applyPo, preview: (j) => poPreview(j, false), modes: poModes, onBatch: poBatch }];   // 1.14.3: 전체 교체 · 끝에 추가 없음 (다시 올려도 늘지 않게)
    if (noPo.length) out.push({ table: 'po', rows: noPo, mode: 'upsert', after: lockPcs, label: L('수주 (PO) 목록 — PO 번호 없는 줄', 'Danh sách PO — dòng không có số PO'), onBatch: poBatch,
      apply: (j) => applyPoNone(j, false), preview: (j) => { const base = batchBase(j); const w = matchPoNone(j.rows.filter(hasItem), base); const mo = countAgainst(j.rows.filter(r => !hasItem(r)), ERP.TABLES.po.nat || [], base);
        const add = w.filter(r => !r._id).length + mo.add, upd = w.filter(r => r._id).length + mo.upd; return { parts: [[L('추가', 'Thêm'), add, add ? 'info' : 'neutral'], [L('갱신', 'Cập nhật'), upd, 'neutral']] }; },
      modes: () => ({ upsert: L('갱신 · 추가 (PO 번호2 · 품번 · set · 납기로 같은 줄)', 'Cập nhật · thêm (cùng dòng theo số PO 2 · mã · bộ · ngày giao)') }) });
    return out;
  });

  // 1.13.11: 고객 수주서 (Binney & Smith 양식 — 시트 하나 = PO 하나). 사용자 "이런 형태로 수주를 받는다. 이파일 그대로 업로드해도 erp 수주등록에 반영할수있게"
  //   첫 줄 = 수입자 · 주문일자, 앞쪽에 PO 줄 (P.O. # · O/No. · SAP PO NO. · 크레욜라 P.O. # / Walmart · Target P.O. = PO 번호2), 품목 = ':' 칸 · 수량 · 단위 (set) 줄 +
  //   그 아래 박스 줄 (ct · cs) + Item No. 줄, 끝에 수출지 · 상검일. 날짜 칸은 '월 일' 서식이고 연도는 옆 칸 (날짜 칸의 숨은 연도는 틀린 때가 있음).
  //   pcs = set × 색상수 (수주서의 TOTAL pcs 수식은 첫 품목만 센다). 이미 있는 줄은 PO 번호 + 품번으로 찾아 세트 · 카톤 · pcs · 납기만 바꾼다.
  //   Item No. 가 없거나 pcs 단위인 품목 (벌크) 은 읽지 않고 알린다.
  const PO_KEEP = ['date', 'customer', 'country', 'market', 'kind', 'kind2', 'color', 'rfid'];
  const PO_LANDS = { 멕시코: 'Mexico', mexico: 'Mexico', 미국: 'USA', usa: 'USA', 영국: 'UK', uk: 'UK', 호주: 'AUS', australia: 'AUS', australlia: 'AUS', aus: 'AUS', 캐나다: 'Canada', canada: 'Canada' };
  const PO_KINDS = [[/미니\s*다이알|mini\s*dial/i, 'Mini'], [/다이알|dial/i, 'Dial'], [/펜슬|pencil/i, 'Pencil'], [/미니|mini/i, 'Mini'], [/유리|glass/i, 'Glass']];
  const PO_ITEM = /Item\s*No\.?\s*[:;：]?\s*([0-9A-Z][0-9A-Z.-]*[0-9A-Z])/i;
  // 1.14.3: "Item No : 68 7503 0 001" (띄어쓰기 · 점) — 품번 모양 (숫자 2 · 4 · 글자 1 · 숫자 3) 이면 '-' 로 잇는다 (예전: 앞의 68 까지만 → 생산관리 파일의 68-7503-0-001 과 두 줄)
  //   예전 읽기 (PO_ITEM) 보다 길게 읽을 때만 쓴다 — 68-7503-0-001-A 같은 꼬리 (-A) 를 자르지 않게 (1.14.3 Codex 검토)
  const PO_ITEM_SP = /Item\s*No\.?\s*[:;：]?\s*(([0-9]{2})[\s.-]+([0-9]{4})[\s.-]+([0-9A-Z])[\s.-]+([0-9]{3})((?:-[0-9A-Z]+)*))(?![0-9A-Z])/i;
  const poItem = (v) => { if (typeof v !== 'string') return null; const m = v.match(PO_ITEM), s = v.match(PO_ITEM_SP);
    if (s && (!m || s[1].length > m[1].length)) return s.slice(2, 6).join('-') + (s[6] || ''); return m ? m[1] : null; };
  const poLine = (s) => { const t = String(s || '').trim(); let m;
    if ((m = t.match(/^(Walmart|Target)\s*P\.?\s*O\.?\s*#?\s*[:：]?\s*([0-9][\w-]*)/i))) return { po2: m[2], shop: m[1] };
    if ((m = t.match(/^(?:크레욜라\s*|SAP\s*)?P\.?\s*O\.?\s*(?:#|NO\.?)?\s*[:：]?\s*([0-9][\w-]*)/i))) return { po: m[1] };
    if ((m = t.match(/^O\s*\/\s*No\.?\s*[:：]?\s*([0-9][\w-]*)/i))) return { po: m[1] };
    return null; };
  const poUnit = (v) => String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  const poItemStart = (r) => !!r && String(S(r, 1) || '').trim() === ':' && /^(set|pcs|ct|cs|ea)$/.test(poUnit(S(r, 5))) && N(S(r, 4)) !== null;
  const poStop = (r) => !!r && r.some(v => typeof v === 'string' && (/^\s*total\s*[:：]?\s*$/i.test(v) || v.trim() === '수출지'));
  /** 날짜 줄 (주문일자 · 상검일): 레이블 오른쪽의 날짜 칸 (월 일 서식 → YYYY-MM-DD) 월일 + 연도 칸 (숫자). 연도 칸이 없으면 날짜 그대로 */
  const poDate = (M, re) => { for (let i = 0; i < M.length; i++) { const r = M[i]; if (!r) continue; const c = r.findIndex(v => typeof v === 'string' && re.test(v.trim())); if (c < 0) continue;
    let y = null, d = null; for (let k = c + 1; k < r.length; k++) { const v = r[k]; if (d === null && typeof v === 'string' && isoRe.test(v)) d = v; else if (y === null && typeof v === 'number' && Number.isInteger(v) && v >= 1990 && v <= 2100) y = v; }
    if (d) return y ? (ERP.fmt.parseDate(y + d.slice(4)) || d) : d; } return null; };
  /** 지금 ERP 수주에 있는 이름 표기 (거래처 · 국가 · 시장) 로 맞춤 — 없으면 파일 글자 그대로 */
  const poSame = (raw, field) => { const n0 = norm(raw); if (!n0 || !ERP.db || !ERP.db.rows) return raw; const hit = ERP.db.rows('po').find(r => r[field] && norm(r[field]) === n0); return hit ? String(hit[field]) : raw; };
  D('po-sheet', (n, M) => /^수입자$/.test(String(S(M[0], 0) || '').trim()) && hasCell(M[0], /^주문일자$/) && findRow(M, r => !!poLine(S(r, 0)), 0, 12) >= 0, (M) => {
    let po = null, po2 = null, shop = null; for (let i = 0; i < 12 && i < M.length; i++) { const x = poLine(S(M[i], 0)); if (!x) continue; if (x.po2) { po2 = x.po2; shop = x.shop; } else if (!po) po = x.po; }
    M.some(r => (r || []).some(v => { const m = typeof v === 'string' && v.match(/Vivid\s*PO\s*No\.?\s*[:：]?\s*([\w-]+)/i); if (m && !po2) po2 = m[1]; return !!m; }));
    if (!po) { po = po2; po2 = null; }
    const notes = [];
    const who = T(S(M[0], 1)) || ''; const wm = who.match(/^([^(（]+?)\s*[(（]\s*([^)）]*)/); const custRaw = (wm ? wm[1] : who).trim(); const custLand = wm ? wm[2].trim() : '';
    const customer = poSame(custRaw, 'customer'); if (custRaw && customer === custRaw && !(ERP.db && ERP.db.rows('po').some(r => r.customer === custRaw))) notes.push(L('처음 보는 거래처: ', 'Khách hàng mới: ') + custRaw);
    const ex = M.find(r => r && String(S(r, 0) || '').trim() === '수출지'); const landRaw = ex ? String(S(ex, 1) || '').trim() : ''; const land = landRaw.replace(/\s*[(（].*$/, '').trim();
    let country = null, market = null;
    if (/^(target|walmart)$/i.test(land) || shop) { market = poSame(/^(target|walmart)$/i.test(land) ? land : shop, 'market'); country = PO_LANDS[norm(custLand)] || PO_LANDS[norm(land)] || null; }
    else if (land) { country = PO_LANDS[norm(land)] || poSame(land, 'country'); if (!PO_LANDS[norm(land)] && !(ERP.db && ERP.db.rows('po').some(r => r.country === country))) notes.push(L('처음 보는 수출지: ', 'Nơi xuất mới: ') + landRaw); }
    const date = poDate(M, /^주문일자$/); let due = poDate(M, /^상검일자?$/);
    if (!due) { due = poDate(M, /^선적일자?$/); notes.push(due ? L('상검일 없음 — 납기 = 선적일자', 'Không có ngày kiểm — ngày giao = ngày xuất') : L('상검일 없음 — 납기는 비워 둠', 'Không có ngày kiểm — để trống ngày giao')); }
    const items = [];
    for (let i = 0; i < M.length; i++) {
      const r = M[i]; if (!r) continue; if (r.some(v => typeof v === 'string' && v.trim() === '수출지')) break; if (!poItemStart(r)) continue;
      const blk = [r]; let j = i + 1; for (; j < M.length; j++) { if (poItemStart(M[j]) || poStop(M[j])) break; blk.push(M[j] || []); }
      let cs = null, item = null; blk.forEach((x, bi) => { if (bi && cs === null && /^(ct|cs)$/.test(poUnit(S(x, 5)))) cs = N(S(x, 4)); if (!item) x.some(v => { const t = poItem(v); if (t) item = t; return !!t; }); });
      items.push({ code: T(S(r, 0)) || '', desc: T(S(r, 2)) || '', unit: poUnit(S(r, 5)), q: N(S(r, 4)), cs, item }); i = j - 1;
    }
    const rows = [], skipped = [], noKind = [], noColor = [];
    items.forEach((it, idx) => {
      if (!it.item || it.unit === 'pcs' || it.unit === 'ea') { skipped.push(it); return; }
      const cm = it.desc.match(/\d+\s*색(?:\s*\+\s*\d+\s*색)*/); const color = cm ? String(cm[0].match(/\d+/g).reduce((a, d) => a + Number(d), 0)) : null;   // 1.14.3: "24색+6색" = 30 (예전: 24)
      const k = PO_KINDS.find(x => x[0].test(it.desc)); if (!k) noKind.push(it.desc); if (!color) noColor.push(it.desc);
      const sets = it.unit === 'set' ? it.q : null; const cs = it.unit === 'set' ? it.cs : it.q;
      rows.push(pick({ date, customer, country, market, po_no: po + (items.length > 1 ? '-' + (idx + 1) : ''), po_no2: po2, item_no: it.item, kind: k ? k[1] : null, color,
        sets, cs, pcs: sets !== null && color ? sets * Number(color) : null, due }));
    });
    if (skipped.length) notes.unshift(L('못 읽은 품목 ' + skipped.length + '개: ', 'Không đọc được ' + skipped.length + ' mục: ') + skipped.map(x => [x.code, x.desc, ERP.fmt.n(x.q), x.unit].filter(Boolean).join(' ') + ' (' + (!x.item ? L('Item No. 없음', 'không có Item No.') : L('벌크 · pcs 단위', 'hàng rời · đơn vị pcs')) + ')').join(', '));
    if (!items.length) notes.unshift(L('품목 줄을 찾지 못했습니다 (수주서 모양이 다름)', 'Không tìm thấy dòng hàng (mẫu đơn khác)'));
    if (noKind.length) notes.push(L('품목군을 모르는 설명 (비워 둠): ', 'Không rõ nhóm hàng (để trống): ') + noKind.join(', '));
    if (noColor.length) notes.push(L('색상수를 모르는 설명 (pcs 비워 둠): ', 'Không rõ số màu (để trống pcs): ') + noColor.join(', '));
    return [{ table: 'po', rows, mode: 'upsert', keys: PO_KEYS, keep: PO_KEEP, defaults: { kind2: '0', rfid: '0' }, preview: poPreview, apply: applyPo, label: L('수주서 PO ', 'Đơn hàng PO ') + (po || ''), note: notes.join(' · '),
      modes: poModes, onBatch: poBatch }];   // 이미 있는 줄은 세트 · 카톤 · pcs · 납기만 (keep). 1.14.3: 같은 수주로 보이는 줄은 빼고 (poModes · applyPo · 같이 올린 앞 묶음까지)
  });

  // history sheets of the production workbook (header row is found within the first 4 rows)
  const hdrIdx = (M, re1, re2, re3) => findRow(M, r => hasCell(r, re1) && (!re2 || hasCell(r, re2)) && (!re3 || hasCell(r, re3)), 0, 4);
  const DITTO = /^["“”„〃''‘’`´]+$/;
  const RAW_OF_INJ = { BARREL: 'PP', NOSECONE: 'PP', NOSE: 'PP', CASE: 'PP', PLUG: 'PP', BACKPLUG: 'PP', SPOON: 'PS', HOLDER: 'HDPE', CORE: 'LDPE' };   // 사용자 "spoon-ps / nose cone-pp / case-pp / barrel-pp / holder-hdpe / core-ldpe"
  const rawOfPart = (p) => RAW_OF_INJ[String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '')] || null;
  const hist = (id, hre, mapRow, proc, label) => D(id, (n, M) => hdrIdx(M, hre[0], hre[1], hre[2]) >= 0, (M, ctx) => {
    const since = ctx.since || '2026-01-01'; const rows = []; const prev = {}; const hi = hdrIdx(M, hre[0], hre[1], hre[2]);
    // 1.13.20: 머리 이름 → 칸 번호 (없으면 d) — 양식마다 칸이 다를 때 (2026 생산관리 파일의 사출 시트)
    const H = M[hi] || [], C = {}; const col = (re, d) => { const k = String(re); if (!(k in C)) { const i = H.findIndex(x => typeof x === 'string' && re.test(x.trim())); C[k] = i >= 0 ? i : d; } return C[k]; };
    for (let i = hi + 1; i < M.length; i++) { let r = M[i]; const d = S(r, 0); if (!d || !isoRe.test(String(d)) || d < since) continue; if (proc === 'INJ') { if (d !== prev.d) Object.keys(prev).forEach(k => delete prev[k]); (col(/^Division$/i, -1) >= 0 && col(/^수량$/, -1) >= 0 ? [col(/product classification/i, -1), col(/^Division$/i, -1), col(/^톤수$/, -1)] : [3, 2, 7]).filter(k => k >= 0).forEach(k => { const v = S(r, k); if (typeof v === 'string' && DITTO.test(v.trim())) { r = r.slice(); r[k] = prev[k] === undefined ? null : prev[k]; } else prev[k] = v; }); prev.d = d; }
      const o = mapRow(r, col); if (o) rows.push(Object.assign({ date: d, process: proc, shift: 'D', source: 'history' }, pick(o))); }
    rows.forEach(o => { if (o.ok_ea === undefined) o.ok_ea = o.ok_qty; if (o.ng_qty === undefined) o.ng_qty = 0; ERP.fillDiv(o); });
    return [{ table: 'prod_log', rows, mode: 'range', proc, label, hasSince: true }];
  });
  hist('h-inj', [/^Machine No\.$/, /product classification/i], (r, col) => {
    // 1.13.20: 2026 생산관리 파일의 사출 시트는 칸이 더 있다 (Column2 · Column3 · 캐비티2 · injection시간). 예전 칸 번호로 읽으면 양품 = injection시간 (11-03 08:36 업로드: 1월 5,937만 → 3만 5천)
    //          → Division · 수량 머리가 있으면 머리 이름으로 읽고, 예전 양식은 예전 칸 번호 그대로
    const nw = col(/^Division$/i, -1) >= 0 && col(/^수량$/, -1) >= 0; const c = (re, old) => (nw ? col(re, -1) : old);
    const mi = c(/^Machine No\.$/, 1), qi = c(/^수량$/, 12), pi = c(/product classification/i, 3);
    if (!S(r, mi) || !N(S(r, qi))) return null;
    const wh = N(S(r, c(/^가동시간$/, 4)));
    // 22차: 위와 같음 표시 (“) 줄은 부품 · 품목군을 윗줄에서 — 원료 이름이 비어 그 줄의 원료 사용량이 빠지던 것
    const part = T(S(r, pi)), div = fixDiv(T(S(r, c(/^Division$/i, 2)))), kg = N(S(r, c(/^원료\s*사용량/, 19)));
    return { machine_no: T(S(r, mi)), division: div, part, name: part, code: part, work_min: wh ? wh * 60 : null, cavity: N(S(r, c(/^캐비티$/, 5))), shots: N(S(r, c(/^Shot\s*수$/i, 11))), ct: N(S(r, c(/^CT$/i, 8))), weight_kg: N(S(r, c(/^중량\s*\(kg\)$/i, 9))),
      ok_qty: N(S(r, qi)) || 0, raw_material: T(S(r, c(/^원료$/, 18))) || (kg > 0 ? rawOfPart(part) : null), raw_kg: kg, machine: T(S(r, c(/^톤수$/, 7))) };
  }, 'INJ', L('이력: 사출 (Injection)', 'Lịch sử: Ép nhựa'));
  hist('h-ref', [/^Refill Code$/, /^Machine No$/], (r) => {
    if (!N(S(r, 10))) return null;
    return { machine_no: T(S(r, 1)), code: T(S(r, 2)), name: T(S(r, 4)), division: fixDiv(T(S(r, 5))), weight_kg: N(S(r, 6)), ok_qty: N(S(r, 10)) || 0, remark: S(r, 3) ? 'BM:' + S(r, 3) : null };
  }, 'REF', L('이력: 리필 (Refill)', 'Lịch sử: Ép lõi'));
  hist('h-asm', [/^Dep$/, /^Machine No$/], (r) => {
    const q = N(S(r, 9)) !== null ? N(S(r, 9)) : N(S(r, 7)); if (!q) return null;
    let ng = N(S(r, 15)); if (ng === null) ng = [10, 11, 12, 13, 14].reduce((a, c) => a + (N(S(r, c)) || 0), 0);
    return { machine_no: T(S(r, 2)), machine: T(S(r, 3)), code: T(S(r, 4)), name: T(S(r, 5)), division: fixDiv(T(S(r, 6))), ok_qty: q, ng_qty: ng || 0 };
  }, 'ASM', L('이력: 조립 (Assembly)', 'Lịch sử: Lắp ráp'));
  hist('h-wrp', [/^Machine No\.$/, /^Color Name$/, /^Loi$/], (r) => {
    if (!N(S(r, 6))) return null; return { machine_no: T(S(r, 1)), division: fixDiv(T(S(r, 2))), name: T(S(r, 3)), plan_qty: N(S(r, 4)), ok_qty: N(S(r, 6)) || 0, ng_qty: N(S(r, 7)) || 0 };
  }, 'WRP', L('이력: 권취 (Wrapping)', 'Lịch sử: Quấn giấy'));
  hist('h-pck', [/^PO#$/, /Qty Packing Set/], (r) => {
    if (!(N(S(r, 7)) || N(S(r, 12)))) return null;
    return { machine_no: T(S(r, 1)), po_no: T(S(r, 2)), code: T(S(r, 9)), division: fixDiv(T(S(r, 4))), po_qty: N(S(r, 6)), ok_qty: N(S(r, 7)) || 0, ok_ea: N(S(r, 12)) || 0, unit: 'set', name: S(r, 5) ? S(r, 5) + 'CL' : null };
  }, 'PCK', L('이력: 포장 (Packing)', 'Lịch sử: Đóng gói'));

  // BOM / masters
  D('bom', (n, M) => hasCell(M[0] || [], /^Retails No$/) && hasCell(M[0] || [], /^Color Code$/), (M) => {
    const rows = []; for (let i = 1; i < M.length; i++) { const r = M[i]; if (!S(r, 0) || !S(r, 1)) continue; rows.push(pick({ retail_no: T(S(r, 0)), color_code: T(S(r, 1)), color_name: T(S(r, 2)), division: T(S(r, 3)), n_colors: N(S(r, 4)), kind: T(S(r, 5)), nose_code: T(S(r, 8)), nose_color: T(S(r, 9)), refill_code: T(S(r, 10)), refill_color: T(S(r, 11)), barrel_code: T(S(r, 12)), barrel_color: T(S(r, 13)), holder: T(S(r, 14)), spoon: T(S(r, 15)) })); }
    return [{ table: 'bom', rows, mode: 'upsert', label: L('BOM (색상별)', 'BOM theo màu') }];
  });
  // 21차 (1.16.0): 칸은 머리글의 Item 위치부터 (BOM 파일 = C열, 작업지시서 정리 파일의 '아이템표' = A열 — 예전에는 C열 고정이라 아이템표를 2칸 밀려 읽음).
  //   아이템표 (주인님 품번 표: 모델·품명 · 속포장 · 확인할 점 · 출처 칸이 더 있음) 는 기본으로 넣지 않는다 — 품목 구성을 이 표로 바꿀 때만 체크
  const itemHdr = (r) => hasCell(r, /^Item$/) && hasCell(r, /^Manila$/i) && hasCell(r, /^Rfid$/i);
  D('item_bom', (n, M) => findRow(M, itemHdr, 0, 4) >= 0, (M, ctx) => {
    const hi = findRow(M, itemHdr, 0, 4); const c = M[hi].findIndex(x => typeof x === 'string' && /^Item$/.test(x)); const rows = [];
    for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (S(r, c) && !/^Item$/.test(S(r, c))) rows.push(pick({ item: T(S(r, c)), manila: T(S(r, c + 1)), kind: T(S(r, c + 2)), colors: N(S(r, c + 3)), rfid: T(S(r, c + 4)), kind2: T(S(r, c + 5)), cs: N(S(r, c + 6)) })); }
    const own = /아이템표/.test(String((ctx && ctx.sheet) || '')) || hasCell(M[hi], /^(출처|확인할 점|모델·품명)$/);
    return [Object.assign({ table: 'item_bom', rows, mode: 'upsert', label: L('품목 구성 (Item BOM)', 'Item BOM') },
      own ? { include: false, note: L('작업지시서 정리 파일의 아이템표 — 품목 구성을 이 표로 바꿀 때만 체크하세요', 'Bảng mã hàng của file 작업지시서 — chỉ chọn khi muốn thay Item BOM bằng bảng này') } : {})];
  });
  D('products', (n, M) => findRow(M, r => hasCell(r, /^Color name$/i) && hasCell(r, /Group Code/i), 0, 6) >= 0, (M) => {
    const rows = []; for (let i = 4; i < M.length; i++) { const r = M[i]; if (S(r, 1) && S(r, 2) && /^[A-Za-z]/.test(S(r, 1))) rows.push(pick({ code: T(S(r, 1)), color_name: T(S(r, 2)), group_code: T(S(r, 3)), kind: T(S(r, 4)), version: T(S(r, 5)), nose_code: T(S(r, 6)), refill_code: T(S(r, 7)), barrel_code: T(S(r, 8)), grp: T(S(r, 9)), sku: T(S(r, 10)), remarks: T(S(r, 11)) })); }
    return [{ table: 'products', rows, mode: 'upsert', label: L('제품 색상 (DMSP)', 'Danh mục màu SP (DMSP)') }];
  });
  D('recipes', (n, M) => hasCell(M[0] || [], /^English Name$/), (M) => {
    const hdr = M[0]; const rows = [];
    for (let i = 1; i < M.length; i++) { const r = M[i]; if (!S(r, 0)) continue; for (let j = 5; j < hdr.length; j++) { const h2 = hdr[j]; if (!h2 || /^열\d+$/.test(h2)) continue; const v = N(S(r, j)); if (v) rows.push({ code: T(S(r, 0)), sku: T(S(r, 1)), color: T(S(r, 2)), material: h2, coef: v }); } }
    return [{ table: 'recipes', rows, mode: 'upsert', label: L('배합표 (components)', 'Công thức phối liệu') }];
  });
  // 11차: BOM 사용량 (components 시트: code · item code · color · 원료별 g/개). 원재료 소요량(MRP) · 신고서 계산용 — 재고는 차감하지 않는다.
  // 최신 판을 올리면 통째로 바뀐다(전체 교체). 같은 코드가 두 번이면 첫 행을 쓰고 알린다. 글자만 있는 열(향기오일 이름)은 비고로.
  const usageHdr = (r) => { const n = (r || []).map(x => norm(x)); return n[0] === 'code' && n.includes('itemcode') && n.includes('color'); };
  D('recipes_usage', (n, M) => findRow(M, usageHdr, 0, 3) >= 0, (M) => {
    const hi = findRow(M, usageHdr, 0, 3); const H = M[hi]; const hn = H.map(x => norm(x));
    const ci = { code: hn.indexOf('code'), sku: hn.indexOf('itemcode'), color: hn.indexOf('color') };
    const cols = []; H.forEach((x, j) => { if (j === ci.code || j === ci.sku || j === ci.color) return; const name = typeof x === 'string' ? x.trim() : ''; if (!name || /^열\s*\d+$/.test(name)) return; cols.push({ j, name }); });
    const textOnly = (j) => { let t = 0, nn = 0; for (let i = hi + 1; i < M.length; i++) { const v = S(M[i], j); if (v === null || v === '') continue; if (typeof v === 'number') nn++; else t++; } return t > 0 && nn === 0; };
    const noteCols = cols.filter(c => textOnly(c.j)), matCols = cols.filter(c => !textOnly(c.j));
    const rows = [], seen = new Set(), dups = [], notes = new Map(); let products = 0;
    for (let i = hi + 1; i < M.length; i++) {
      const r = M[i]; const code = String(T(S(r, ci.code)) || '').trim(); if (!code) continue;
      const nt = noteCols.map(c => String(T(S(r, c.j)) || '').trim()).filter(Boolean).join(' · '); if (nt && !notes.has(code)) notes.set(code, nt);
      if (seen.has(code)) { if (!dups.includes(code)) dups.push(code); continue; }
      seen.add(code); products++;
      const sv = S(r, ci.sku); const sku = sv === null || sv === '' || sv === 0 || String(sv).trim() === '0' ? undefined : String(sv).trim();
      const color = String(T(S(r, ci.color)) || '').trim() || undefined;
      matCols.forEach(c => { const v = N(S(r, c.j)); if (!v) return; rows.push(pick({ code, sku, color, material: c.name, coef: v })); });
    }
    rows.forEach(r => { const nt = notes.get(r.code); if (nt) r.note = nt; });
    return [{ table: 'recipes', rows, mode: 'replace', kind: 'recipes_usage', products, dups, materials: matCols.length, label: L('BOM 사용량 · 배합표 (원료 g/개)', 'Định mức NVL (g/cái)'),
      modes: () => ({ replace: L('전체 교체 (최신 판으로 바꾸기)', 'Thay toàn bộ (bản mới nhất)'), upsert: L('같은 품목 · 원료만 갱신', 'Chỉ cập nhật mã · NL trùng') }),
      preview: (j) => ({ parts: [[L('품목', 'Mã'), j.products, 'info'], [L('원료 열', 'Cột NL'), j.materials, 'neutral'], [L('지금 배합표', 'Hiện có'), ERP.db.rows('recipes').length, 'neutral']].concat(j.dups.length ? [[L('중복 코드 (첫 행 사용)', 'Mã trùng (dùng dòng đầu)'), j.dups.length, 'warn']] : []),
        detail: L('재고는 차감하지 않습니다 — 원재료 소요량(MRP) · 신고서 계산용. "전체 교체"면 지금 배합표를 이 파일로 바꿉니다.', 'Không trừ tồn — chỉ để tính nhu cầu NVL (MRP) · tờ khai. "Thay toàn bộ" sẽ thay bằng file này.') + (j.dups.length ? L(' · 중복: ', ' · Trùng: ') + j.dups.slice(0, 8).join(', ') + (j.dups.length > 8 ? ' …' : '') : '') }),
      after: (j) => { const DB = ERP.db; DB.meta.recipeSrc = { file: j.file || '', at: new Date().toISOString(), products: j.products, rows: j.rows.length, dups: j.dups.slice(0, 300), mode: j.mode }; DB.saveMeta(); } }];
  });
  D('refill-spec', (n, M) => hasCell(M[0] || [], /^ERP Code$/i) && hasCell(M[0] || [], /^Phân loại$/), (M) => {
    const rows = []; for (let i = 1; i < M.length; i++) { const r = M[i]; if (S(r, 2) && S(r, 5)) rows.push(pick({ customer: T(S(r, 0)), kind: T(S(r, 1)), code: T(S(r, 2)), name: T(S(r, 3)), class: T(S(r, 4)), erp_code: T(S(r, 5)), plan_weight_g: N(S(r, 6)), g_per_pc: N(S(r, 7)), plan_qty: N(S(r, 8)) })); }
    return [{ table: 'refill_specs', rows, mode: 'upsert', label: L('리필 규격', 'Quy cách refill') }];
  });
  D('semi', (n, M) => hasCell(M[0] || [], /^Mã mặt hàng$/) && hasCell(M[0] || [], /^Danh mục mặt hàng$/), (M) => {
    const semi = [], sub = [];
    for (let i = 1; i < M.length; i++) { const r = M[i]; if (!S(r, 1)) continue; const cat = T(S(r, 3)) || ''; const o = pick({ code: T(S(r, 1)), name: T(S(r, 2)), category: cat, cl1: T(S(r, 4)), cl2: T(S(r, 5)), cl3: T(S(r, 6)) }); (/phụ/i.test(cat) ? sub : semi).push(o); }
    const out = []; if (semi.length) out.push({ table: 'semi_items', rows: semi, mode: 'upsert', label: L('반제품 목록', 'Bán thành phẩm') }); if (sub.length) out.push({ table: 'sub_materials', rows: sub, mode: 'upsert', label: L('부자재 목록', 'Vật liệu phụ') });
    return out;
  });
  D('submat', (n, M) => M.filter(r => typeof r[3] === 'string' && /Nguyên vật liệu phụ/i.test(r[3])).length > 5 && !hasCell(M[0] || [], /^Mã mặt hàng$/), (M) => {
    const rows = []; for (let i = 0; i < M.length; i++) { const r = M[i]; if (S(r, 1) && S(r, 2) && /phụ/i.test(S(r, 3) || '')) rows.push(pick({ code: T(S(r, 1)), name: T(S(r, 2)), category: T(S(r, 3)), customer: T(S(r, 4)), type: T(S(r, 5)), grp: T(S(r, 6)) })); }
    return [{ table: 'sub_materials', rows, mode: 'upsert', label: L('부자재 목록', 'Vật liệu phụ') }];
  });

  // movement slips
  D('movement', (n, M) => findRow(M, r => hasCell(r, /MATERIAL MOVEMENT SLIP/i), 0, 4) >= 0, (M, ctx) => {
    const date = (M.slice(0, 4).flat().find(x => typeof x === 'string' && isoRe.test(x))) || ERP.fmt.today();
    const hi = findRow(M, r => hasCell(r, /^Item code/i), 0, 12); const rows = [];
    const proc = /nh[ựu]a/i.test(ctx.sheet) ? 'Injection' : /l[õo]i/i.test(ctx.sheet) ? 'Refill' : '';
    for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!S(r, 1) || !S(r, 2) || (N(S(r, 4)) === null && N(S(r, 5)) === null)) continue; rows.push(pick({ date, slip_type: 'Transfer of Semi-product', from_proc: proc, item_code: T(S(r, 1)), model: T(S(r, 2)), kind: T(S(r, 3)), qty_in: N(S(r, 4)) || 0, qty_out: N(S(r, 5)) || 0, total: N(S(r, 6)) || ((N(S(r, 4)) || 0) + (N(S(r, 5)) || 0)), work_time: T(S(r, 7)), remark: T(S(r, 8)) })); }
    return [{ table: 'movements', rows, mode: 'range', label: L('이동전표 ', 'Phiếu chuyển hàng ') + proc, note: L('전표 구분은 기본값(반제품 이동)입니다. 필요하면 수정하세요.', 'Loại phiếu mặc định: chuyển bán thành phẩm.') }];
  });

  // daily production reports
  function dailyKind(M) {
    const head = M.slice(0, 9).map(rowText).join(' | ');
    if (!/BÁO CÁO SẢN XUẤT HÀNG NGÀY/i.test(head)) return null;
    if (/Hot foil|In chuy/i.test(head)) return 'STP';
    if (/Refill Forming|Tạo ruột lõi/i.test(head)) return 'REF';
    if (/Paper wrapped|Quấn giấy/i.test(head)) return 'WRP';
    if (/Packing|Đóng gói/i.test(head)) return 'PCK';
    if (/Ass\s*\(|Lắp ráp/i.test(head)) return 'ASM';
    return null;
  }
  /** 생산일자: 처음 9행의 날짜 칸(ISO) → "생산일자 / Ngày sản xuất" 옆 칸의 글자 날짜 → 못 찾으면 null (화면에서 날짜를 넣게 한다) */
  const dailyDate = (M) => {
    for (let i = 0; i < 9 && i < M.length; i++) { const x = M[i].find(v => typeof v === 'string' && isoRe.test(v)); if (x) return x; }
    for (let i = 0; i < 9 && i < M.length; i++) {
      const r = M[i]; const li = r.findIndex(v => typeof v === 'string' && /생산일자|ngày sản xuất|ngay san xuat/i.test(v)); if (li < 0) continue;
      for (let j = li + 1; j < r.length; j++) { const d = ERP.fmt.parseDate(r[j]); if (d) return d; }
    }
    return null;
  };
  /** "1. 작업장명 / Tên công đoạn" 옆 칸 (예: "Ass ( floor 1 ) / Lắp ráp tầng 1") — 같은 날 다른 층 일보를 구분한다 */
  const dailyPlace = (M) => {
    for (let i = 0; i < 9 && i < M.length; i++) {
      const r = M[i]; const li = r.findIndex(v => typeof v === 'string' && /작업장명|tên công đoạn|ten cong doan/i.test(v)); if (li < 0) continue;
      for (let j = li + 1; j < r.length; j++) { const v = r[j]; if (typeof v === 'string' && v.trim() && !/생산일자|ngày sản xuất/i.test(v)) return v.replace(/\s+/g, ' ').trim(); }
    }
    return '';
  };
  /** 조: 시트 이름(Ca ngày / Ca đêm · Day / Night · 주간 / 야간) → 행의 DAY/NIGHT 칸 → 기본 D */
  const shiftOfName = (n) => { const f = norm(n); if (/cadem|night|야간/.test(f)) return 'N'; if (/cangay|day|주간/.test(f)) return 'D'; return null; };
  const shiftCell = (v, d) => { const f = norm(v); if (!f) return d; if (/^(d|day|ngay|cangay|주간)$/.test(f)) return 'D'; if (/^(n|night|dem|cadem|야간)$/.test(f)) return 'N'; return d; };
  /** 일보 품목군: 누적 시트의 같은 코드 → ERP CODE 제품군별로 누적 시트에서 가장 많이 쓴 품목군 → 설비 이름 */
  const divIndex = () => !ERP.db ? { code: () => null, line: () => null } : ERP.db.memo('xl.divIdx', ['prod_log', 'items'], () => {
    const byCode = new Map(), byLine = new Map(); const INV = ERP.inv; const IT = INV ? INV.items() : null;
    const bump = (m, k, d) => { let o = m.get(k); if (!o) m.set(k, o = new Map()); o.set(d, (o.get(d) || 0) + 1); };
    ERP.db.rows('prod_log').forEach(r => {
      if (r.source !== 'history' || !r.division || r.code === undefined || r.code === null) return; bump(byCode, String(r.code).toUpperCase(), r.division);
      const it = IT && IT.get(r.code); const line = it ? INV.info(it).line : ''; if (line) bump(byLine, line, r.division);
    });
    const top = (o) => { let best = null, n = -1; o.forEach((v, k) => { if (v > n) { n = v; best = k; } }); return best; };
    return { code: (c) => { const o = byCode.get(String(c || '').toUpperCase()); return o ? top(o) : null; }, line: (l) => { const o = byLine.get(l); return o ? top(o) : null; } };
  });
  const dailyDiv = (code, machine) => {
    code = ERP.cpCode(code); const X = divIndex(); const d1 = X.code(code); if (d1) return d1;
    const INV = ERP.inv; const it = INV && INV.items().get(code); const d2 = it ? X.line(INV.info(it).line) : null; if (d2) return d2;
    const m = String(machine || ''); return /mini/i.test(m) ? 'Mini' : /click/i.test(m) ? 'Click pencil' : /pencil/i.test(m) ? 'Pencil' : /regular|dial/i.test(m) ? 'Dial' : null;
  };
  const poItemsOf = (po) => { const s = new Set(); if (po && ERP.db) ERP.db.rows('po').forEach(p => { if (String(p.po_no) === String(po) && p.item_no) s.add(norm(p.item_no)); }); return s; };
  /** 같은 날짜 · 공정의 누적 시트(history) 행이 있는 일보 행 수 (미리보기 안내 · 기본 건너뜀) */
  XL.overlapOf = (rows) => { if (!ERP.db) return 0; const hist = new Set(); ERP.db.rows('prod_log').forEach(r => { if (r.source === 'history') { hist.add(r.date + '|' + r.process); hist.add('F' + XL.dayProc(r)); } }); return (rows || []).filter(r => r.source !== 'history' && hist.has(r.source === 'foreman' ? 'F' + XL.dayProc(r) : r.date + '|' + r.process)).length; };
  const okRow = (r, i) => S(r, i) !== null && String(S(r, i)) !== '0';
  const fileDateNote = (d) => L('생산일자 칸을 읽지 못해 파일 이름의 날짜 (' + d + ') 를 씁니다 — 맞는지 확인하세요.', 'Không đọc được ô ngày sản xuất — dùng ngày trong tên file (' + d + '), hãy kiểm tra.');
  // ---------------- 22차 (v1.17.0): 작업반장 일보 (사용자 2026-12-22 "작업반장들이 실제로 사용하는 엑셀형식을 업로드할거고 반장들 컴퓨터에 erp설치해서 직접 업로드하게 할거다") ----------------
  // 출처 (source) = 'foreman'. 같은 날짜 · 공정은 반장 일보가 우선 (사용자 "반장 파일 우선"): 올리면 그날 누적 이력 · 예전 일보 줄을 바꾸고, 나중에 생산관리 파일을 올려도 그날은 덮지 않는다 (applyTable).
  // 칸은 머리글 이름으로 찾는다 (한국어 · 베트남어 두 줄 머리)
  XL.isDaily = (r) => !!r && (r.source === 'daily-report' || r.source === 'template' || r.source === 'foreman');
  // 포장은 반장이 둘이다: 포장 일보 (BÁO CÁO ĐG) 와 종이 권취 일보의 박스 포장 (Glass) — 서로 지우지 않게 나눈다
  const dayProc = XL.dayProc = (r) => r.date + '|' + r.process + (r.process === 'PCK' && /^glass$/i.test(ERP.normDiv(r.division) || '') ? '|Glass' : '');
  // 반장 일보끼리: 포장 일보와 권취 파일의 박스 포장 (설비 PK) 은 품목군이 아니라 어느 파일인지로 가른다 (포장 일보에도 Glass 수주가 있을 수 있음)
  const placeKey = ERP.merge.placeKey;   // 1.18.1: 합치기 (merge.js) 와 같은 규칙
  /** 이 작업이 바꾸는 반장 일보들. 권취 파일에 박스 포장 표가 있는데 줄이 없으면 (0 으로 고침) 그날 박스 포장도 비운다 */
  const foremanPlaces = (rows, job) => { const f = rows.filter(r => r.source === 'foreman'); const ks = new Set(f.map(placeKey)); if (job && job.emptyBox) f.forEach(r => ks.add(placeKey({ date: r.date, process: 'PCK', machine: 'PK', workplace: r.workplace }))); return ks; };
  /** 같은 날 · 공정인데 작업장 칸만 다른 반장 일보 → 작업장 이름들 (고친 파일이면 바뀌지 않고 더해지므로 미리보기에서 알림) */
  XL.foremanOther = (rows) => { const f = (rows || []).filter(r => r.source === 'foreman'); if (!f.length || !ERP.db) return []; const ks = new Set(f.map(placeKey)), head = (r) => placeKey(r).split('|').slice(0, 3).join('|'), hs = new Set(f.map(head)); const o = new Set(); ERP.db.rows('prod_log').forEach(r => { if (r.source === 'foreman' && hs.has(head(r)) && !ks.has(placeKey(r))) o.add(r.workplace || L('(빈칸)', '(trống)')); }); return Array.from(o); };
  /** 같은 날 · 공정 · 작업장에 이미 있는 반장 일보 → { n, qty } (다시 올리면 바뀜 — 날짜를 잘못 적은 다른 날 파일인지 미리보기에서 알림) */
  XL.foremanPrev = (rows, job) => { const ks = foremanPlaces(rows || [], job); const o = { n: 0, qty: 0 }; if (ks.size) ERP.db.rows('prod_log').forEach(r => { if (r.source === 'foreman' && ks.has(placeKey(r))) { o.n++; o.qty += +r.ok_qty || 0; } }); return o; };
  /** 함께 올린 서로 다른 파일이 같은 날 · 공정 · 작업장이면 그 목록 (뒤 파일이 앞 파일을 지우므로 반영하지 않는다) */
  XL.foremanClash = (jobs) => { const at = new Map(), out = []; jobs.forEach(j => { new Set(j.rows.filter(r => r.source === 'foreman').map(placeKey)).forEach(k => { const e = at.get(k); if (e && e !== j) out.push([k.split('|')[0], ERP.procName(k.split('|')[1]), e.file || e.sheet, j.file || j.sheet]); else at.set(k, j); }); }); return out; };
  /** 반장 일보가 이미 있는 날짜 · 공정과 겹치는 누적 이력 줄 수 (미리보기 안내 · 반영에서 건너뜀) */
  XL.foremanDays = () => new Set((ERP.db ? ERP.db.rows('prod_log') : []).filter(r => r.source === 'foreman').map(dayProc));
  /** 생산일자: 1 ~ 12일은 날짜 칸이 일 · 월이 바뀌어 저장된다 (12월 1일 → 1월 12일: 베트남식 01/12/2026 을 미국식 엑셀이 읽음). 파일 이름의 날짜, 없으면 오늘에 가까운 쪽으로 바로잡는다 */
  const swapDM = (d) => { const p = String(d || '').split('-'); return p.length === 3 && +p[2] <= 12 && p[1] !== p[2] ? p[0] + '-' + p[2] + '-' + p[1] : null; };
  XL.foremanDate = function (cell, fileDate, today) {
    const sw = swapDM(cell); const F = ERP.fmt;
    if (!cell) return { date: fileDate || '', how: fileDate ? 'file' : 'none' };
    if (sw && fileDate && fileDate !== cell && fileDate === sw) return { date: sw, how: 'swap' };
    if (sw && !fileDate) { const a = Math.abs(F.diffDays(cell, today)), b = Math.abs(F.diffDays(sw, today)); if (a > 20 && b <= 20) return { date: sw, how: 'ask' }; }   // 파일 이름에 날짜가 없으면 짐작일 뿐 — 사람이 확인하고 고른다
    return { date: cell, how: 'cell' };
  };
  const foremanHead = (M, res, from, to) => { for (let i = from || 0; i < Math.min(M.length - 1, to || 12); i++) { const t = (c) => [M[i][c], (M[i + 1] || [])[c]].map(v => (typeof v === 'string' ? v : '')).join(' / ').replace(/\s+/g, ' ').normalize('NFC');
    const at = {}; let all = true; Object.keys(res).forEach(k => { let c = -1; for (let j = 0; j < M[i].length; j++) if (res[k].test(t(j))) { c = j; break; } if (c < 0) all = false; at[k] = c; }); if (all) return { i, at }; } return null; };
  const askNote = (d) => L('⚠ 날짜 칸의 일 · 월이 바뀐 것 같아 ' + d + ' 로 읽었습니다 — 날짜를 확인하고 체크하세요', '⚠ Ô ngày có thể bị đảo ngày / tháng, đọc là ' + d + ' — hãy kiểm tra ngày rồi đánh dấu chọn');
  const foremanJob = (M, ctx, proc, rows, notes) => {
    const D0 = XL.foremanDate(dailyDate(M), XL.fileDate(ctx.file), ERP.fmt.today()); const date = D0.date; const workplace = dailyPlace(M) || undefined;
    if (D0.how === 'swap') notes.unshift(L('날짜 칸의 일 · 월이 바뀌어 있어 ' + date + ' 로 읽었습니다', 'Ô ngày bị đảo ngày / tháng — đọc là ' + date));
    if (D0.how === 'ask') notes.unshift(askNote(date)); if (D0.how === 'file') notes.unshift(fileDateNote(date)); if (!date) notes.unshift(L('생산일자를 읽지 못했습니다 — 날짜를 넣으면 반영할 수 있습니다.', 'Không đọc được ngày sản xuất — hãy nhập ngày để áp dụng.'));
    const out = rows.map(o => pick(Object.assign({ date, process: proc, shift: 'D', source: 'foreman', workplace }, o)));
    return [{ table: 'prod_log', rows: out, mode: 'range', proc, label: L('반장 일보 · ', 'Báo cáo tổ trưởng · ') + ERP.procName(proc) + ' ' + (date || L('(날짜 없음)', '(chưa có ngày)')), hasShift: true, date, needDate: !date, include: out.length > 0 && !!date && D0.how !== 'ask', ask: D0.how === 'ask', overlapMode: 'replace', note: notes.join(' · ') }];
  };
  const itemsNow = () => { const x = ERP.inv && ERP.inv.items(); return { size: x ? x.m.size : 0, get: (c) => (x ? x.get(c) : null) }; };
  const val0 = (v) => (v === null || String(v).trim() === '' || String(v).trim() === '0' ? null : T(v).trim());   // 빈 줄의 찾기 수식은 0

  // 포장 (BÁO CÁO ĐG): PO Number (Cus No · Cra No) · Product name · Item code · Retail No · PO Q'ty (Carton · Set) · Product Q'ty (set) · Packed % · NG qty (ea).
  //   사용자 "아이템코드하고 리테일 넘버 그리고 product set 수량을 반영되게 할거다. ng qty(ea)는 불량률로"
  const FPCK = { po: /Cra No/i, name: /Product name/i, item: /Item code/i, retail: /Retail No/i, set: /Product Q/i, ng: /NG qty/i };
  D('foreman-pck', (n, M) => !!foremanHead(M, FPCK), (M, ctx) => {
    const H = foremanHead(M, FPCK), c = H.at; const poSet = (M[H.i + 1] || []).findIndex(v => typeof v === 'string' && /^set$/i.test(v.trim()));
    const POS = ERP.db ? ERP.db.rows('po') : [], IT = itemsNow(); const rows = [], noCode = [], noPens = []; let noNg = 0;
    const same = (a, b) => norm(a) === norm(b);
    for (let i = H.i + 2; i < M.length; i++) {
      const r = M[i]; const q = N(S(r, c.set)), ng = ngOf(M, i, c.ng); const po0 = val0(S(r, c.po)), name = val0(S(r, c.name)); if (!(q > 0) && !(ng > 0)) continue; if (!po0 && !name && !val0(S(r, c.item))) continue;   // 빈 줄 · 합계 줄
      let code = val0(S(r, c.item)); const retail = val0(S(r, c.retail));
      // PO 번호 뒤의 -1 · -2 (한 PO 의 품번 순서) 는 ERP 수주에 그 번호가 없고 앞 번호에 그 품번이 있을 때만 뗀다
      let po = po0; if (po0 && !POS.some(p => String(p.po_no) === po0)) { const b = po0.replace(/-\d{1,2}$/, ''); if (b !== po0 && code && POS.some(p => String(p.po_no) === b && same(p.item_no, code))) po = b; }
      const lines = POS.filter(p => po && String(p.po_no) === po); if (!code && lines.length === 1) code = lines[0].item_no;
      const inName = (p) => String(p.item_no || '').length >= 6 && String(name || '').includes(String(p.item_no));   // 예: "Bic 8805085"
      const line = lines.find(p => same(p.item_no, code)) || POS.find(p => code && same(p.item_no, code)) || POS.find(inName) || null;
      const itc = code ? IT.get(code) : null, itr = retail ? IT.get(retail) : null; const m = String(name || '').match(/(\d+)\s*ct\b/i);
      const pens = m ? +m[1] : (line && N(line.color)) || (itr && N(itr.pcs_per_set)) || (itc && N(itc.pcs_per_set)) || 0;
      const div = line && line.kind ? line.kind : /click/i.test(name) ? 'Click Pencil' : /mini/i.test(name) ? 'Mini' : /regular|dial/i.test(name) ? 'Dial' : /pencil/i.test(name) ? 'Pencil' : null;
      if (!code) noCode.push(po0 || name); if (!pens) noPens.push(name || code || po0); if (ng === null) noNg++;
      rows.push({ po_no: po, code, item: !itc && itr ? itr.code : null, retail_no: retail, name, division: fixDiv(div), po_qty: poSet >= 0 ? N(S(r, poSet)) || null : null, ok_qty: q || 0, ok_ea: pens ? (q || 0) * pens : 0, unit: 'set', ng_qty: ng, remark: po !== po0 ? 'PO ' + po0 : null });
    }
    return foremanJob(M, ctx, 'PCK', rows, [noCode.length ? L('품번을 못 읽은 줄: ', 'Dòng không đọc được mã hàng: ') + noCode.join(', ') : '', noPens.length ? L('세트 안 자루 수를 몰라 불량률을 못 내는 줄: ', 'Không rõ số cây / bộ nên không tính được tỷ lệ lỗi: ') + noPens.join(', ') : '',
      noNg ? L('NG 칸을 읽지 못한 줄 ' + noNg + '개', noNg + ' dòng không đọc được NG') : ''].filter(Boolean));
  });

  // 리필 성형 (Báo cáo ép lõi): MC · MC No. · Product Code · Description · Kind · Plan … · Real Weight(g) · Real qty(ea) · Loss Weight (g) · DAY NIGHT.
  //   사용자 "product code 색깔 생산일자를 중요하게 본다. real weight, real qty이다. plan weight. plan qty.는 무시한다. 로스 웨이트도 불량율과 똑같이 관리한다. day night 도 무시"
  const FREF = { mc: /^MC \//i, no: /MC No/i, code: /Product Code/i, name: /Description/i, wt: /Real Weight/i, qty: /Real qty/i, loss: /Loss Weight/i };
  const REF_DIV = { mini: 'Mini', dial: 'Dial', regular: 'Dial', pencil: 'Pencil', peel: 'Lead', rainbow: 'Mini' };   // 설비 이름 → 품목군 (Peel = 유리용 종이 권취 심, 누적 이력과 같은 이름 Lead)
  D('foreman-ref', (n, M) => !!foremanHead(M, FREF), (M, ctx) => {
    const H = foremanHead(M, FREF), c = H.at; const IT = itemsNow(); const rows = [], noItem = new Set(), big = [];
    for (let i = H.i + 2; i < M.length; i++) {
      const r = M[i]; const code = val0(S(r, c.code)), q = N(S(r, c.qty)), g = N(S(r, c.wt)), l = N(S(r, c.loss)); if (!code || !(q > 0 || g > 0 || l > 0)) continue;
      if (IT.size && !IT.get(code)) noItem.add(code); if (l > 0 && l / (l + (g || 0)) >= 0.1) big.push(code + ' ' + ERP.fmt.n(l / 1000, 1) + ' kg');
      const mc = val0(S(r, c.mc)); rows.push({ machine: mc, machine_no: val0(S(r, c.no)), code, name: val0(S(r, c.name)), division: fixDiv(REF_DIV[String(mc || '').toLowerCase()] || mc), ok_qty: q || 0, ok_ea: q || 0, weight_kg: g === null ? null : Math.round(g) / 1000, loss_kg: l === null ? null : Math.round(l) / 1000 });
    }
    return foremanJob(M, ctx, 'REF', rows, [noItem.size ? L('ERP 품목에 없는 코드: ', 'Mã chưa có trong ERP: ') + Array.from(noItem).join(', ') : '', big.length ? L('⚠ 로스가 10% 이상인 줄 (적은 숫자를 확인하세요): ', '⚠ Dòng hao hụt từ 10% (hãy kiểm tra số): ') + big.join(', ') : ''].filter(Boolean));
  });

  // 조립 (BÁO CÁO LẮP RÁP): 시트 두 장 (Ca ngày · Ca đêm), Ass'y Machine · MC No · Code · Description · Kind · Ok Q'ty · NG Q'ty · Refill/Barrel/Spoon/Holder/Nose 날짜 · Tổng.
  //   사용자 "ca ngay/ca dem 으로 시트가 나눠져있는대 erp에는 따로 구분하지않고 전체수량을 넣어야한다 … ok Q'ty 수량을 적용한다 … ng q'ty는 불량수량으로 관리 … 오른쪽 refill barrel spoon holder 는 … 무시한다 … Tong 수량도 무시"
  const FASM = { mc: /Ass'?.?y Machine/i, no: /MC No/i, code: /^Code\b/i, name: /Description/i, kind: /^Kind\b/i, ok: /Ok Q/i, ng: /NG Q/i };   // Kind 칸이 없는 예전 일보 (시작 · 끝 시각이 있는 모양) 는 아래 'daily' 로
  /** NG 칸: 빈칸 · '-' = 불량 0 (사용자 2026-12-22 조립 · 포장), 깨진 수식 (#REF! …) · 글 = 못 읽음 (null) */
  const ngOf = (M, i, c) => { const v = S(M[i], c); return v === null ? (M.err && M.err.has(i + ',' + c) ? null : 0) : /^[\s-]*$/.test(String(v)) ? 0 : N(v); };
  const asmDiv = (mc) => (/click|cp tester/i.test(mc) ? 'Click pencil' : /mini/i.test(mc) ? 'Mini' : /regular|dial/i.test(mc) ? 'Dial' : /pencil/i.test(mc) ? 'Pencil' : null);
  /** 같은 설비 · 번호 · 코드는 한 줄로 (주간 + 야간). 빈 NG 칸 = 불량 0 (사용자 "3번은 불량0개라는 뜻"). NG 칸에 읽지 못할 글이 있는 줄만 섞지 않고 알린다 */
  const sumAsm = (rows) => { const m = new Map(); rows.forEach(r0 => { const r = ERP.prodCode(Object.assign({}, r0)) || r0; const k = [r.machine, r.machine_no, r.code, r.ng_qty === undefined ? 'x' : ''].map(v => String(v === undefined ? '' : v)).join('|'); const o = m.get(k);
    if (!o) { m.set(k, r); return; } o.ok_qty += r.ok_qty; o.ok_ea += r.ok_ea; if (r.ng_qty !== undefined) o.ng_qty = (o.ng_qty || 0) + r.ng_qty; }); return Array.from(m.values()); };
  D('foreman-asm', (n, M) => !!foremanHead(M, FASM), (M, ctx) => {
    const H = foremanHead(M, FASM), c = H.at; const IT = itemsNow(); const rows = [], noItem = new Set(), noCode = []; let noNg = 0;
    for (let i = H.i + 2; i < M.length; i++) {
      const r = M[i]; const q = N(S(r, c.ok)), ng = ngOf(M, i, c.ng), code = val0(S(r, c.code)), mc = val0(S(r, c.mc)); if (!(q > 0) && !(ng > 0)) continue; if (!code && !mc) continue;
      const o = { machine: mc, machine_no: val0(S(r, c.no)), code, name: val0(S(r, c.name)), division: fixDiv(asmDiv(String(mc || ''))), ok_qty: q || 0, ok_ea: q || 0, ng_qty: ng };
      if (!code) noCode.push(i + 1); else if (IT.size && !IT.get(ERP.cpCode(code))) noItem.add(code); if (ng === null) noNg++; rows.push(o);
    }
    const out = foremanJob(M, ctx, 'ASM', rows, [noCode.length ? L('코드가 빈 줄 (엑셀 행): ', 'Dòng thiếu mã (dòng Excel): ') + noCode.join(', ') : '', noItem.size ? L('ERP 품목에 없는 코드: ', 'Mã chưa có trong ERP: ') + Array.from(noItem).join(', ') : ''].filter(Boolean));
    out[0].rows = sumAsm(out[0].rows); out[0].noNg = noNg; return out;
  });
  /** 조립 일보의 주간 · 야간 시트는 한 작업으로 합친다 (따로 반영하면 뒤 시트가 앞 시트를 지운다). 날짜가 다르면 따로 두고 알린다 */
  const asmDate = (j) => (j.rows.length ? j.rows[0].date || '' : j.date || '');   // 화면에서 고친 날짜는 줄에 있다
  const joinAsm = XL.joinAsm = (jobs) => { if (jobs.filter(j => j.id === 'foreman-asm').length < 2) return jobs;
    jobs = jobs.map(j => (j.id === 'foreman-asm' ? Object.assign({}, j) : j)); const a = jobs.filter(j => j.id === 'foreman-asm'); const gone = new Set();   // 사본에서 합친다 (반영이 중간에 멈춰도 화면의 작업은 그대로)
    a.forEach((j, i) => { if (gone.has(j)) return; a.slice(i + 1).forEach(k => { if (gone.has(k) || k.book !== j.book || (k.rows.length && j.rows.length && asmDate(k) !== asmDate(j))) return; if (!j.rows.length) { j.date = k.date; j.needDate = k.needDate; j.label = k.label; }
      j.rows = sumAsm(j.rows.concat(k.rows)); j.sheet += ' + ' + k.sheet; j.note = Array.from(new Set([j.note, k.note].filter(Boolean))).join(' · '); j.noNg = (j.noNg || 0) + (k.noNg || 0); j.ask = !!(j.ask || k.ask); j.include = j.rows.length > 0 && !j.needDate && !j.ask; gone.add(k); }); });
    return jobs.filter(j => !gone.has(j)); };
  /** 읽은 뒤: 합치고, 못 읽은 NG 줄 수와 날짜가 다른 시트를 알린다 */
  const finishAsm = (jobs) => { const out = joinAsm(jobs), a = out.filter(j => j.id === 'foreman-asm'); a.forEach(j => { if (j.noNg) j.note = [j.note, L('NG 칸을 읽지 못한 줄 ' + j.noNg + '개', j.noNg + ' dòng không đọc được NG')].filter(Boolean).join(' · '); });
    if (a.length > 1) a.forEach(j => { j.note = [L('⚠ 주간 · 야간 시트의 날짜가 서로 다릅니다 — 날짜를 확인하세요', '⚠ Ngày của ca ngày và ca đêm khác nhau — hãy kiểm tra ngày'), j.note].filter(Boolean).join(' · '); j.include = false; });
    return out; };

  // 종이 권취 (Báo cáo Quấn giấy): 위 표 WR = 권취 (MC · MC No · Color code · Color name · PO No. · Product Q'ty · NG Q'ty · 주야), 아래 표 PK = 박스 포장 (Product Code · Products Color · PO No. · … · Sản lượng CT · set · ea).
  //   사용자 "mc줄의 wr은 warrping 이다. / mc no 기계번호 color code로 되있는데 item code로 반영한다./ color name 색이름/ po no 와 오른쪽 생산수량을 중요하게 본다./ ng 수량은 불량율로 관리 / mc줄의 pk는 packing 으로 박스포장 수량을 말한다 ct로 되있다. 오른쪽끝의 san luong(ea)를 중요하게 본다"
  //   Product Q'ty 는 NG 가 들어간 수 — 누적 이력과 같게 양품 = 생산수량 − NG, 생산수량은 plan_qty 칸 (12월 이력과 맞춰 확인)
  const FWRP = { mc: /^MC\b/i, no: /MC No/i, code: /Color code/i, name: /Color name/i, po: /PO No/i, qty: /Product Q/i, ng: /NG Q/i };
  const FBOX = { mc: /^MC\b/i, no: /MC No/i, code: /Product Code/i, name: /Products? Color/i, po: /PO No/i, ct: /Sản lượng \(CT\)/i, set: /Sản lượng \(set\)/i, ea: /Sản lượng \(ea\)/i };
  D('foreman-wrp', (n, M) => !!foremanHead(M, FWRP), (M, ctx) => {
    const H = foremanHead(M, FWRP), B = foremanHead(M, FBOX, H.i + 1, M.length), IT = itemsNow(); const w = [], p = [], byName = new Map(), noItem = new Set(), noBox = [], bulk = [], big = []; let noNg = 0;
    const codeOf = (v) => { const s = val0(v), it = s && IT.get(s); return it ? it.code : s; };   // pc016 → PC016
    for (let i = H.i + 2; i < (B ? B.i : M.length); i++) {
      const r = M[i], c = H.at; const q = N(S(r, c.qty)), ng = N(S(r, c.ng)), code = codeOf(S(r, c.code)), name = val0(S(r, c.name)); if (!(q > 0) || (!code && !name)) continue;
      // 품목에 없는 코드 (예: P012 Black) 는 적힌 코드를 남기고, 재고는 색 이름으로 연결해 둔 품목 (코드 연결) 에
      let item = null; if (code && IT.size && !IT.get(code)) { item = name && ERP.inv ? ERP.inv.codeMap().daily('WRP', 'Glass', name) : null; if (item && IT.get(item)) byName.set(code, item); else { item = null; noItem.add(code); } }
      if (ng === null) noNg++; if (ng >= q / 2) big.push((val0(S(r, c.no)) || '') + ' ' + (code || name) + ' ' + ERP.fmt.n(ng) + ' / ' + ERP.fmt.n(q));
      const ok = Math.max(0, q - (ng || 0)); w.push({ machine: 'WR', machine_no: val0(S(r, c.no)), code, item, name, division: 'Glass', po_no: val0(S(r, c.po)), plan_qty: q, ok_qty: ok, ok_ea: ok, ng_qty: ng });
    }
    let oddBox = 0;   // 수량은 있는데 읽지 못한 박스 줄 — 있으면 '박스 0' 으로 보지 않는다
    if (B) for (let i = B.i + 2; i < M.length; i++) {
      const r = M[i], c = B.at; const ct = N(S(r, c.ct)), set = N(S(r, c.set)), ea = N(S(r, c.ea)), code = codeOf(S(r, c.code)), name = val0(S(r, c.name)); if (!(ct > 0 || ea > 0) || (!code && !name)) { if (ct > 0 || ea > 0 || set > 0) oddBox++; continue; }
      if (!code) noBox.push(name); else if (IT.size && !IT.get(code)) noItem.add(code); if (set === null) bulk.push(name || code);
      p.push({ machine: 'PK', machine_no: val0(S(r, c.no)), code, name, division: 'Glass', po_no: val0(S(r, c.po)), ok_ct: ct, ok_qty: set || 0, ok_ea: ea || 0, unit: 'set' });
    }
    const none = noItem.size ? L('ERP 품목에 없는 코드: ', 'Mã chưa có trong ERP: ') + Array.from(noItem).join(', ') : '';
    const out = foremanJob(M, ctx, 'WRP', w, [byName.size ? L('품목에 없는 코드는 색 이름으로 재고에 연결: ', 'Mã chưa có — nối tồn kho theo tên màu: ') + Array.from(byName).map(x => x.join(' → ')).join(', ') : '', none,
      big.length ? L('⚠ NG 가 생산수량의 절반 이상인 줄 (적은 숫자를 확인하세요): ', '⚠ Dòng NG từ một nửa sản lượng (hãy kiểm tra số): ') + big.join(', ') : '', noNg ? L('NG 칸이 빈 줄 ' + noNg + '개', noNg + ' dòng chưa ghi NG') : ''].filter(Boolean)); if (B && !p.length && !oddBox) out[0].emptyBox = true;
    return p.length ? out.concat(foremanJob(M, ctx, 'PCK', p, [L('박스 포장', 'Đóng thùng'), noBox.length ? L('품번이 빈 줄: ', 'Dòng thiếu mã hàng: ') + noBox.join(', ') : '', bulk.length ? L('set 가 숫자가 아닌 줄 (박스 · ea 만 넣음): ', 'Dòng set không phải số (chỉ nhập thùng · ea): ') + bulk.join(', ') : ''].filter(Boolean))) : out;
  });

  D('daily', (n, M) => !!dailyKind(M), (M, ctx) => {
    // 1.13.20: 생산일자 칸을 못 읽으면 파일 이름의 날짜 (예: "Báo cáo quấn giấy29-10-26.xlsx") — 11-03 에 날짜를 손으로 고르다 10-29 일보가 11-27 로 들어감
    const kind = dailyKind(M); const date0 = dailyDate(M); const date = date0 || XL.fileDate(ctx.file) || ''; const shift = ctx.shift || shiftOfName(ctx.sheet) || 'D'; const workplace = dailyPlace(M); const rows = [];
    // 1.13.16 (사용자 2026-10-28 "생산관리에서 핫포일 스탬핑 전부 삭제 생산 품목에 넣지 않는다"): 핫포일 스탬핑 일보는 올리지 않는다 (까닭만 보임)
    if (kind === 'STP') return [{ table: null, rows: [], proc: kind, include: false, label: L('핫포일 스탬핑 일보 ', 'Báo cáo in chuyển (Hot foil) ') + date,
      skip: L('핫포일 스탬핑은 생산 관리에서 뺀 공정이라 올리지 않습니다 — 핫포일은 원부자재 (소모품) 재고에서 입출고로만 관리합니다.', 'Không tải: in chuyển (Hot foil) không còn là công đoạn sản xuất — giấy nhũ quản lý ở tồn NVL (vật tư tiêu hao) bằng nhập / xuất.') }];
    const base = (o) => rows.push(Object.assign({ date, process: kind, shift, source: 'daily-report', workplace: workplace || undefined }, pick(o)));
    if (kind === 'PCK') {
      // 열: 0 제품명/고객 품번 · 1 완제품(FG, CT) 코드 · 2 마니라(SG, SET) 코드 · 3 PO · … · 9 실적 set · 10 실적 CT · 11 실적 ea
      const hi = findRow(M, r => hasCell(r, /Products name/i), 0, 10); const IT = ERP.inv ? ERP.inv.items() : null;
      for (let i = hi + 2; i < M.length; i++) { const r = M[i]; if (!S(r, 0) || String(S(r, 0)) === '0' || !S(r, 3) || N(S(r, 9)) === null) continue;
        const c0 = T(S(r, 0)), c1 = T(S(r, 1)), c2 = T(S(r, 2)), po = T(S(r, 3)); const pis = poItemsOf(po);
        const code = [c1, c0, c2].find(v => v && pis.has(norm(v))) || c1 || c2;          // PO 품번과 같은 값 (누적 시트와 같은 방식 → PO 진행률)
        const it = [c1, c2].map(v => v && IT && IT.get(v)).find(Boolean);                 // 재고 품목: 완제품(열 1) → 마니라(열 2)
        base({ name: c0, code, item: it ? it.code : undefined, remark: c2 ? 'SG ' + c2 : undefined, po_no: po, po_qty: N(S(r, 4)), machine: T(S(r, 5)), machine_no: T(S(r, 6)), plan_qty: N(S(r, 8)), ok_qty: N(S(r, 9)) || 0, ok_ct: N(S(r, 10)), ok_ea: N(S(r, 11)), unit: 'set', ng_qty: N(S(r, 12)) || 0, start: T(S(r, 13)), end: T(S(r, 14)), break_min: N(S(r, 15)), work_min: N(S(r, 16)), workers: N(S(r, 17)), stop_min: N(S(r, 18)), stop_reason: T(S(r, 19)), shift: shiftCell(S(r, 20), shift) }); }
    } else if (kind === 'REF') {
      const hi = findRow(M, r => hasCell(r, /^Description$/), 0, 10);
      for (let i = hi + 2; i < M.length; i++) { const r = M[i]; if (!S(r, 1) || !S(r, 4) || N(S(r, 9)) === null) continue;
        base({ machine: T(S(r, 1)), machine_no: T(S(r, 2)), name: T(S(r, 3)), code: T(S(r, 4)), division: T(S(r, 1)), plan_qty: N(S(r, 6)), ok_qty: N(S(r, 9)) || 0, ng_qty: N(S(r, 11)) || 0, weight_kg: (N(S(r, 7)) || 0) / 1000, start: T(S(r, 12)), end: T(S(r, 13)), break_min: N(S(r, 14)), work_min: N(S(r, 15)), workers: N(S(r, 16)), stop_min: N(S(r, 17)), remark: T(S(r, 18)), shift: shiftCell(S(r, 19), shift) }); }
    } else if (kind === 'WRP') {
      const hi = findRow(M, r => hasCell(r, /Target product/i), 0, 10);
      for (let i = hi + 2; i < M.length; i++) { const r = M[i]; if (!S(r, 1) || !S(r, 5) || N(S(r, 11)) === null) continue;
        base({ machine: T(S(r, 1)), machine_no: T(S(r, 2)), name: T(S(r, 4)), code: T(S(r, 5)), po_no: T(S(r, 6)), po_qty: N(S(r, 7)), plan_qty: N(S(r, 9)), ok_qty: N(S(r, 11)) || 0, ok_ct: N(S(r, 13)), ng_qty: N(S(r, 14)) || 0, work_min: N(S(r, 15)), workers: N(S(r, 16)), stop_min: N(S(r, 17)), remark: T(S(r, 18)), shift: shiftCell(S(r, 19), shift) }); }
    } else {
      const hi = findRow(M, r => hasCell(r, /^Code\s*\n?Mã hàng/i) || hasCell(r, /^Code$/), 0, 12);
      for (let i = hi + 2; i < M.length; i++) { const r = M[i]; if (!S(r, 0) || String(S(r, 0)).startsWith('0') || !S(r, 2) || N(S(r, 4)) === null) continue;
        if (kind === 'ASM') base({ machine: T(S(r, 0)), machine_no: T(S(r, 1)), code: T(S(r, 2)), name: T(S(r, 3)), ok_qty: N(S(r, 4)) || 0, start: T(S(r, 5)), end: T(S(r, 6)), break_min: N(S(r, 7)), work_min: N(S(r, 8)), stop_min: N(S(r, 9)), workers: N(S(r, 10)), ng_qty: N(S(r, 11)) || 0, remark: T(S(r, 17)), division: dailyDiv(T(S(r, 2)), S(r, 0)) });
        else base({ machine: T(S(r, 0)), machine_no: T(S(r, 1)), code: T(S(r, 2)), name: T(S(r, 3)), ok_qty: N(S(r, 4)) || 0, start: T(S(r, 5)), end: T(S(r, 6)), break_min: N(S(r, 7)), work_min: N(S(r, 8)), stop_min: N(S(r, 9)), ng_qty: N(S(r, 10)) || 0, workers: N(S(r, 11)), remark: T(S(r, 12)), division: dailyDiv(T(S(r, 2)), S(r, 0)) }); }
    }
    rows.forEach(o => { if (o.ok_ea === undefined) o.ok_ea = o.ok_qty; ERP.fillDiv(o); });   // 1.13.13: 종이 권취 일보에는 품목군 칸이 없음 → Glass
    const label = L('생산 일보 · ', 'Báo cáo SX · ') + ERP.procName(kind) + ' ' + (date || L('(날짜 없음)', '(chưa có ngày)')) + (shift === 'N' ? L(' · 야간', ' · ca đêm') : '') + (workplace ? ' · ' + workplace : '');
    return [{ table: 'prod_log', rows, mode: 'range', proc: kind, label, hasShift: true, date, needDate: !date, include: rows.length > 0 && !!date, overlap: XL.overlapOf(rows),
      note: date0 ? '' : date ? fileDateNote(date) : L('생산일자를 읽지 못했습니다 — 날짜를 넣으면 반영할 수 있습니다.', 'Không đọc được ngày sản xuất — hãy nhập ngày để áp dụng.') }];
  });

  // 1.13.15 (사용자 2026-10-28): 사출 생산일보 ('사 출 생 산 현 황' — 머리글 줄 호기 · 종류품명 · 품명 · 색상명 · 중량(kg) · 중량수량 …, 날짜 A1). 칸은 머리글 이름으로 찾고 오른쪽 요약 (Q 칸 ~) 은 읽지 않는다.
  //   생산 수량 = 중량수량 · 호기 = 설비번호 · 종류품명 = 품목군 · 품명 + 품목군 + 색상명 → 재고 품목 (INV.injItem) · 중량(kg) = 부품별 원료 사용량 (원부자재 재고에서는 빼지 않음 — 11차)
  const injHead = (r) => hasCell(r, /^호기$/) && hasCell(r, /^종류품명$/) && hasCell(r, /^중량수량$/);
  const INJ_WHY = { part: ['품목 단계를 모르는 부품', 'chưa có công đoạn của chi tiết'], none: ['품목에 없는 색', 'không có mã màu này'], many: ['같은 색이 여러 개', 'nhiều mã cùng màu'], raw: ['색 칸이 원료 이름', 'ô màu là tên NL'], nocolor: ['색 없음', 'không có màu'] };
  // 22차 (반장 파일 5 — 생산관리 파일의 injection 탭을 적던 원본): 수량 = 수량 칸 (사용자 "c열 종류 d열 품명 n 열 수량을 적용한다"), 위와 같음 표시 (“ · ") 는 윗줄 값, 출처 = 반장 일보
  D('foreman-inj', (n, M) => findRow(M, injHead, 0, 12) >= 0, (M, ctx) => {
    const hi = findRow(M, injHead, 0, 12); const hd = M[hi]; const at = (re) => hd.findIndex(x => typeof x === 'string' && re.test(x.trim())); const V = (r, i) => (i >= 0 ? S(r, i) : null);
    const c = { no: at(/^호기$/), div: at(/^종류품명$/), part: at(/^품명$/), color: at(/^색상명$/), run: at(/^가동시간$/), cav: at(/^캐비티$/), cav2: at(/^캐비티\s*2$/), ton: at(/^톤수$/), ct: at(/^CT$/i), kg: at(/^중량\s*\(kg\)$/i),
      inj: at(/^사출시간$/), shots: at(/^Shot\s*수$/i), qty: at(/^수량$/), fix: at(/^수리현황$/), wq: at(/^중량수량$/) };
    const D0 = XL.foremanDate(ERP.fmt.parseDate(S(M[0], 0)) || dailyDate(M), XL.fileDate(ctx.file), ERP.fmt.today()); const date = D0.date, date0 = D0.how !== 'file' && date; const rows = [], miss = [], typos = [], noQty = [], noRaw = new Set(); const last = {};   // 1.13.20: 못 읽으면 파일 이름의 날짜
    const cap = (s) => { const t = String(s === null || s === undefined ? '' : s).trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : null; };
    for (let i = hi + 1; i < M.length; i++) { const r = M[i].slice(); if (S(r, c.part) === null && S(r, c.no) === null) continue;
      ['div', 'part', 'color', 'ton', 'ct', 'inj'].forEach(k => { if (c[k] < 0) return; const v = V(r, c[k]); if (typeof v === 'string' && DITTO.test(v.trim())) r[c[k]] = last[k] === undefined ? null : last[k]; else last[k] = v; });
      const no = N(V(r, c.no)); if (no === null) continue;   // 합계 · 주간 · 야간 줄은 호기가 없다
      const q0 = N(V(r, c.qty)), est = Math.round(N(V(r, c.wq)) || 0), wq = Math.round((q0 === null && c.qty < 0 ? est : q0) || 0), kg = N(V(r, c.kg)) || 0; if (q0 === null && c.qty >= 0 && est > 0) noQty.push(no); if (!wq && !kg) continue;   // 생산이 없는 줄. 수량 칸이 없으면 중량수량
      const part = cap(V(r, c.part)), div = ERP.normDiv(cap(V(r, c.div))), color = T(V(r, c.color)); const raw = rawOfPart(part);
      const m = ERP.inv && ERP.inv.injItem ? ERP.inv.injItem(part, div, color) : {};
      if (!m.item && INJ_WHY[m.why]) miss.push(no + L('호기 ', ' máy ') + [part, div, color].filter(Boolean).join(' · ') + ' (' + L(INJ_WHY[m.why][0], INJ_WHY[m.why][1]) + (m.cands ? ': ' + m.cands.join(' · ') : '') + ')');
      if (m.typo) typos.push(no + L('호기 ', ' máy ') + color + ' → ' + m.item.name + ' (' + m.item.code + ')');
      if (kg && !raw && part) noRaw.add(part);
      // 못 맞춘 줄은 코드를 비운다 — 부품 이름의 일반 품목 (10-27 ERP CODE 의 'Barrel' 등) 으로 재고에 들어가지 않고 생산 반영의 '해결할 항목' 에 (사용자가 고른 "못 맞춘 줄은 해결할 항목")
      rows.push(pick({ date, process: 'INJ', shift: shiftCell(V(r, c.no + 1), 'D'), source: 'foreman', machine_no: String(no), machine: T(V(r, c.ton)), division: div, part, name: color, code: m.item ? m.item.code : null, item: m.item ? m.item.code : null,
        work_min: N(V(r, c.run)) !== null ? N(V(r, c.run)) * 60 : null, cavity: N(V(r, c.cav)), cavity2: N(V(r, c.cav2)), ct: N(V(r, c.ct)), inj_time: N(V(r, c.inj)), shots: N(V(r, c.shots)), shot_qty: N(V(r, c.qty)),
        weight_kg: kg || null, ok_qty: wq, ok_ea: wq, raw_material: kg ? raw : null, raw_kg: raw && kg ? kg : null, remark: T(V(r, c.fix)) }));
    }
    rows.forEach(o => ERP.fillDiv(o));
    const note = [noQty.length ? L('⚠ 수량 칸을 읽지 못한 호기 (엑셀에서 고쳐 다시 올리세요): ', '⚠ Máy không đọc được số lượng (sửa Excel rồi tải lại): ') + noQty.join(', ') : '', D0.how === 'ask' ? askNote(date) : '', D0.how === 'swap' ? L('날짜 칸의 일 · 월이 바뀌어 있어 ' + date + ' 로 읽었습니다', 'Ô ngày bị đảo ngày / tháng — đọc là ' + date) : '', miss.length ? L('품목을 못 맞춘 줄 ' + miss.length + '개 (생산 일보에는 들어가고 재고에는 안 들어감): ', miss.length + ' dòng chưa khớp mã (vào báo cáo, không vào tồn): ') + miss.join(' / ') : '',
      typos.length ? L('색 이름 오타로 보고 맞춘 줄 (확인): ', 'Tên màu sai chính tả, đã khớp (kiểm tra): ') + Array.from(new Set(typos)).join(' / ') : '',
      noRaw.size ? L('원료를 모르는 부품: ', 'Chi tiết chưa rõ NL: ') + Array.from(noRaw).join(' · ') : '', date0 ? '' : date ? fileDateNote(date) : L('날짜 (A1) 를 읽지 못했습니다 — 날짜를 넣으면 반영할 수 있습니다.', 'Không đọc được ngày (A1) — hãy nhập ngày.')].filter(Boolean).join(' · ');
    return [{ table: 'prod_log', rows, mode: 'range', proc: 'INJ', label: L('반장 일보 · 사출 ', 'Báo cáo tổ trưởng · Ép nhựa ') + (date || L('(날짜 없음)', '(chưa có ngày)')), hasShift: true, date, needDate: !date, include: rows.length > 0 && !!date && D0.how !== 'ask' && !noQty.length, overlap: XL.overlapOf(rows), note }];
  });

  // ERP 일보 양식 ("일보 양식 받기"): 시트 이름 prod_<공정>, 머리글 = 생산일 · 주/야 · 그 공정의 입력 칸 (한국어/베트남어)
  const tplProc = (n) => { const m = String(n || '').match(/^prod_(.+)$/i); if (!m) return null; const p = ERP.PROC.find(x => String(x.id).toUpperCase() === m[1].trim().toUpperCase()); return p ? p.id : null; };
  const tplHdr = (r) => hasCell(r, /^(생산일|Ngày SX)$/i);
  D('erp-daily', (n, M) => !!tplProc(n) && findRow(M, tplHdr, 0, 4) >= 0, (M, ctx) => {
    const proc = tplProc(ctx.sheet); const P = ERP.PROC.find(x => x.id === proc); const hi = findRow(M, tplHdr, 0, 4); const cols = ERP.TABLES.prod_log.cols; const map = {};
    M[hi].forEach((x, ci) => {
      if (typeof x !== 'string') return; const nx = norm(x);
      if (/^(생산일|ngaysx)$/.test(nx)) map.date = ci; else if (/^(주야|ca)$/.test(nx)) map.shift = ci;
      else { const c = cols.find(cc => nx === norm(cc.ko) || nx === norm(cc.vi) || nx === norm(cc.k)); if (c && map[c.k] === undefined && !['date', 'process', 'shift', 'source'].includes(c.k)) map[c.k] = ci; }
    });
    const rows = [];
    for (let i = hi + 1; i < M.length; i++) {
      const r = M[i]; if (!r) continue; const o = { process: proc, source: 'template' };
      Object.keys(map).forEach(k => { if (k === 'date' || k === 'shift') return; const c = cols.find(cc => cc.k === k); const v = S(r, map[k]); if (v === null) return; o[k] = c.t === 'n' ? N(v) : T(v); });
      if ((o.ok_qty === undefined || o.ok_qty === null) && (o.ng_qty === undefined || o.ng_qty === null) && (o.ok_ea === undefined || o.ok_ea === null)) continue;   // 빈 줄 · 예시 줄
      o.date = ERP.fmt.parseDate(S(r, map.date)) || ''; o.shift = shiftCell(S(r, map.shift), 'D');
      if (o.ok_qty === undefined || o.ok_qty === null) o.ok_qty = 0; if (o.ok_ea === undefined || o.ok_ea === null) o.ok_ea = o.ok_qty; if (P && P.unit === 'set') o.unit = 'set';
      ERP.fillDiv(o); rows.push(pick(o));
    }
    const need = rows.some(r => !r.date);
    return [{ table: 'prod_log', rows, mode: 'range', proc, label: L('ERP 일보 양식 · ', 'Mẫu báo cáo ERP · ') + ERP.procName(proc), hasShift: true, needDate: need, include: rows.length > 0 && !need, overlap: XL.overlapOf(rows),
      note: need ? L('생산일을 읽지 못한 줄이 있습니다 — 날짜를 넣으면 반영할 수 있습니다.', 'Có dòng không đọc được ngày — hãy nhập ngày.') : '' }];
  });

  // ---------------- 19차 (v1.14.0): 생산계획_기준자료_양식 (사용자 2026-11-03 "채워넣긴했는데 어떻게 해야될지 모르겠다. 생산일보 보면서 너가 생각해줘" → "네, 만들어 줘") ----------------
  // 1 설비 → 설비 마스터 (조당 표준 · 필요 인원 · 사용) · 2 조 설정 · 4 인원 · 7 불량 → 생산 계획 · 공정 기준 · 3 근무 달력 → 근무 달력 (일요일만 쉬는 기본과 다른 날만)
  // 5 공정 사이 → 공정 사이 · 6 자재 → 품목 리드타임 (지금 값과 다를 때만). 안내 시트 · 일보 참고 칸 · 외주 · 입고 예정은 읽지 않는다
  const planProc = (v) => { const t = String(v === null || v === undefined ? '' : v).split('/')[0].trim(); if (!t) return null;
    if (/^원료|^raw$/i.test(t) || /^nh[aậ]p/i.test(t)) return 'RAW'; if (/^출고|^out$/i.test(t) || /^xu[aấ]t/i.test(t)) return 'OUT';
    const p = ERP.PROC.find(x => norm(x.ko) === norm(t) || norm(x.vi) === norm(t) || x.id === t.toUpperCase()); return p ? p.id : null; };
  const planCols = (M, hi, defs) => { const out = {}; (M[hi] || []).forEach((x, ci) => { if (typeof x !== 'string') return; Object.keys(defs).forEach(k => { if (out[k] === undefined && defs[k].test(x)) out[k] = ci; }); }); return out; };
  const planHdr = (M, re) => findRow(M, r => hasCell(r, re), 0, 4);
  const PLAN_LBL = (ko, vi) => L('생산 계획 기준 자료 · ' + ko, 'Dữ liệu chuẩn KHSX · ' + vi);
  // 양식의 머리는 "한국어 (처음 값 · 입력) / 베트남어" — ERP 가 내보낸 생산 계획 표 (머리 = 칸 이름) 는 여기서 잡지 않고 일반 표 인식으로 간다
  const isPlanBook = (M) => hasCell(M[0] || [], /^공정|^날짜|^앞 공정|^품목코드/) && hasCell(M[0] || [], /\((처음 값|입력)[^)]*\) \//);
  D('plan_info', (n, M) => /^안내/.test(String(n)) && hasCell(M[0] || [], /생산 계획 기준 자료/), () => [{ table: null, rows: [], label: PLAN_LBL('안내', 'hướng dẫn'), skip: L('안내 시트 — 읽을 값이 없습니다.', 'Trang hướng dẫn — không có dữ liệu để đọc.') }]);
  D('plan_mach', (n, M) => isPlanBook(M) && planHdr(M, /조당 표준 생산량/) >= 0 && planHdr(M, /설비 번호/) >= 0, (M) => {
    const hi = planHdr(M, /조당 표준 생산량/); const c = planCols(M, hi, { proc: /^공정/, fam: /조립 품목군/, no: /설비 번호/, name: /설비 이름/, divs: /만들 수 있는 품목군/, std: /조당 표준/, people: /필요 인원/, status: /가동 상태/, mold: /금형 교체/, note: /^비고/ });
    const rows = [];
    for (let i = hi + 1; i < M.length; i++) {
      const r = M[i]; if (!r) continue; const proc = planProc(S(r, c.proc)); const no = T(S(r, c.no)); if (!proc || proc === 'RAW' || proc === 'OUT' || !no || !String(no).trim()) continue;
      const st = String(S(r, c.status) || '').trim(); const active = /가동|chạy|chay|run/i.test(st) ? true : /수리|정지|sửa|sua|dừng|dung|stop/i.test(st) ? false : undefined;
      const mold = N(S(r, c.mold)); const note = [T(S(r, c.note)), active === false ? st : null, mold > 0 ? L('금형 교체 ' + mold + '분', 'Thay khuôn ' + mold + ' phút') : null].filter(x => x && String(x).trim()).join(' · ');
      rows.push(pick({ process: proc, machine_no: String(no).trim(), name: T(S(r, c.name)), division: proc === 'ASM' ? fixDiv(T(S(r, c.fam))) : T(S(r, c.divs)), per_shift: N(S(r, c.std)), people: N(S(r, c.people)), active, note: note || null }));
    }
    return [{ table: 'machines', rows, mode: 'plan', label: PLAN_LBL('설비 (조당 표준 · 인원 · 사용)', 'máy (SL chuẩn · người · đang dùng)'), modes: () => ({ plan: L('설비 갱신 · 추가 (공정 · 조립 품목군 · 번호 기준)', 'Cập nhật · thêm máy (công đoạn · nhóm · số)') }),
      note: L('가동 상태가 비어 있는 새 설비는 "사용 안 함" 으로 넣습니다 (설비 기준 최대에서 빠짐).', 'Máy mới không ghi tình trạng sẽ là "không dùng".'), apply: applyPlanMach }];
  });
  function applyPlanMach(job) {
    const DB = ERP.db; const fam = (m) => (m.process === 'ASM' ? String(ERP.plan ? ERP.plan.fam(m.division) : m.division || '').toLowerCase() : '');
    const key = (m) => [String(m.process || '').toUpperCase(), fam(m), String(m.machine_no === undefined || m.machine_no === null ? '' : m.machine_no).trim().toLowerCase()].join('|');
    const idx = new Map(); DB.rows('machines').forEach(m => idx.set(key(m), m)); let added = 0, updated = 0; const add = [];
    job.rows.forEach(r => { const e = idx.get(key(r));
      if (e) { const p = {}; ['per_shift', 'people', 'active'].forEach(k => { if (r[k] !== undefined) p[k] = r[k]; }); if (r.name && !e.name) p.name = r.name; if (r.division && (!e.division || r.process !== 'ASM')) p.division = r.division; if (r.note && !String(e.note || '').includes(r.note)) p.note = [e.note, r.note].filter(Boolean).join(' · ');
        Object.assign(e, p); delete e._ex; updated++; }
      else { add.push(Object.assign({ active: r.active === undefined ? false : r.active }, r)); added++; } });
    if (add.length) DB.addMany('machines', add); else DB.touch('machines');
    return { added, updated };
  }
  D('plan_shift', (n, M) => isPlanBook(M) && planHdr(M, /기본 조 수/) >= 0 && planHdr(M, /근무 시간/) >= 0, (M) => {
    const hi = planHdr(M, /기본 조 수/); const c = planCols(M, hi, { proc: /^공정/, n: /기본 조 수/, day: /주간 조 근무 시간/, night: /야간 조 근무 시간/, brk: /휴식 분/, note: /^비고/ });
    const rows = []; for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!r) continue; const proc = planProc(S(r, c.proc)); if (!proc || proc === 'RAW' || proc === 'OUT') continue;
      const o = pick({ process: proc, shifts: N(S(r, c.n)), day_h: N(S(r, c.day)), night_h: N(S(r, c.night)), break_min: N(S(r, c.brk)), note: T(S(r, c.note)) }); if (Object.keys(o).length > 1) rows.push(o); }
    return [{ table: 'plan_proc', rows, mode: 'upsert', keys: ['process', 'division'], label: PLAN_LBL('조 설정', 'ca làm việc'), modes: () => ({ upsert: L('공정마다 갱신 · 추가', 'Cập nhật · thêm theo công đoạn') }) }];
  });
  D('plan_people', (n, M) => isPlanBook(M) && planHdr(M, /가용 인원/) >= 0, (M) => {
    const hi = planHdr(M, /가용 인원/); const c = planCols(M, hi, { proc: /^공정/, shift: /^조/, have: /가용 인원/, per: /필요 인원/, common: /공통 인원/, note: /^비고/ });
    const by = new Map();
    for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!r) continue; const proc = planProc(S(r, c.proc)); if (!proc || proc === 'RAW' || proc === 'OUT') continue;
      const night = /야간|đêm|dem|night|^n$/i.test(String(S(r, c.shift) || '').trim()); const o = by.get(proc) || { process: proc }; by.set(proc, o);
      const have = N(S(r, c.have)), per = N(S(r, c.per)), common = N(S(r, c.common)), note = T(S(r, c.note));
      if (have !== null) o[night ? 'people_night' : 'people_day'] = have; if (per !== null && (o.people_per === undefined || !night)) o.people_per = per;
      if (common !== null) o.people_common = (o.people_common || 0) + common; if (note && String(note).trim()) o.note = [o.note, note].filter(Boolean).join(' · '); }
    const rows = Array.from(by.values()).filter(o => Object.keys(o).length > 1);
    return [{ table: 'plan_proc', rows, mode: 'upsert', keys: ['process', 'division'], label: PLAN_LBL('인원', 'nhân lực'), modes: () => ({ upsert: L('공정마다 갱신 · 추가', 'Cập nhật · thêm theo công đoạn') }),
      note: rows.length ? '' : L('인원 칸이 비어 있습니다 — 넣으면 다음에 올릴 때 반영됩니다.', 'Ô nhân lực đang trống.') }];
  });
  D('plan_defect', (n, M) => isPlanBook(M) && planHdr(M, /불량률 기준/) >= 0, (M) => {
    const hi = planHdr(M, /불량률 기준/); const c = planCols(M, hi, { proc: /^공정/, pct: /불량률 기준/ });
    const rows = []; let outs = 0, inOut = false;
    for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!r) continue; if (hasCell(r, /^외주 공정/)) { inOut = true; continue; }
      if (inOut) { if (r.some(x => x !== null && String(x).trim())) outs++; continue; }
      const proc = planProc(S(r, c.proc)); const v = N(S(r, c.pct)); if (!proc || proc === 'RAW' || proc === 'OUT' || v === null) continue; rows.push({ process: proc, defect_pct: v }); }
    return [{ table: 'plan_proc', rows, mode: 'upsert', keys: ['process', 'division'], label: PLAN_LBL('불량률', 'tỷ lệ lỗi'), modes: () => ({ upsert: L('공정마다 갱신 · 추가', 'Cập nhật · thêm theo công đoạn') }),
      note: outs ? L('외주 ' + outs + '줄은 아직 읽지 않습니다.', 'Chưa đọc ' + outs + ' dòng gia công ngoài.') : '' }];
  });
  D('plan_wait', (n, M) => isPlanBook(M) && planHdr(M, /기다리는 날/) >= 0 && planHdr(M, /앞 공정/) >= 0, (M) => {
    const hi = planHdr(M, /앞 공정/); const c = planCols(M, hi, { from: /앞 공정/, to: /다음 공정/, days: /기다리는 날/, lot: /최소 생산 단위/, note: /^비고/ });
    const rows = []; for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!r) continue; const a = planProc(S(r, c.from)), b = planProc(S(r, c.to)); if (!a || !b || a === 'OUT' || b === 'RAW') continue;
      const o = pick({ from: a, to: b, days: N(S(r, c.days)), min_lot: N(S(r, c.lot)), note: T(S(r, c.note)) }); if (Object.keys(o).length > 2) rows.push(o); }
    return [{ table: 'plan_wait', rows, mode: 'upsert', keys: ['from', 'to'], label: PLAN_LBL('공정 사이 기다리는 날', 'thời gian chờ'), modes: () => ({ upsert: L('앞 · 다음 공정마다 갱신 · 추가', 'Cập nhật · thêm theo cặp công đoạn') }) }];
  });
  D('plan_cal', (n, M) => isPlanBook(M) && planHdr(M, /근무 O\/X/) >= 0, (M) => {
    const hi = planHdr(M, /근무 O\/X/); const defs = { date: /^날짜/, work: /근무 O\/X/, memo: /휴일|메모/, ot: /잔업/ }; ERP.PROC.forEach(p => { defs['sh_' + p.id.toLowerCase()] = new RegExp('^' + p.ko + ' 조 수'); });
    const c = planCols(M, hi, defs); const rows = []; let lo = '', hiD = '';
    for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!r) continue; const d = ERP.fmt.parseDate(S(r, c.date)); if (!d) continue; if (!lo || d < lo) lo = d; if (!hiD || d > hiD) hiD = d;
      const wv = String(S(r, c.work) === null ? '' : S(r, c.work)).trim(); const work = /^(o|ㅇ|y|yes|1|근무|일함|làm|lam)$/i.test(wv) ? true : /^(x|n|no|0|휴무|휴일|쉼|nghỉ|nghi)$/i.test(wv) ? false : undefined;
      const sunday = new Date(d + 'T00:00:00').getDay() === 0; const o = { date: d };
      if (work !== undefined && work === sunday) o.work = work;   // 기본 (일요일만 쉼) 과 다를 때만
      const memo = T(S(r, c.memo)); if (memo && String(memo).trim()) o.memo = String(memo).trim();
      ['inj', 'ref', 'asm', 'wrp', 'pck'].forEach(k => { const v = N(S(r, c['sh_' + k])); if (v !== null && v >= 0) o['sh_' + k] = v; });
      const ot = N(S(r, c.ot)); if (ot) o.ot_h = ot;
      if (Object.keys(o).length > 1) rows.push(o); }
    return [{ table: 'plan_cal', rows, mode: 'range', from: lo, to: hiD, label: PLAN_LBL('근무 달력 (' + (lo || '–') + ' ~ ' + (hiD || '–') + ')', 'lịch làm việc'), modes: () => ({ range: L('양식 날짜 범위를 바꾸기 (그 사이 다른 날 줄은 지움)', 'Thay khoảng ngày của file'), upsert: L('같은 날짜만 갱신 · 추가', 'Chỉ cập nhật · thêm ngày trùng') }),
      note: L('일요일만 쉬는 기본과 다른 날 · 메모 · 조 수 · 잔업이 있는 날 ' + rows.length + '일', rows.length + ' ngày khác mặc định (chỉ nghỉ Chủ nhật)'), apply: applyPlanCal }];
  });
  function applyPlanCal(job) {
    const DB = ERP.db; if (job.mode !== 'range') { const r = DB.upsert('plan_cal', job.rows, ['date']); return { added: r.added, updated: r.updated }; }
    const n0 = DB.rows('plan_cal').length; DB.t.plan_cal = DB.rows('plan_cal').filter(r => !(r.date >= job.from && r.date <= job.to)); const removed = n0 - DB.t.plan_cal.length;
    DB.addMany('plan_cal', job.rows); return { added: job.rows.length, removed };
  }
  D('plan_mat', (n, M) => isPlanBook(M) && planHdr(M, /리드타임 일/) >= 0 && planHdr(M, /품목코드/) >= 0, (M) => {
    const hi = planHdr(M, /품목코드/); const c = planCols(M, hi, { code: /^품목코드/, lead: /리드타임/, moq: /최소 발주량/, vendor: /^거래처/, inDate: /입고 예정 날짜/, inQty: /입고 예정 수량/ });
    const IT = ERP.inv ? ERP.inv.items() : null; const rows = []; let other = 0, noItem = 0;
    for (let i = hi + 1; i < M.length; i++) { const r = M[i]; if (!r) continue; const code = String(S(r, c.code) === null ? '' : S(r, c.code)).trim(); if (!code || /^\(|^필요량/.test(code)) continue;
      if ([c.moq, c.vendor, c.inDate, c.inQty].some(ci => ci !== undefined && S(r, ci) !== null && String(S(r, ci)).trim())) other++;
      const lead = N(S(r, c.lead)); if (!(lead > 0)) continue; const it = IT ? IT.get(code) : null; if (!it) { noItem++; continue; }
      const cur = ERP.plan ? ERP.plan.leadOf(it) : null; if (cur === Math.round(lead)) continue; rows.push({ code: it.code, lead_days: Math.round(lead) }); }
    return [{ table: 'items', rows, mode: 'update', label: PLAN_LBL('자재 리드타임', 'thời gian giao vật tư'), modes: () => ({ update: L('리드타임만 갱신 (있는 품목, 지금 값과 다를 때)', 'Chỉ cập nhật thời gian giao (mã có sẵn, khi khác)') }),
      note: [rows.length ? '' : L('지금 ERP 값과 다른 리드타임이 없습니다.', 'Không có thời gian giao khác giá trị ERP.'), noItem ? L('품목에 없는 코드 ' + noItem + '개', noItem + ' mã không có trong danh mục') : '', other ? L('최소 발주량 · 거래처 · 입고 예정 ' + other + '줄은 읽지 않습니다 (입고 예정은 원부자재 재고 → 해외 주문에서).', 'Chưa đọc ' + other + ' dòng đặt tối thiểu · NCC · sắp nhập.') : ''].filter(Boolean).join(' · ') }];
  });

  // generic (own template / localized export)
  XL.detectSheet = function (name, wsFull) {
    const head = matrix(wsFull, 14, 60); if (!head.some(r => r.some(x => x !== null))) return [];
    for (const d of detectors) {
      let ok = false; try { ok = d.test(name, head); } catch (e) { ok = false; }
      if (ok) return [{ id: d.id, sheet: name, parse: d.parse, head }];
    }
    const m = matchTable(name, head);
    if (m) return [{ id: 'generic', sheet: name, generic: m, head }];
    return [];
  };
  /** returns jobs: {sheet, id, table, label, rows, mode, ...} */
  XL.analyze = function (wb, ctxOpt) {
    let jobs = []; const whSheets = new Set(); const book = {};   // 같은 통합 문서인지 (이름이 같은 다른 파일의 조립 시트를 합치지 않게)
    wb.SheetNames.forEach(name => {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) return;
      let found; try { found = XL.detectSheet(name, ws); } catch (e) { console.error(e); found = []; }
      if (found.some(f => f.id === 'wh_ledger')) whSheets.add(name);
      found.forEach(f => {
        try {
          const M = matrix(ws, null, f.id === 'recipes' || f.id === 'recipes_usage' ? 90 : 40); const ctx = Object.assign({ sheet: name }, ctxOpt || {});
          let outs;
          if (f.id === 'generic') outs = [{ table: f.generic.table, rows: genericParse(M, f.generic), mode: 'upsert', label: ERP.tableLabel(f.generic.table) }];
          else outs = f.parse(M, ctx);
          outs = outs.filter(o => o.table !== 'movements');
          outs.forEach(o => { if (o.table === 'prod_log') o.rows.forEach(ERP.prodCode); });   // 1.16.1: 클릭 펜슬 코드 끝 A (미리보기 · 반영이 같게 여기서)
          // 6차: 예전 원부자재 마스터(materials)는 예시 자료 — 기본으로 반영하지 않는다
          outs.forEach(o => { if (o.table === 'materials' && o.include === undefined) { o.include = false; o.label = (o.label || '') + L(' · 예시 원부자재 마스터', ' · danh mục NVL mẫu'); } });
          if (!outs.length) jobs.push({ sheet: name, id: 'unknown', table: null, rows: [], label: name, unknown: true, include: false });
          outs.forEach(o => jobs.push(Object.assign({ sheet: name, id: f.id, include: o.rows.length > 0, ctx }, o)));
        } catch (e) { console.error('parse failed', name, e); jobs.push({ sheet: name, id: f.id, table: null, rows: [], label: name, error: e.message, include: false }); }
      });
      if (!found.length) jobs.push({ sheet: name, id: 'unknown', table: null, rows: [], label: name, unknown: true, include: false });
    });
    // 23차 (1.17.1): 창고 자재 파일 (KHO NVL) 은 입출고장 시트 (Nhập - xuất) 만 읽는다 — Oder Korea · 전표 · 거래처 시트는 읽지 않음 (사용자 2026-12-22)
    // 자료 줄이 없거나 읽지 못한 입출고장이어도 다른 시트로 재고가 바뀌지 않게 뺀다
    // 1.18.6 (사용자 "재고파일이 KHO NVL 으로 시작하는 이름의 파일이다"): 이름이 다르면 입출고장 모양이어도 재고에 넣지 않는다 · KHO NVL 파일은 입출고장 말고는 아무것도 넣지 않는다
    const fileNm = String((ctxOpt && ctxOpt.file) || '').normalize('NFC').replace(/^.*[\\/]/, '').trim(), khoNvl = /^KHO[\s_-]*NVL/i.test(fileNm);
    if (khoNvl && !whSheets.size) jobs.forEach(j => { Object.assign(j, { table: null, rows: [], unknown: true, include: false }); });
    if (whSheets.size && fileNm && !khoNvl) { jobs = [{ sheet: Array.from(whSheets)[0], id: 'wh_ledger', table: null, rows: [], unknown: true, include: false, label: L('재고관리파일은 이름이 "KHO NVL" 로 시작해야 읽습니다 — 파일 이름을 확인해 주세요', 'File tồn kho NVL phải có tên bắt đầu bằng "KHO NVL" — hãy kiểm tra tên file') }]; }
    else if (whSheets.size) { const left = wb.SheetNames.filter(n => !whSheets.has(n)); jobs = jobs.filter(j => whSheets.has(j.sheet)); jobs.forEach(j => { if (j.S) j.S.leftSheets = left; }); }
    jobs.forEach(j => { j.book = book; }); jobs = finishAsm(jobs);
    // 22차: 반장 일보 파일에 함께 든 기준표 시트 (예: 리필 파일의 Sheet2) 는 일보를 올릴 때마다 바뀌지 않게 기본으로 넣지 않는다
    if (jobs.some(j => /^foreman-/.test(j.id))) jobs.forEach(j => { if (!/^foreman-/.test(j.id) && j.table && j.include) { j.include = false; j.label = (j.label || '') + L(' · 일보에 딸린 기준표 (넣지 않음)', ' · bảng tham chiếu kèm báo cáo (không nhập)'); } });
    return jobs;
  };

  // 21차 (1.16.0): 작업지시서 자동 반영 (woauto.js) 이 수주 업로드와 같은 규칙 (같은 줄 찾기 · 같은 수주로 보이는 줄 · PO 없는 줄 · ERP 에서 고친 칸) 을 쓰게
  XL.po = { keys: PO_KEYS, kv, isNone, hasItem, similar: similarPo, matchNone: matchPoNone, lockPcs, same: poSame };

  // ---------------- apply ----------------
  XL.apply = function (job) {
    if (typeof job.apply === 'function') return job.apply(job);
    const res = applyTable(job); if (typeof job.after === 'function') job.after(job, res);   // 11차: 반영 뒤 할 일 (예: 배합표 출처 기록)
    return res;
  };
  function applyTable(job) {
    const DB = ERP.db; const t = job.table; let rows = job.rows.slice(); let res = { added: 0, updated: 0, removed: 0 };
    if (job.since && job.table === 'prod_log') rows = rows.filter(r => r.date >= job.since);
    // 1.13.20: 생산 일보는 키가 없어 "덮어쓰기/추가" 가 곧 "끝에 추가" — 같은 이력을 다시 올리면 두 배 (11-03 08:36 조립 6,828줄). 언제나 기간 교체
    const mode = t === 'prod_log' ? 'range' : job.mode;
    if (mode === 'replace') { res.removed = DB.rows(t).length; DB.replace(t, rows); res.added = rows.length; }
    else if (mode === 'append') { DB.addMany(t, rows); res.added = rows.length; }
    else if (mode === 'range' && t === 'prod_log' && rows.length && rows.every(XL.isDaily)) {
      // 일보 · ERP 양식: 같은 날짜 · 공정 · 출처 · 조 · 작업장의 행만 바꾼다 (다른 조 · 다른 층 · 직접 입력 · 누적 시트는 그대로).
      // 같은 날짜 · 공정의 누적 시트(history) 행이 있으면 기본은 그 일보 행을 건너뛰고, "일보로 바꾸기"(overlapMode 'replace')면 그날 누적 행을 지운다.
      let add = rows; const fm = rows.some(r => r.source === 'foreman');
      const older = (r) => r.source === 'history' || (fm && (r.source === 'daily-report' || r.source === 'template'));   // 22차: 반장 일보는 예전 모양 일보도 바꾼다
      const dk = fm ? dayProc : (r) => r.date + '|' + r.process;
      // 반장 일보는 언제나 우선 (고르기 없음)
      if (!fm) { const fd = XL.foremanDays(); add = rows.filter(r => !fd.has(dayProc(r))); }   // 먼저 뺀다 — 들어가지 않을 줄 때문에 그날 이력을 지우지 않게
      if (fm || job.overlapMode === 'replace') { const ks = new Set(add.map(dk)); const n0 = DB.rows(t).length; DB.t[t] = DB.rows(t).filter(r => !(older(r) && ks.has(dk(r)))); res.removed += n0 - DB.t[t].length;
        res.skipped = rows.length - add.length; }
      else { const hk = new Set(DB.rows(t).filter(r => r.source === 'history').map(r => r.date + '|' + r.process)); add = add.filter(r => !hk.has(r.date + '|' + r.process)); res.skipped = rows.length - add.length; }
      const key = (r) => [r.date, r.process, r.source, r.shift || 'D'].join('|');
      const ks = new Map(); add.forEach(r => { const k = key(r); let w = ks.get(k); if (!w) ks.set(k, w = new Set()); w.add(norm(r.workplace)); });
      const n0 = DB.rows(t).length;
      const fk = foremanPlaces(add, job); if (fk.size) { const up = ERP.merge.upStamp(DB.rows(t)); add = add.map(r => (r.source === 'foreman' ? Object.assign({}, r, { _up: up(r, job.emptyBox) }) : r)); }   // 1.18.1: 올린 묶음 표시 (다른 PC 와 합칠 때 나중 것만)
        // 반장 일보: 포장 일보와 박스 포장 (Glass) 은 작업장 칸이 비어도 서로 지우지 않는다
      DB.t[t] = DB.rows(t).filter(r => { if (r.source === 'foreman') return !fk.has(placeKey(r)); const w = ks.get(key(r)); if (!w) return true; const wp = norm(r.workplace); return !(w.has(wp) || !wp); });   // 작업장이 없는 예전(1.2.0) 행은 같은 일보로 본다
      res.removed += n0 - DB.t[t].length;
      DB.addMany(t, add); res.added = add.length;
    }
    else if (mode === 'range') {
      // 22차: 반장 일보가 있는 날짜 · 공정은 누적 이력으로 덮지 않는다 (불량 · 로스가 지워지지 않게)
      const fd = t === 'prod_log' ? XL.foremanDays() : new Set(); const mine = (r) => fd.size > 0 && fd.has(dayProc(r));
      const ds = rows.map(r => r.date).filter(Boolean).sort(); if (ds.length) {
        const lo = ds[0], hi = ds[ds.length - 1];
        const keep = DB.rows(t).filter(r => mine(r) || !(r.date >= lo && r.date <= hi && (t !== 'prod_log' || !job.proc || r.process === job.proc) && (t !== 'movements' || !job.rows[0] || (r.from_proc || '') === (job.rows[0].from_proc || ''))));
        res.removed = DB.rows(t).length - keep.length; DB.t[t] = keep;
      }
      const add = rows.filter(r => !mine(r)); if (add.length < rows.length) res.skipped = rows.length - add.length;
      DB.addMany(t, add); res.added = add.length;
    }
    else if (mode === 'slip') { // replace same document numbers, add the rest
      const docs = new Set(rows.map(r => r.doc_no).filter(Boolean));
      const keep = DB.rows(t).filter(r => !(r.doc_no && docs.has(r.doc_no))); res.removed = DB.rows(t).length - keep.length; DB.t[t] = keep;
      // map customer item codes to warehouse codes
      const mats = new Set(DB.rows('materials').map(m => m.code)); const map = new Map(); DB.rows('inout').forEach(r => { if (r.item_code && r.wh_code && mats.has(r.wh_code)) map.set(r.item_code, r.wh_code); });
      let unm = 0; rows.forEach(r => { if (!mats.has(r.wh_code)) { const m = map.get(r.item_code); if (m) r.wh_code = m; else unm++; } });
      DB.addMany(t, rows); res.added = rows.length; res.unmapped = unm;
    }
    else if (mode === 'update') { // update existing only
      const idx = new Map(DB.rows(t).map(r => [String(r.code), r])); let u = 0;
      rows.forEach(r => { const e = idx.get(String(r.code)); if (e) { Object.assign(e, r); u++; } }); DB.touch(t); res.updated = u; res.skipped = rows.length - u;
    }
    else { const r2 = DB.upsert(t, rows, job.keys, { keep: job.keep, defaults: job.defaults }); res.added = r2.added; res.updated = r2.updated; if (r2.locked) res.locked = r2.locked; }   // 1.13.11: 묶음마다 기준 칸 · 그대로 둘 칸 (1.13.20: 줄의 lock 칸도)
    return res;
  }
})();
