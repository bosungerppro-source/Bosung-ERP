'use strict';
/* 21차(v1.16.0) 자동 시험: 작업지시서 자동 반영 — 이 PC 의 작업지시서 정리 파일이 바뀌면 수주 (po) 에 반영
   사용자 2026-12-02: "D 드라이브 ERP 폴더에 있는거다 권한줄테니 확인해줘" (수주 등록 내용 = 작업지시서 정리.xlsx 를 ERP 에 자동으로 올릴 수 있는지)
     · 12-02 사본 시험 (12-01 백업 + 12-02 시트): 마지막 업로드 11-10 뒤 44줄 빠짐, 그대로 올리면 문제 두 가지
   1 작업지시서 칸 읽기 (재현): 20번째 칸 mark 를 포장수량으로 읽어 0 으로 덮음 (예: 포장수량 2,016 → 0) · mark 는 못 읽음 → mark = 비고, 포장수량은 그대로
   2 아이템표 → 품목 구성 (재현): Item 이 A열인데 C열부터 읽어 2칸 밀린 줄 → 머리글 위치대로 · 작업지시서 정리 파일의 아이템표는 기본으로 넣지 않음 · BOM 파일 (C열) 그대로
   3 생산관리 파일 (23칸: Packed · Diff · Y/N · Mark) 은 예전과 같음
   4 자동 반영 계획: 새 줄은 모든 칸 · 이미 있는 줄은 수량 (pcs · set · cs) · 납기 · 취소/보류만 (품목군 · 구분2 · 국가 · 비고 · 포장수량은 ERP 값) ·
     PO 확정 (PO 미정 줄 ↔ PO 번호2 · 품번, 시트 규칙과 같음) · PO 없는 줄 (PO 번호2 · 품번 · set · 납기) · 같은 수주로 보이는 줄은 뺌 · ERP 에서 고친 칸 (lock) · 시트에서 없어진 줄 알림 · 되돌리기
   5 서버: 이 PC 에서만 (사내망 403) · 경로 확인 · 파일 읽기 (지문) · 반영 전 수주 백업 · 한 번에 하나 (claim) · 기록 20개
   6 끝에서 끝: 켜기 → 첫 반영은 미리보기 + 확인 → 파일이 바뀌면 저장이 끝난 뒤 자동 반영 (알림 · 업로드 이력) · 내용이 같으면 안 함 · 되돌리기 · 다른 PC 가 맡으면 안 함 · 파일이 없으면 알림
   7 화면 (카드 · 베트남어 · 오류 없음)
   8 생산 일보의 클릭 펜슬 코드 끝 A 를 뺌 (1.16.1) — 고치기 전 실패: 다시 올리면 CPCL001A 가 되살아남
   사용:  npm run test:v21   (Playwright 필요: npm i -D playwright 또는 playwright-core + 설치된 Chrome/Edge) */
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const ROOT = path.join(__dirname, '..');
let pw; try { pw = require('playwright'); } catch (e) { try { pw = require('playwright-core'); } catch (e2) { console.error('Playwright가 필요합니다 / cần Playwright:  npm i -D playwright'); process.exit(2); } }
const exe = process.env.CHROMIUM || ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => { try { return fs.existsSync(p); } catch (e) { return false; } });
const serverMod = require(path.join(ROOT, 'server.js'));
const XLSX = require(path.join(ROOT, 'node_modules', 'xlsx'));

let pass = 0, fail = 0; const failures = [];
const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > 900 ? s.slice(0, 900) + '…' : s; };
function ok(name, cond, detail) { if (cond) { pass++; return true; } fail++; const line = name + (detail !== undefined ? '  → ' + short(detail) : ''); failures.push(line); console.log('  ✗ ' + line); return false; }
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
async function sec(t, fn) { console.log('\n■ ' + t); try { await fn(); } catch (e) { ok(t + ' — 예외', false, String((e && e.message) || e).split('\n')[0].slice(0, 300)); } }
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
/** raw HTTP request (Node) — o: {cookie, localAddress} */
function req(port, method, p, body, o) {
  o = o || {};
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body); const headers = {};
    if (data !== null) headers['Content-Type'] = 'application/json'; if (o.cookie) headers.Cookie = o.cookie;
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers, localAddress: o.localAddress }, (res) => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks); let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch (e) { /* not json */ } resolve({ status: res.statusCode, headers: res.headers, buf, json }); });
    });
    r.on('error', reject); if (data !== null) r.write(data); r.end();
  });
}

// 작업지시서 정리 파일 (주인님 PC 와 같은 모양, 12-02 확인): 대시보드 · 월별 pcs · 작업지시서 (20칸, 날짜 = 엑셀 날짜 yyyy-m-d) · 아이템표 (A열 Item) · 설명 · 가져온 파일
const WOH = ['Date', 'Condition', 'From', 'country', 'market', 'Po No', 'Po No2', 'Item No', 'Manira No', 'kind goods', 'color', 'RFID', 'kind', 'Color2', 'pcs', 'set', 'cs', 'Checking', 'Rate', 'mark'];
const ITH = ['Item', 'Manila', 'Kind', 'Color', 'Rfid', 'kind2', 'cs', '모델·품명', 'set/CT (작업지시서)', '속포장', '확인할 점', '출처'];
const serial = (iso) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
function woBook(rows, opt) {
  opt = opt || {}; const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[null, '작업지시서 대시보드'], [null, '수량은 모두 pcs 기준 · 선적 월은 Checking(체크일) 기준']]), '대시보드');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['pcs 기준 · 월 = Checking(선적일) 기준'], [], [2026, 'Mini', 'Pencil'], ['12월', 2046240, 313230]]), '월별 pcs');
  const ws = XLSX.utils.aoa_to_sheet([WOH].concat(rows.map(r => WOH.map(h => (r[h] === undefined ? null : r[h])))));
  rows.forEach((r, i) => ['Date', 'Checking'].forEach(h => { if (r[h]) ws[XLSX.utils.encode_cell({ r: i + 1, c: WOH.indexOf(h) })] = { t: 'n', v: serial(r[h]), z: 'yyyy-m-d' }; }));
  XLSX.utils.book_append_sheet(wb, ws, '작업지시서');
  if (opt.items !== false) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([ITH, ['52-9724-L-002', '52-9724-0-212', 'Mini', 24, null, null, 12, 'BW4K-24A 크레욜라 미니 다이알/24색', 12, null, 'Mini 4번 · Dial 2번 → Mini — 주인님 확인', '주인님 표 (12/1)'],
    ['52-3470-A-001', '52-3470-0-202', 'Mini', 24, null, 'Smashup', 12, 'BW4KSMU-24J 크레욜라 미니 향기 스매시 업/24색', 12, null, null, '11-26 Binney&Smith 5100900344']]), '아이템표');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['컬럼', '들어가는 값 (작업지시서 기준)'], ['Date', '작업지시서 받은 날짜'], ['Condition', 'DI HOLD, 수량변경(날짜), 취소, PO 미정']]), '설명');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['가져온 시각', '원본 파일명', '시트', 'Po No', '추가한 행', '확인할 점'], ['2026-10-30 10:12', '10-29 (TARGET)(2027).xls', 'M24', null, 1, null]]), '가져온 파일');
  return wb;
}
const b64 = (wb) => XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });

// ERP 에 이미 있는 수주 (생산관리 파일 · 예전 업로드에서 온 줄) — 표기가 시트와 다름 (Canada ↔ CAN · RRP ↔ Pastel · Di hold ↔ DI HOLD)
const BASE = [
  { _id: 'E1', date: '2026-10-21', customer: 'Binney & Smith', country: 'Canada', po_no: '5100900170', item_no: '52-9724-L-002', kind: 'Mini', kind2: 'RRP', color: '24', sets: 1000, pcs: 24000, cs: 84, due: '2026-12-20', packed: 2016, mark: 'ERP 비고' },
  { _id: 'E2', date: '2026-10-29', condition: 'PO 미정', customer: 'Binney&Smith', country: 'USA', market: 'Target', po_no: '', po_no2: '10009000937-3890', item_no: '68-7409-L-002', kind: 'Pencil', color: '30', sets: 10441, pcs: 313230, cs: 436, due: '2027-01-02' },
  { _id: 'E3', date: '2026-10-29', condition: 'PO 미정', customer: 'Binney&Smith', country: 'USA', market: 'Target', item_no: '52-9724-L-002', kind: 'Mini', color: '24', sets: 85260, pcs: 2046240, cs: 7105, due: '2027-01-02' },
  { _id: 'E4', date: '2026-11-12', customer: 'Walmart', country: 'USA', po_no: '4700026177', item_no: '04-5563-E-006', kind: 'Dial', color: '24', sets: 500, pcs: 12000, cs: 42, due: '2026-12-28' },
  { _id: 'E5', date: '2026-11-05', condition: 'Di hold', customer: 'Binney & Smith', po_no: '5100360000', item_no: 'X-1', kind: 'Dial', color: '12', sets: 100, pcs: 1200, cs: 9, due: '2026-12-10' },
  { _id: 'E6', date: '2026-11-05', customer: 'Binney & Smith', po_no: '5100361111', item_no: 'Y-1', kind: 'Dial', color: '12', sets: 100, pcs: 1200, cs: 9, due: '2026-12-11', lock: 'color' },
  { _id: 'E7', date: '2026-11-06', customer: 'Binney & Smith', po_no: '5100365187', item_no: 'W-1', kind: 'Pencil', color: '24', sets: 300, pcs: 7200, cs: 13, due: '2027-02-01' },
  { _id: 'E8', date: '2026-09-01', customer: 'Old', po_no: '5100300000', item_no: 'OLD-1', kind: 'Dial', color: '12', sets: 10, pcs: 120, due: '2026-10-01', packed: 10 },   // 시트에 없는 예전 수주 (그대로)
];
// 작업지시서 시트 (12-02 모양): 머리글 이름 · 칸 순서 그대로, mark 에 긴 메모
const S1 = { Date: '2026-10-21', From: 'Binney&Smith', country: 'CAN', 'Po No': '5100900170', 'Item No': '52-9724-L-002', 'kind goods': 'Bulk', color: 24, kind: 'Pastel', pcs: 28800, set: 1200, cs: 100, Checking: '2026-12-15', mark: 'BW4K-24A 크레욜라 미니 다이알/24색; 12set/CT; 원래 Checking 12/20' };
const S2 = { Date: '2026-10-29', From: 'Binney&Smith', country: 'USA', market: 'Target', 'Po No': '5100370001', 'Po No2': '10009000937-3890', 'Item No': '68-7409-L-002', 'kind goods': 'Pencil', color: 30, pcs: 313230, set: 10441, cs: 436, Checking: '2027-01-02', mark: 'BW5-30A 크레욜라 트위스터블 펜슬 30색; 24set/CT' };
const S3 = { Date: '2026-10-29', Condition: 'PO 미정', From: 'Binney&Smith', country: 'USA', market: 'Target', 'Item No': '52-9724-L-002', 'kind goods': 'Mini', color: 24, pcs: 2046240, set: 85260, cs: 7105, Checking: '2027-01-02', mark: 'BW4K-24A; 12set/CT' };
const S4 = { Date: '2026-11-12', Condition: '취소', From: 'Walmart', country: 'USA', 'Po No': '4700026177', 'Item No': '04-5563-E-006', 'kind goods': 'Dial', color: 24, pcs: 12000, set: 500, cs: 42, Checking: '2026-12-28' };
const S5 = { Date: '2026-11-05', Condition: 'DI HOLD', From: 'Binney&Smith', 'Po No': '5100360000', 'Item No': 'X-1', 'kind goods': 'Dial', color: 12, pcs: 1200, set: 100, cs: 9, Checking: '2026-12-10' };
const S6 = { Date: '2026-11-05', From: 'Binney&Smith', 'Po No': '5100361111', 'Item No': 'Y-1', 'kind goods': 'Dial', color: 9, pcs: 1800, set: 200, cs: 17, Checking: '2026-12-11' };
const S7 = { Date: '2026-12-02', From: 'Binney&Smith', country: 'UK', 'Po No': '5100380000', 'Item No': 'Z-1', 'Manira No': 'Z-1-M', 'kind goods': 'Dial', color: 12, RFID: 'RFID', kind: 'Classic', Color2: 'Red', pcs: 6000, set: 500, cs: 42, Checking: '2027-02-20', mark: 'BW3-12 크레욜라 다이알 12색; 12set/CT; 쉬핑마크: CRAYOLA UK' };
const S7b = { Date: '2026-11-06', From: 'Binney&Smith', 'Po No': '5100365187', 'Item No': 'W-1', 'kind goods': 'Pencil', color: 24, pcs: 7200, set: 300, cs: 13, Checking: '2027-02-01' };
const S8 = { Date: '2026-11-06', From: 'Binney&Smith', 'Po No': '5100356187', 'Item No': 'W-1', 'kind goods': 'Pencil', color: 24, pcs: 7200, set: 300, cs: 13, Checking: '2027-02-01' };   // E7 의 이웃한 두 숫자만 바뀜 → 같은 수주로 보임
const S9 = { Date: '2026-12-02', Condition: 'PO 미정', From: 'Starprint', country: 'VNM', 'Item No': 'N-1', 'kind goods': 'Pencil', color: 12, pcs: 600, set: 50, cs: 5, Checking: '2027-03-01' };
const SHEET = [S1, S2, S3, S4, S5, S6, S7, S7b, S8, S9];

(async () => {
  const dataDir = tmp('erp-v21-'); const fileDir = tmp('erp-v21-wo-');
  const S = await serverMod.start({ appDir: path.join(ROOT, 'app'), dataDir, host: '127.0.0.1', port: 7950 + Math.floor(Math.random() * 40), backupDelay: 3600000, pcName: 'SOO-PC' });
  const browser = await pw.chromium.launch(exe ? { executablePath: exe } : {});
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1480, height: 920 } });
  const A = await ctx.newPage(); A.on('pageerror', e => errors.push('pageerror: ' + e.message));
  A.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|Failed to fetch/.test(m.text())) errors.push('console: ' + m.text()); });
  const ready = () => A.waitForFunction(() => window.ERP && ERP.db && ERP.db.ready && document.querySelector('.side'), null, { timeout: 180000 });
  const ev = (fn, arg) => A.evaluate(fn, arg);
  const settle = () => A.waitForTimeout(350);
  const base = () => ev(async (rows) => { const DB = ERP.db; DB.replace('po', rows.map(r => Object.assign({}, r))); DB.replace('uploads', []); DB.replace('item_bom', [{ item: '52-9724-L-002', manila: '52-9724-0-212', kind: 'Mini', colors: 24, cs: 12 }]); await DB.flush(); }, BASE);
  const po = () => ev(() => ERP.db.rows('po').map(r => Object.assign({}, r)));
  const byId = (rows, id) => rows.find(r => r._id === id) || null;
  /** 업로드 화면에 파일 올리기 → 인식 결과 (작업) */
  const upload = async (f, n) => { await ev(() => { ERP.state.imp = { jobs: [] }; ERP.state.dataTab = 'import'; ERP.goto('data'); ERP.render(); }); await settle();
    await A.setInputFiles('.drop input[type=file]', [f]); await A.waitForFunction((k) => ERP.state.imp.jobs.length >= k, n || 1, { timeout: 60000 }); await settle();
    return ev(() => ERP.state.imp.jobs.map(j => ({ sheet: j.sheet, id: j.id, table: j.table, include: !!j.include, rows: j.rows.map(r => Object.assign({}, r)), note: j.note || '' }))); };
  await A.goto(S.url + '/#/home'); await ready();
  await ev(async () => { await ERP.db.wipe(); });

  await sec('1. 작업지시서 칸 읽기 (재현: 20번째 칸 mark 를 포장수량으로 읽어 0 으로 덮음) → mark = 비고 · 포장수량은 그대로', async () => {
    await base();
    const f = path.join(fileDir, '작업지시서 정리.xlsx'); XLSX.writeFile(woBook([S1, S3]), f);
    const jobs = await upload(f, 2);
    const pj = jobs.find(j => j.table === 'po' && j.rows.some(r => r.po_no === '5100900170'));
    const r1 = pj && pj.rows.find(r => r.po_no === '5100900170');
    eq('작업지시서 시트 → 수주 줄: 포장수량 없음 · 비고 = mark · 국가 · 납기 · 수량', r1 && [r1.packed, r1.mark, r1.country, r1.due, r1.sets, r1.pcs, r1.cs, r1.customer], [undefined, S1.mark, 'CAN', '2026-12-15', 1200, 28800, 100, 'Binney&Smith']);
    await A.click('text=선택 항목 모두 반영'); await A.waitForTimeout(600);
    const e1 = byId(await po(), 'E1');
    eq('반영해도 ERP 포장수량 2,016 그대로 (예전: 0) · 수량 · 납기는 바뀜', e1 && [e1.packed, e1.sets, e1.due], [2016, 1200, '2026-12-15']);
  });

  await sec('2. 아이템표 → 품목 구성 (재현: A열 Item 을 C열부터 읽어 2칸 밀림) → 머리글 위치대로 · 작업지시서 정리 파일의 아이템표는 기본으로 넣지 않음', async () => {
    await base();
    const f = path.join(fileDir, '작업지시서 정리 (아이템표).xlsx'); XLSX.writeFile(woBook([S1]), f);
    const jobs = await upload(f, 2);
    const ib = jobs.find(j => j.table === 'item_bom');
    eq('아이템표 → 품목 구성 2줄: 품번 · Manila · 품목군 · 색상수 · 구분2 · 카톤입수', ib && ib.rows, [{ item: '52-9724-L-002', manila: '52-9724-0-212', kind: 'Mini', colors: 24, cs: 12 }, { item: '52-3470-A-001', manila: '52-3470-0-202', kind: 'Mini', colors: 24, kind2: 'Smashup', cs: 12 }]);
    ok('아이템표는 기본으로 체크 안 됨 (품목 구성을 바꿀 때만) · 안내 글', ib && ib.include === false && /아이템표/.test(ib.note), ib && { include: ib.include, note: ib.note });
    eq('다른 시트 (대시보드 · 월별 pcs · 설명 · 가져온 파일) 는 반영 안 함', jobs.filter(j => j.table && j.include).map(j => j.sheet), ['작업지시서']);
    // BOM 파일 (Item 이 C열, 예전 모양) 은 그대로
    const g = path.join(fileDir, 'Item BOM.xlsx'); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['No', 'Retail', 'Item', 'Manila', 'Kind', 'Colors', 'Rfid', 'Kind2', 'Cs'], [1, 'BW3', '52-0784-M-008', '52-0784-0-100', 'Dial', 12, '0', 'Rainbow', 24]]), 'Item');
    XLSX.writeFile(wb, g);
    const j2 = (await upload(g, 1)).find(j => j.table === 'item_bom');
    eq('BOM 파일 (C열 Item): 예전과 같게 읽음 · 기본 체크', j2 && [j2.rows, j2.include], [[{ item: '52-0784-M-008', manila: '52-0784-0-100', kind: 'Dial', colors: 12, rfid: '0', kind2: 'Rainbow', cs: 24 }], true]);
  });

  await sec('3. 생산관리 파일 (23칸: Packed · Diff · Y/N · Mark) 은 예전과 같음', async () => {
    await base();
    const H = ['Date', 'Condition', 'Customer', 'Country', 'Market', 'Po No', 'Po No 2', 'Item No', 'Manila No', 'kind goods', 'color', 'RFID', 'kind 2', 'color 2', 'Pcs', 'Set', 'Cs', 'Due', 'Rate', 'Packed', 'Diff', 'Y/N', 'Mark'];
    const f = path.join(fileDir, 'Ho so quan ly san xuat 2026.xlsx'); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([H, ['2026-10-21', '', 'Binney&Smith', 'Mexico', '', '5100364176-1', '', '52-0784-M-008', '0', 'Dial', '12', '0', 'Rainbow', '', 124416, 10368, 432, '2027-03-13', 0.5, 500, -3, 'Y', 'note A'],
      ['2026-10-22', '', 'Binney&Smith', 'Mexico', '', '5100900177', '', '52-0784-M-009', '0', 'Dial', '12', '0', 'Rainbow', '', 1200, 100, 9, '2027-03-14', '', '', '', '', '']]), 'PO');
    XLSX.writeFile(wb, f);
    const pj = (await upload(f, 1)).find(j => j.table === 'po');
    eq('생산관리 파일: 포장수량 · 차이 · Y/N · 비고 · 비율 그대로 읽음 (빈 포장수량 = 0, 예전과 같음)', pj && pj.rows.map(r => [r.po_no, r.packed, r.diff, r.yn, r.mark, r.rate]), [['5100364176-1', 500, -3, 'Y', 'note A', 0.5], ['5100900177', 0, undefined, undefined, undefined, undefined]]);
  });

  await sec('4. 자동 반영 계획 — 새 줄은 모든 칸 · 이미 있는 줄은 수량 · 납기 · 취소/보류만 · PO 확정 · PO 없는 줄 · 같은 수주로 보이는 줄 · ERP 에서 고친 칸 · 없어진 줄 · 되돌리기', async () => {
    await base();
    ok('자동 반영 모듈 (ERP.wo)', await ev(() => !!(ERP.wo && ERP.wo.plan && ERP.wo.apply && ERP.wo.pick)));
    const r = await ev((x) => { const XL = ERP.xl, W = ERP.wo; const wb = XL.readBuf(Uint8Array.from(atob(x), c => c.charCodeAt(0)));
      const src = W.pick(XL.analyze(wb, { file: '작업지시서 정리.xlsx' })); if (src.error) return { error: src.error };
      const plan = W.plan(src, null); const sum = W.summary(plan);
      return { sheet: src.sheet, sum, add: plan.add.map(a => [a.po_no || '', a.item_no]), upd: plan.upd.map(u => [u.e._id, u.set, !!u.confirm]), skip: plan.skip.map(s => [s.row.po_no, s.like.po_no]) }; }, b64(woBook(SHEET)));
    eq('시트 = 작업지시서 · 10줄: 추가 2 · 바뀜 4 (PO 확정 1) · 같음 3 · 뺌 1', r.sheet && [r.sheet, r.sum.rows, r.sum.added, r.sum.changed, r.sum.confirmed, r.sum.same, r.sum.skipped], ['작업지시서', 10, 2, 4, 1, 3, 1]);
    eq('추가: 새 PO 5100380000 · PO 미정 새 품번 N-1', r.add, [['5100380000', 'Z-1'], ['', 'N-1']]);
    eq('바뀜: E1 수량 · 납기 / E2 PO 확정 (PO 미정 지움) / E4 취소 / E6 set (pcs = set × ERP 색상수 12)', r.upd, [
      ['E1', { pcs: 28800, sets: 1200, cs: 100, due: '2026-12-15' }, false], ['E2', { po_no: '5100370001', condition: '' }, true],
      ['E4', { condition: '취소' }, false], ['E6', { pcs: 2400, sets: 200, cs: 17 }, false]]);
    eq('뺌: 5100356187 = 있는 줄 5100365187 (이웃한 두 숫자)', r.skip, [['5100356187', '5100365187']]);
    // 반영
    const a = await ev(async (x) => { const XL = ERP.xl, W = ERP.wo; const wb = XL.readBuf(Uint8Array.from(atob(x), c => c.charCodeAt(0)));
      const plan = W.plan(W.pick(XL.analyze(wb, {})), null); const log = W.apply(plan); await ERP.db.flush(); return log; }, b64(woBook(SHEET)));
    const rows = await po(); const g = (id) => byId(rows, id);
    eq('E1: 수량 · 납기만 · 품목군 Mini · 구분2 RRP · 국가 Canada · 포장수량 2,016 · 비고 · 거래처 그대로', [g('E1').sets, g('E1').pcs, g('E1').cs, g('E1').due, g('E1').kind, g('E1').kind2, g('E1').country, g('E1').packed, g('E1').mark, g('E1').customer],
      [1200, 28800, 100, '2026-12-15', 'Mini', 'RRP', 'Canada', 2016, 'ERP 비고', 'Binney & Smith']);
    eq('E2: PO 확정 (PO 번호 5100370001 · PO 미정 지움 · 줄 하나)', [g('E2').po_no, g('E2').condition, rows.filter(x => x.item_no === '68-7409-L-002').length], ['5100370001', undefined, 1]);
    eq('E3 · E5 · E7 · E8 그대로 (E5 Di hold ↔ DI HOLD 표기만 다름)', ['E3', 'E5', 'E7', 'E8'].map(id => JSON.stringify(g(id)) === JSON.stringify(BASE.find(b => b._id === id))), [true, true, true, true]);
    eq('E4 취소 → 수주 상태 취소', [g('E4').condition, await ev(() => ERP.calc.poCond(ERP.db.rows('po').find(r => r._id === 'E4')))], ['취소', 'cancel']);
    eq('E6 (색상수를 ERP 에서 고침): set 200 · pcs 2,400 · 색상수 12', [g('E6').sets, g('E6').pcs, g('E6').color], [200, 2400, '12']);
    const z = rows.find(x => x.po_no === '5100380000'), n1 = rows.find(x => x.item_no === 'N-1');
    eq('새 줄 5100380000: 모든 칸 (거래처 표기 = ERP 에 있는 Binney & Smith)', z && [z.date, z.customer, z.country, z.item_no, z.manila_no, z.kind, z.color, z.rfid, z.kind2, z.color2, z.pcs, z.sets, z.cs, z.due, z.mark, z.packed],
      ['2026-12-02', 'Binney & Smith', 'UK', 'Z-1', 'Z-1-M', 'Dial', '12', 'RFID', 'Classic', 'Red', 6000, 500, 42, '2027-02-20', S7.mark, undefined]);
    eq('새 PO 미정 줄 N-1 (Starprint)', n1 && [n1.po_no, n1.condition, n1.customer, n1.sets], [undefined, 'PO 미정', 'Starprint', 50]);
    eq('기록: 추가 2 · 바뀐 줄 4 (전 · 후 값)', [a.added.length, a.updated.map(u => [u._id, u.before, u.after])], [2, [
      ['E1', { pcs: 24000, sets: 1000, cs: 84, due: '2026-12-20' }, { pcs: 28800, sets: 1200, cs: 100, due: '2026-12-15' }], ['E2', { po_no: '', condition: 'PO 미정' }, { po_no: '5100370001' }],
      ['E4', { condition: undefined }, { condition: '취소' }], ['E6', { pcs: 1200, sets: 100, cs: 9 }, { pcs: 2400, sets: 200, cs: 17 }]]]);
    // 다시 계획: 바뀔 것 없음 (같은 시트를 또 읽어도 늘지 않음)
    const again = await ev((x) => { const XL = ERP.xl, W = ERP.wo; const wb = XL.readBuf(Uint8Array.from(atob(x), c => c.charCodeAt(0))); return W.summary(W.plan(W.pick(XL.analyze(wb, {})), null)); }, b64(woBook(SHEET)));
    eq('같은 시트 다시: 추가 0 · 바뀜 0 · 같음 9 · 뺌 1', [again.added, again.changed, again.same, again.skipped], [0, 0, 9, 1]);
    // 시트에서 없어진 줄 (S4 지움) — ERP 는 그대로, 알림만
    const gone = await ev((x) => { const XL = ERP.xl, W = ERP.wo; const keys = W.keysOf(W.pick(XL.analyze(XL.readBuf(Uint8Array.from(atob(x.a), c => c.charCodeAt(0))), {})));
      const plan = W.plan(W.pick(XL.analyze(XL.readBuf(Uint8Array.from(atob(x.b), c => c.charCodeAt(0))), {})), keys); return { gone: plan.gone, sum: W.summary(plan) }; }, { a: b64(woBook(SHEET)), b: b64(woBook(SHEET.filter(s => s !== S4))) });
    eq('시트에서 없어진 줄 1 (4700026177 04-5563-E-006) · ERP 수주는 지우지 않음', [gone.gone, gone.sum.gone, gone.sum.changed, gone.sum.added], [['4700026177 04-5563-E-006'], 1, 0, 0]);
    // PO 미정 → 확정은 없어진 줄로 세지 않음
    const conf = await ev((x) => { const XL = ERP.xl, W = ERP.wo; const keys = W.keysOf(W.pick(XL.analyze(XL.readBuf(Uint8Array.from(atob(x.a), c => c.charCodeAt(0))), {})));
      return W.plan(W.pick(XL.analyze(XL.readBuf(Uint8Array.from(atob(x.b), c => c.charCodeAt(0))), {})), keys).gone; }, { a: b64(woBook([Object.assign({}, S2, { 'Po No': null, Condition: 'PO 미정' })])), b: b64(woBook([S2])) });
    eq('PO 미정 줄이 PO 번호를 받으면 없어진 줄 아님', conf, []);
    // 되돌리기: 기록대로 (그 뒤에 다른 사람이 고친 칸은 그대로)
    await ev(async () => { ERP.db.update('po', 'E1', { due: '2026-12-31' }); await ERP.db.flush(); });
    const u = await ev(async (log) => { const r = ERP.wo.undoLog(log); await ERP.db.flush(); return r; }, a);
    const back = await po(); const b = (id) => byId(back, id);
    eq('되돌리기: 추가한 2줄 지움 · E1 수량은 전 값 · 납기는 그 뒤에 고친 12-31 그대로 · E2 PO 미정으로 · E4 취소 지움 · E6 전 값', [u.removed, u.restored, u.kept, back.length, b('E1').sets, b('E1').pcs, b('E1').due, b('E2').po_no, b('E2').condition, b('E4').condition, b('E6').sets, b('E6').pcs],
      [2, 4, 1, BASE.length, 1000, 24000, '2026-12-31', '', 'PO 미정', undefined, 100, 1200]);
  });

  await sec('4b. 품번도 PO 도 없는 줄 (문구사A BC-102 유리용 봉백 — 12-02 실제 시트 3줄): 수주일 · 거래처 · 품목군 · Color2 로 같은 줄 · 품목군별 월 합계 줄과는 안 맞춤', async () => {
    const E9 = { _id: 'E9', date: '2026-11-26', customer: '문구사A', country: 'CHN', kind: '유리용', color2: 'White', sets: 2000, cs: 14, due: '2026-12-25', mark: 'ERP 비고' };
    const E10 = { _id: 'E10', date: '2026-11-26', kind: '유리용', sets: 5000, pcs: 0, cs: 0, due: '2026-11-30', packed: 0 };   // 예전 생산관리 파일의 품목군별 월 합계 (거래처 없음)
    await ev(async (rows) => { ERP.db.replace('po', rows.map(r => Object.assign({}, r))); await ERP.db.flush(); }, BASE.concat([E9, E10]));
    const G = (c2, set, cs) => ({ Date: '2026-11-26', From: '문구사A', country: 'CHN', 'kind goods': '유리용', Color2: c2, set, cs, Checking: '2026-12-25', mark: 'BC-102 유리용 봉백 ' + set + ' DZ (' + cs + ' CT); 12 doz/inner' });
    const run = (x, apply) => ev(async (o) => { const XL = ERP.xl, W = ERP.wo; const src = W.pick(XL.analyze(XL.readBuf(Uint8Array.from(atob(o.b), c => c.charCodeAt(0))), {}));
      const prev = o.p ? W.keysOf(W.pick(XL.analyze(XL.readBuf(Uint8Array.from(atob(o.p), c => c.charCodeAt(0))), {}))) : null;
      const plan = W.plan(src, prev); const out = { sum: W.summary(plan), upd: plan.upd.map(u => [u.e._id, u.set]), add: plan.add.map(r => [r.customer, r.kind, r.color2, r.sets]), gone: plan.gone };
      if (o.apply) { W.apply(plan); await ERP.db.flush(); } return out; }, Object.assign({ apply }, x));
    const sh1 = [G('White', 2016, 14), G('Black', 720, 5), G('Red', 864, 6)];
    const r1 = await run({ b: b64(woBook(sh1)) }, true);
    eq('White = E9 (set 2,000 → 2,016) · Black · Red 새 줄 · 월 합계 줄 (E10) 은 그대로 · 읽지 않은 줄 0', [r1.upd, r1.add, r1.sum.noItem], [[['E9', { sets: 2016 }]], [['문구사A', '유리용', 'Black', 720], ['문구사A', '유리용', 'Red', 864]], 0]);
    const rows = await po();
    eq('E10 그대로 · 수주 줄 = 8 + 2 + 2', [JSON.stringify(byId(rows, 'E10')) === JSON.stringify(E10), rows.length], [true, 12]);
    eq('같은 시트 다시: 추가 0 · 바뀜 0 · 같음 3', [(await run({ b: b64(woBook(sh1)) })).sum].map(x => [x.added, x.changed, x.same]), [[0, 0, 3]]);
    // ERP 에서 E9 품목군을 고침 + 시트의 set 도 바뀜 → 납기로 찾음 (하나뿐)
    await ev(async () => { ERP.db.update('po', 'E9', { kind: 'Glass' }); await ERP.db.flush(); });
    const r3 = await run({ b: b64(woBook([G('White', 2100, 15), G('Black', 720, 5), G('Red', 864, 6)])) });
    eq('ERP 에서 품목군을 고친 줄도 같은 줄 (수주일 · 거래처 · Color2 · 납기) → set · CT 만 바뀜 · 추가 0', [r3.upd, r3.sum.added], [[['E9', { sets: 2100, cs: 15 }]], 0]);
    const r4 = await run({ b: b64(woBook(sh1.slice(0, 2))), p: b64(woBook(sh1)) });
    eq('시트에서 없어진 줄 이름: PO미정 수주일 거래처 품목군 Color2', r4.gone, ['PO미정 2026-11-26 문구사A 유리용 Red']);
  });

  await sec('5. 서버: 이 PC 에서만 · 경로 확인 · 파일 읽기 (지문) · 반영 전 수주 백업 · 한 번에 하나 · 기록', async () => {
    await base(); const o = S.port; const crypto = require('crypto');
    const st0 = await req(o, 'GET', '/api/wo');
    eq('처음: 꺼짐 · 파일 없음 · PC 이름 · 파일 고르기 창 없음 (npm run server)', [st0.status, st0.json.on, st0.json.file, st0.json.exists, st0.json.pc, st0.json.picker, st0.json.last], [200, false, '', false, 'SOO-PC', false, null]);
    const f = path.join(fileDir, '작업지시서 정리.xlsx'); XLSX.writeFile(woBook(SHEET), f);
    const bad = [await req(o, 'PUT', '/api/wo', { file: '작업지시서 정리.xlsx' }), await req(o, 'PUT', '/api/wo', { file: path.join(fileDir, 'a.txt') }), await req(o, 'PUT', '/api/wo', { file: path.join(fileDir, '없는 파일.xlsx') }), await req(o, 'PUT', '/api/wo', { on: true })];
    eq('경로 확인: 전체 경로 아님 · 엑셀 아님 · 파일 없음 · 파일 없이 켜기 → 400 (한국어 / 베트남어)', bad.map(r => [r.status, / \/ /.test(r.json.error)]), [[400, true], [400, true], [400, true], [400, true]]);
    const put = await req(o, 'PUT', '/api/wo', { file: '"' + f + '"' });
    eq('탐색기 "경로로 복사" (따옴표) 도 됨 → 파일 · 있음 · 크기', [put.status, put.json.file, put.json.exists, put.json.size], [200, f, true, fs.statSync(f).size]);
    const rd = await req(o, 'GET', '/api/wo/file'); const st = fs.statSync(f);
    eq('파일 읽기: 내용 그대로 · 바뀜 표시 (수정 시각:크기) · 지문 (sha256) · 이름', [rd.status, Buffer.compare(rd.buf, fs.readFileSync(f)) === 0, rd.headers['x-wo-sig'], rd.headers['x-wo-hash'], decodeURIComponent(rd.headers['x-wo-name'])],
      [200, true, Math.round(st.mtimeMs) + ':' + st.size, crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'), '작업지시서 정리.xlsx']);
    const c1 = await req(o, 'POST', '/api/wo/claim', { sig: 'a' }); const c2 = await req(o, 'POST', '/api/wo/claim', { sig: 'a' });
    ok('반영 시작 (claim): 지금 수주 표 백업 → 두 번째는 409 (다른 창이 반영 중)', c1.status === 200 && c1.json.backup && fs.readFileSync(c1.json.backup, 'utf8') === fs.readFileSync(path.join(dataDir, 'tables', 'po.json'), 'utf8') && c2.status === 409 && / \/ /.test(c2.json.error), [c1.json, c2.status]);
    await req(o, 'POST', '/api/wo/fail', { error: '시험 실패' });
    const sf = (await req(o, 'GET', '/api/wo')).json;
    ok('실패 기록 → 상태에 보이고 다음 반영 가능', sf.error && sf.error.msg === '시험 실패' && (await req(o, 'POST', '/api/wo/claim', { sig: 'b' })).status === 200, sf.error);
    await req(o, 'POST', '/api/wo/done', { sig: 'b', hash: 'h1', result: { rows: 10, added: 1, changed: 2 }, log: { added: ['N1'], updated: [] }, keys: [['P', '', 'I', '']] });
    await req(o, 'POST', '/api/wo/claim', { sig: 'c' }); await req(o, 'POST', '/api/wo/done', { sig: 'c', hash: 'h2', result: { rows: 10, added: 0, changed: 0 }, log: { added: [], updated: [] }, keys: [['P', '', 'I', '']] });
    await req(o, 'POST', '/api/wo/done', { sig: 'd', hash: 'h2', same: true });
    const s2 = (await req(o, 'GET', '/api/wo?keys=1')).json;
    eq('기록: 바뀐 것이 있을 때만 (2번째는 0 → 마지막만) · 내용이 같으면 마지막 표시만 · 이름표 · 오류 지움', [s2.history.length, s2.history[0].result.added, s2.last.sig, s2.last.hash, !!s2.last.checked, s2.keys, s2.error], [1, 1, 'd', 'h2', true, [['P', '', 'I', '']], null]);
    const ent = await req(o, 'GET', '/api/wo/entry?at=' + encodeURIComponent(s2.history[0].at)); const und = await req(o, 'POST', '/api/wo/undone', { at: s2.history[0].at });
    eq('기록 하나 (되돌리기용 log) · 되돌림 표시', [ent.json.log, !!und.json.undone, !!(await req(o, 'GET', '/api/wo')).json.history[0].undone], [{ added: ['N1'], updated: [] }, true, true]);
    for (let i = 0; i < 32; i++) { await req(o, 'POST', '/api/wo/claim', { sig: 'x' + i }); await req(o, 'POST', '/api/wo/fail', { error: 'x' }); }
    eq('반영 전 백업은 30개까지', fs.readdirSync(path.join(dataDir, 'backup', 'wo')).filter(x => /_po\.json$/.test(x)).length, 30);
    eq('파일 고르기 창이 없는 서버 → 404', (await req(o, 'POST', '/api/wo/pick', {})).status, 404);
    // 사내망의 다른 PC (PIN 으로 들어옴) 는 403 — 파일 경로는 ERP 가 실행 중인 PC 의 것
    await req(o, 'PUT', '/api/lan/pin', { pin: '2468' }); const L4 = { localAddress: '127.0.0.4' };
    const lg = await req(o, 'POST', '/api/login', { pin: '2468' }, L4); const cookie = (String(lg.headers['set-cookie'] || '').match(/erp_s=[^;]+/) || [''])[0];
    const lan = [await req(o, 'GET', '/api/wo', undefined, Object.assign({ cookie }, L4)), await req(o, 'GET', '/api/wo/file', undefined, Object.assign({ cookie }, L4)), await req(o, 'PUT', '/api/wo', { on: false }, Object.assign({ cookie }, L4))];
    eq('사내망의 다른 PC: 상태 · 파일 · 설정 모두 403', [lg.status, lan.map(r => r.status)], [200, [403, 403, 403]]);
    await req(o, 'PUT', '/api/lan/pin', { pin: '' });
    // 설치형 (Electron) 의 파일 고르기 창
    const d2 = tmp('erp-v21b-'); const S2 = await serverMod.start({ appDir: path.join(ROOT, 'app'), dataDir: d2, host: '127.0.0.1', port: o + 60, backupDelay: 3600000, pickFile: async (cur) => (cur ? null : f) });
    const pk = await req(S2.port, 'POST', '/api/wo/pick', {}); const s3 = (await req(S2.port, 'GET', '/api/wo')).json;
    eq('설치형: 파일 고르기 창 있음 → 고른 파일 (저장은 화면이 경로 저장으로)', [s3.picker, pk.status, pk.json.file], [true, 200, f]);
    await S2.close(); fs.rmSync(d2, { recursive: true, force: true });
    await req(o, 'PUT', '/api/wo', { file: '' }); fs.rmSync(path.join(dataDir, 'wo.json'), { force: true });   // 6 은 처음부터
  });

  await sec('6. 끝에서 끝: 켜기 → 첫 반영은 미리보기 + 확인 → 파일이 바뀌면 저장이 끝난 뒤 자동 · 같은 내용은 안 함 · 없어진 줄 알림 · 되돌리기 · 다른 PC · 파일 없음', async () => {
    await base(); const f = path.join(fileDir, '작업지시서 정리.xlsx'); XLSX.writeFile(woBook(SHEET), f);
    const toasts = () => ev(() => Array.from(document.querySelectorAll('#toasts .toast')).map(t => t.textContent));
    const clearToasts = () => ev(() => { const b = document.querySelector('#toasts'); if (b) b.replaceChildren(); });
    const card = () => ev(() => { const c = document.querySelector('#woCard'); return c ? c.innerText.replace(/\s+/g, ' ') : null; });
    await ev(() => { ERP.wo.cfg.stable = 0; ERP.state.dataTab = 'import'; ERP.goto('data'); ERP.render(); }); await A.waitForSelector('#woCard input[type=text]', { timeout: 10000 });
    ok('엑셀 업로드 탭 맨 위에 카드 (꺼짐 · 켜기 체크는 파일을 고른 뒤)', /작업지시서 자동 반영/.test(await card()) && /꺼짐/.test(await card()) && await ev(() => document.querySelector('#woCard input[type=checkbox]').disabled), await card());
    await A.fill('#woCard input[type=text]', f); await A.click('#woCard button:has-text("경로 저장")'); await A.waitForTimeout(500);
    ok('경로 저장 → 파일 저장 시각 표시 · 켜기 체크 가능', await ev(() => !document.querySelector('#woCard input[type=checkbox]').disabled) && /파일 저장/.test(await card()), await card());
    await A.check('#woCard input[type=checkbox]'); await A.waitForSelector('#woCard .card h3:has-text("미리보기")', { timeout: 20000 });
    const pv = await ev(() => ({ head: document.querySelector('#woCard .card h3').textContent, help: document.querySelector('#woCard .card p.help').textContent, rows: Array.from(document.querySelectorAll('#woCard .card tbody tr')).map(tr => Array.from(tr.children).map(td => td.innerText.trim())) }));
    eq('켜면 미리보기 (아직 반영 안 함): 10줄 중 추가 2 · 바뀜 4 (PO 확정 1) · 같음 3 · 뺌 1', [pv.head, pv.help, pv.rows.map(r => r[0])], ['미리보기 — 작업지시서 정리.xlsx · 작업지시서', '10줄 중 추가 2 · 바뀜 4 (PO 확정 1) · 같음 3 · 같은 수주로 보여 뺌 1',
      ['추가', '추가', '바뀜', 'PO 확정', '바뀜', '바뀜', '뺌']]);
    eq('미리보기 내용: E1 pcs · set · CT · 납기 전 → 후', pv.rows[2], ['바뀜', '5100900170 52-9724-L-002', 'pcs 24,000 → 28,800 · set 1,000 → 1,200 · CT 84 → 100 · 납기 2026-12-20 → 2026-12-15']);
    eq('켜기만 하면 수주는 그대로 · 이 PC 가 맡음 (설정 woPc)', [(await po()).length, await ev(() => ERP.db.setting('woPc'))], [BASE.length, 'SOO-PC']);
    await clearToasts(); await A.click('#woCard button:has-text("반영하고 자동 반영 시작")'); await A.waitForFunction(() => ERP.db.rows('po').length === 10, null, { timeout: 20000 }); await settle();
    const t1 = await toasts();
    ok('반영 → 알림 (추가 2 · 바뀜 4 · PO 확정 1) · 같은 수주로 보여 넣지 않은 줄 알림', t1.some(t => /작업지시서 → 수주 반영: 추가 2줄 · 바뀜 4줄 \(PO 확정 1\)/.test(t)) && t1.some(t => /같은 수주로 보여 넣지 않은 줄.*5100356187 W-1 = 5100365187 W-1/.test(t)), t1);
    const up1 = await ev(() => ERP.db.rows('uploads').map(u => [u.kind, u.file, u.mode, u.rows, u.added, u.changed, u.note]));
    eq('업로드 이력: 수주 · 파일 · 자동 · 10줄 · 추가 2 · 바뀜 4 (자료 올리기 안내의 "마지막" 이 오늘)', up1, [['po', '작업지시서 정리.xlsx', 'auto', 10, 2, 4, '작업지시서 자동 반영 · PO 확정 1 · 같은 수주로 보여 뺌 1']]);
    ok('카드: 마지막 반영 · 결과 · 되돌리기 버튼 · 기록 1', /마지막 반영 .*추가 2 · 바뀜 4 \(PO 확정 1\) · 뺌 1/.test(await card()) && /마지막 반영 되돌리기/.test(await card()) && /반영 기록 1/.test(await card()), await card());
    const bk = fs.readdirSync(path.join(dataDir, 'backup', 'wo')).filter(x => /_po\.json$/.test(x)).sort().pop();
    eq('반영 전 수주 백업 = 반영 전 8줄', JSON.parse(fs.readFileSync(path.join(dataDir, 'backup', 'wo', bk), 'utf8')).length, BASE.length);
    // 파일이 바뀜 → 저장이 끝나면 자동 (S1 set 1,300 · 새 줄 S10)
    const S10 = { Date: '2026-12-03', From: 'Walmart', country: 'USA', 'Po No': '4700029999', 'Item No': '04-5563-E-006', 'kind goods': 'Dial', color: 24, pcs: 24000, set: 1000, cs: 84, Checking: '2027-03-15' };
    const sheet2 = [Object.assign({}, S1, { set: 1300, pcs: 31200 })].concat(SHEET.slice(1), [S10]);
    XLSX.writeFile(woBook(sheet2), f); fs.utimesSync(f, new Date(), new Date(Date.now() + 2000));
    await clearToasts(); const r2 = await ev(() => ERP.wo.check());
    const e1 = byId(await po(), 'E1');
    eq('파일이 바뀌면 자동 반영: E1 set 1,300 · 새 줄 4700029999 · 바뀜 1 · 추가 1', [r2 && r2.added, r2 && r2.changed, e1.sets, e1.pcs, (await po()).filter(x => x.po_no === '4700029999').length], [1, 1, 1300, 31200, 1]);
    const t2 = await toasts();
    ok('알림은 이번에 반영한 것만 (같은 수주로 보여 뺀 줄은 다시 알리지 않음)', t2.length === 1 && /추가 1줄 · 바뀜 1줄/.test(t2[0]), t2);
    // 같은 내용으로 다시 저장 (수정 시각만 바뀜) → 아무것도 안 함
    const n0 = await ev(() => ERP.db.rows('uploads').length); fs.utimesSync(f, new Date(), new Date(Date.now() + 4000));
    const r3 = await ev(() => ERP.wo.check());
    eq('같은 내용 다시 저장: 반영 안 함 (업로드 이력 그대로) · 다시 확인해도 안 함', [r3, await ev(() => ERP.db.rows('uploads').length), await ev(() => ERP.wo.check())], [{ same: true }, n0, null]);
    // 저장 중 (수정 시각 · 크기가 바뀌는 중) 에는 기다림
    await ev(() => { ERP.wo.cfg.stable = 1500; });
    XLSX.writeFile(woBook(sheet2.filter(x => x !== S4)), f); fs.utimesSync(f, new Date(), new Date(Date.now() + 6000));
    await clearToasts(); const r4 = await ev(() => ERP.wo.check());
    eq('저장이 끝나기 전 (1.5초 안) 에는 반영 안 함', r4, null);
    await A.waitForFunction(() => Array.from(document.querySelectorAll('#toasts .toast')).some(t => /없어진 줄/.test(t.textContent)), null, { timeout: 15000 }).catch(() => {});
    const t4 = await toasts();
    ok('조금 뒤 저절로 다시 확인 → 시트에서 없어진 줄 알림 (4700026177) · ERP 수주는 그대로', t4.some(t => /작업지시서에서 없어진 줄.*4700026177 04-5563-E-006/.test(t)) && !!byId(await po(), 'E4'), t4);
    await ev(() => { ERP.wo.cfg.stable = 0; });
    // 되돌리기 (카드 버튼): 마지막 반영 (2번째, E1 set 1,300 · 새 줄 4700029999)
    await ev(() => ERP.render()); await A.waitForSelector('#woCard button:has-text("마지막 반영 되돌리기")', { timeout: 10000 });
    await A.click('#woCard button:has-text("마지막 반영 되돌리기")'); await A.click('.modal .btn.primary'); await A.waitForTimeout(800);
    const e1b = byId(await po(), 'E1');
    eq('되돌리기: E1 set 1,200 (첫 반영 값) · 4700029999 지움 · 업로드 이력에 되돌리기', [e1b.sets, (await po()).filter(x => x.po_no === '4700029999').length, await ev(() => ERP.db.rows('uploads').slice(-1).map(u => [u.kind, u.removed, u.changed]))], [1200, 0, [['undo', 1, 1]]]);
    ok('카드 기록: 되돌림 표시', await ev(() => /되돌림/.test(document.querySelector('#woCard details').textContent)), await ev(() => document.querySelector('#woCard details').textContent));
    // 다른 PC 가 맡으면 이 PC 는 반영하지 않음
    await ev(async () => { ERP.db.setSetting('woPc', 'OTHER-PC'); await ERP.db.flush(); });
    XLSX.writeFile(woBook([Object.assign({}, S1, { set: 1400, pcs: 33600 })].concat(SHEET.slice(1))), f); fs.utimesSync(f, new Date(), new Date(Date.now() + 8000));
    eq('다른 PC (OTHER-PC) 가 맡음: 반영 안 함', [await ev(() => ERP.wo.check()), byId(await po(), 'E1').sets], [null, 1200]);
    await ev(() => ERP.render()); await A.waitForSelector('#woCard', { timeout: 10000 }); await settle();
    ok('카드: 다른 PC 가 맡음: OTHER-PC', /다른 PC 가 맡음: OTHER-PC/.test(await card()), await card());
    await ev(async () => { ERP.db.setSetting('woPc', 'SOO-PC'); await ERP.db.flush(); });
    eq('다시 이 PC → 반영', [await ev(async () => { const r = await ERP.wo.check(); return r && r.changed; }), byId(await po(), 'E1').sets], [1, 1400]);
    // 파일이 없어지면 한 번만 알림
    const moved = f + '.moved'; fs.renameSync(f, moved); await clearToasts();
    await ev(() => ERP.wo.check()); await ev(() => ERP.wo.check());
    const t5 = (await toasts()).filter(t => /찾을 수 없습니다/.test(t));
    eq('파일이 없어짐: 알림 한 번 (다시 고르라는 안내)', t5.length, 1);
    fs.renameSync(moved, f);
    // 끄기 → 맡은 PC 지움
    await ev(() => ERP.render()); await A.waitForSelector('#woCard input[type=checkbox]', { timeout: 10000 }); await A.uncheck('#woCard input[type=checkbox]'); await A.waitForTimeout(500);
    eq('끄기: 꺼짐 · 맡은 PC 지움', [(await req(S.port, 'GET', '/api/wo')).json.on, await ev(() => ERP.db.setting('woPc'))], [false, '']);
  });

  await sec('8. 생산 일보의 클릭 펜슬 코드 끝 A 를 뺌 (1.16.1, 사용자 2026-12-09 "A 없는 코드로 합쳐" · 2026-12-22 "응, 고쳐줘")', async () => {
    // 재현: 합친 뒤 생산관리 파일을 다시 올리니 조립 이력에 CPCL001A 가 되살아나 CPCL001 과 따로 셈
    await ev(async () => { const DB = ERP.db; ERP.setLang('ko'); DB.replace('prod_log', []); DB.replace('items', [{ code: 'CPCL001', name: 'CLICK RED', stage: 'WIP55', unit: 'PCS' }, { code: 'CPCL002', name: 'CLICK BLUE', stage: 'WIP55', unit: 'PCS' }]); await DB.flush(); });
    const load = async (sheets, apply) => { const wb = XLSX.utils.book_new(); sheets.forEach(x => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(x[1]), x[0]));
      return ev(async (o) => { const XL = ERP.xl, DB = ERP.db; const jobs = XL.analyze(XLSX.read(o.b, { type: 'base64' }), { file: 'x.xlsx' }).filter(j => j.table === 'prod_log'); const pre = jobs.map(j => j.rows.map(r => r.code));
        if (o.apply) { jobs.forEach(j => XL.apply(j)); await DB.flush(); } return { pre, rows: jobs.map(j => j.rows.map(r => [r.code, r.ok_qty, r.division === undefined ? null : r.division])), ids: jobs.map(j => j.id) }; }, { b: b64(wb), apply }); };
    const HA = ['Date', 'Dep', 'Machine No', 'Machine', 'Code', 'Name', 'Division', 'Qty', null, null];
    const asm = [HA].concat([['CPCL001A', 'Click pencil', 100], ['CPCL001', 'Click pencil', 50], ['CPNO012A', 'Click pencil', 7], ['cpps003a', 'Click pencil', 8], [' CPCL002A ', 'Click pencil', 9],
      ['04-5225-0-005A', 'Dial', 1], ['R-031A', 'Dial', 2], ['CPRF01A', 'Dial', 3], ['CPCL0012A', 'Dial', 4], ['CPCL001AB', 'Dial', 5]].map(x => ['2026-12-01', 'ASM', '2', 'M', x[0], null, x[1], x[2], null, null]));
    const r1 = await load([['Assembly', asm]], true);
    eq('누적 이력 (조립): 클릭 펜슬 (CPCL · CPNO · CPPS + 숫자 3자리) 만 A 를 뺌 · 다른 코드의 A 는 그대로 · 수량 그대로', r1.rows[0].map(x => x.slice(0, 2)),
      [['CPCL001', 100], ['CPCL001', 50], ['CPNO012', 7], ['cpps003', 8], ['CPCL002', 9], ['04-5225-0-005A', 1], ['R-031A', 2], ['CPRF01A', 3], ['CPCL0012A', 4], ['CPCL001AB', 5]]);
    eq('반영한 생산 일보에 CPCL001 하나로 (100 + 50)', await ev(() => ['CPCL001', 'CPCL001A'].map(c => ERP.db.rows('prod_log').filter(r => r.code === c).reduce((a, r) => a + r.ok_qty, 0))), [150, 0]);
    // 현장 일일 일보: 품목군도 A 없는 코드의 이력에서 찾음 (설비 이름에 품목군이 없을 때)
    const D = [[null, 'BÁO CÁO SẢN XUẤT HÀNG NGÀY'], ['1. 작업장명 Tên công đoạn', null, 'Ass ( floor 1 ) / Lắp ráp', null, '2. 생산일자 Ngày sản xuất', '2026-12-02'], ['MC', 'No', 'Code', 'Name', 'OK'], [null], ['AS', 3, 'CPCL001A', 'RED', 40, null, null, null, null, null, null, 0]];
    eq('현장 일일 일보: A 를 빼고 품목군은 CPCL001 이력에서', (await load([['Sheet1', D]])).rows, [[['CPCL001', 40, 'Click pencil']]]);
    const T = await ev(() => { const X = ERP.xl.dailyTemplateBook().Sheets.prod_ASM; return XLSX.utils.sheet_to_json(X, { header: 1 })[0]; });
    const line = T.map(() => null); line[0] = '2026-12-03'; line[1] = 'D'; line[T.indexOf(await ev(() => ERP.colLabel(ERP.TABLES.prod_log.cols.find(c => c.k === 'code'))))] = 'CPNO001A'; line[T.indexOf(await ev(() => ERP.colLabel(ERP.TABLES.prod_log.cols.find(c => c.k === 'ok_qty'))))] = 60;
    eq('ERP 일보 양식', (await load([['prod_ASM', [T, line]]])).rows.map(j => j.map(x => x.slice(0, 2))), [[['CPNO001', 60]]]);
    // 업로드 양식 (시트 이름 = 테이블) 의 prod_log
    const G = await ev(() => ERP.TABLES.prod_log.cols.map(c => ERP.colLabel(c))); const K = await ev(() => ERP.TABLES.prod_log.cols.map(c => c.k)); const gl = K.map(k => ({ date: '2026-12-04', process: 'ASM', shift: 'D', code: 'CPPS001A', ok_qty: 70 })[k]); 
    const g = await load([['prod_log', [G, gl.map(x => (x === undefined ? null : x))]]]);
    eq('업로드 양식 prod_log 시트', [g.ids, g.rows.map(j => j.map(x => x.slice(0, 2)))], [['generic'], [[['CPPS001', 70]]]]);
    // 포장: 코드는 수주 품번 (고객 번호) 이라 건드리지 않음
    const HP = ['Date', 'Machine', 'PO#', 'x', 'Div', 'Color', 'PO qty', 'Qty Packing Set', 'a', 'Item', 'b', 'c', 'ea'];
    eq('포장: 수주 품번은 그대로', (await load([['Packing', [HP, ['2026-12-05', '1', 'PO-1', null, 'Click pencil', 12, 100, 10, null, 'CPCL001A', null, null, 120]]]])).pre, [['CPCL001A']]);
    // 일보 입력 (직접 · 엑셀 붙여넣기)
    eq('직접 입력 저장도 같음', await ev(async () => { const o = { process: 'ASM', code: 'CPCL002A', item: 'CPCL002A' }; ERP.prodCode(o); const p = { process: 'PCK', code: 'CPCL002A' }; ERP.prodCode(p); return [o.code, o.item, p.code]; }), ['CPCL002', 'CPCL002', 'CPCL002A']);
    // 일보 조회 목록의 [+ 추가] 창 (Codex 검토에서 찾음)
    await ev(() => { ERP.state.params = {}; ERP.goto('production'); ERP.render(); }); await settle();
    await ev(() => { const t = Array.from(document.querySelectorAll('main .tabs button, main .tab')).find(x => /일보 조회|조회/.test(x.innerText)); if (t) t.click(); }); await settle();
    await ev(() => Array.from(document.querySelectorAll('main button.primary')).find(b => /추가/.test(b.innerText)).click()); await A.waitForSelector('.modal .form-grid');
    const setF = (lab, v) => ev((o) => { const L0 = ERP.colLabel(ERP.TABLES.prod_log.cols.find(c => c.k === o.lab)); const w = Array.from(document.querySelectorAll('.modal .form-grid > *')).find(x => x.innerText.replace(/[*\s]/g, '').startsWith(L0.replace(/[*\s]/g, ''))); const i = w.querySelector('input,select'); i.value = o.v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, { lab, v });
    await setF('date', '2026-12-08'); await setF('process', 'ASM'); await setF('code', 'CPNO003A'); await setF('ok_qty', '33');
    await A.click('.modal .modal-foot button.primary'); await settle();
    eq('일보 조회의 추가 창도 A 를 뺌', await ev(() => ERP.db.rows('prod_log').filter(r => r.ok_qty === 33).map(r => r.code)), ['CPNO003']);
    ok('일보 입력 화면이 저장할 때 씀', /ERP\.prodCode\(o\)/.test(fs.readFileSync(path.join(ROOT, 'app', 'js', 'p_production.js'), 'utf8')));
  });

  await sec('7. 화면: 베트남어 · 휴대폰 폭 · 오류 없음', async () => {
    await ev(() => { ERP.setLang('vi'); ERP.state.dataTab = 'import'; ERP.goto('data'); ERP.render(); }); await A.waitForSelector('#woCard h3', { timeout: 10000 }); await settle();
    await A.click('#woCard button.primary'); await A.waitForSelector('#woCard .card h3', { timeout: 20000 }); await settle();
    const vt = await ev(() => document.querySelector('#woCard').innerText);
    const f = path.join(fileDir, '작업지시서 정리.xlsx');
    ok('베트남어: 카드 · 미리보기에 한글 없음 (파일 경로 · 시트 이름 작업지시서 · 파일 글자 제외)', !/[가-힣]/.test(vt.split(f).join('').replace(/작업지시서 정리\.xlsx|작업지시서/g, '')), vt.match(/.{0,20}[가-힣]+.{0,20}/g));
    await A.setViewportSize({ width: 390, height: 800 }); await settle();
    ok('휴대폰 폭: 카드가 화면 밖으로 넘치지 않음', await ev(() => document.querySelector('#woCard').getBoundingClientRect().right <= window.innerWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1), await ev(() => [document.querySelector('#woCard').getBoundingClientRect().right, document.documentElement.scrollWidth, window.innerWidth]));
    await A.setViewportSize({ width: 1480, height: 920 });
    await ev(() => { ERP.setLang('ko'); ERP.render(); }); await settle();
    eq('화면 오류 없음', errors, []);
  });

  await browser.close(); await S.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(fileDir, { recursive: true, force: true }); } catch (e) { /* 지우기 실패는 무시 */ }
  console.log('\n' + (fail ? '실패 ' + fail + '개 / ' : '') + '통과 ' + pass + '개');
  if (fail) { console.log(failures.map(x => ' - ' + x).join('\n')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
