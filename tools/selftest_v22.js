'use strict';
/* 22차 (v1.17.0) 자동 시험: 작업반장 일보 (포장 · 리필 심 · 조립 · 종이 권취 · 사출) 업로드와 불량률 · 로스 관리
   사용자 2026-12-22: "작업반장들이 실제로 사용하는 엑셀형식을 업로드할거고 … 반장들이 업로드할때 erp에 반영되게 준비한다" · "반장 파일 우선"
   번호 · 수량은 모두 지어낸 예시.   사용:  npm run test:v22 */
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

// 반장 파일 모양 (12월 파일로 확인한 칸 순서 · 머리글). 번호 · 수량은 모두 예시
const serial = (iso) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
const dateCell = (ws, a, iso) => { ws[a] = { t: 'n', v: serial(iso), z: 'dd/mm/yyyy' }; };
const book = (list) => { const wb = XLSX.utils.book_new(); list.forEach(([n, ws]) => XLSX.utils.book_append_sheet(wb, ws, n)); return wb; };
function pckBook(iso, rows) {
  const ws = XLSX.utils.aoa_to_sheet([['BOSUNG VINA -  생 산 일 보'], ['BÁO CÁO SẢN XUẤT HÀNG NGÀY'], ['Bộ phận/Section: Đóng gói'], ['1. 작업장명\r\nTên công đoạn', null, 'Packing / Đóng gói', null, null, null, '2. 생산일자\r\nNgày sản xuất', null, null],
    ['PO Number', null, 'Product name\r\nTên hàng', 'Item code', 'Retail No', "PO Q'ty", null, "Product Q'ty", 'Packed %', 'NG qty (ea)'], ['Cus No', 'Cra No', null, null, null, 'Carton', 'Set', 'set', null, null]].concat(rows, [[0, 0, 0, 0, 0, 0, 0, null, 0, null]]));
  dateCell(ws, 'I4', iso); return book([['Báo cáo hàng ngày', ws]]);
}
function refBook(iso, rows, txt) {
  const ws = XLSX.utils.aoa_to_sheet([['BOSUNG VINA'], ['BÁO CÁO SẢN XUẤT HÀNG NGÀY'], ['Bộ phận/Section: Ép lõi'], [], ['1. 작업장명\r\nTên công đoạn', null, 'Refill Forming / Tạo ruột lõi', null, null, null, null, '2. 생산일자\r\nNgày sản xuất', null, txt || null],
    ['MC', 'MC No.', 'Product Code', 'Description', 'Kind', 'Plan Weight(g)', 'Plan qty(ea)', 'Real Weight(g)', 'Real qty(ea)', 'Loss Weight (g)', 'DAY\r\nNIGHT'], ['Máy', 'Số máy', 'Mã hàng', 'Chi tiết', 'Loại', 'KL kế hoạch', 'SL kế hoạch', 'KL thực tế', 'SL thực tế', 'KL hao hụt', 'Ca']].concat(rows, [[null, null, null, null, null, 999999, 999999, null, null, null, null]]));
  if (iso) dateCell(ws, 'J5', iso);
  const ref = XLSX.utils.aoa_to_sheet([['KH', 'Loại', 'Code', 'Name', 'Phân loại', 'ERP Code', 'plan', 'g/pc', 'pcs'], ['A', 'Mini', 'BM01003', 'Scarlet', 'V2', 'RM103', 1000, 2.2, 454]]);
  return book([['Báo cáo ép lõi', ws], ['Sheet2', ref]]);
}
const asmSheet = (iso, rows) => { const ws = XLSX.utils.aoa_to_sheet([['BOSUNG VINA -  생 산 일 보'], ['BÁO CÁO SẢN XUẤT HÀNG NGÀY'], ['Bộ phận/Section: Lắp Ráp'], ['1. 작업장명\r\nTên công đoạn', null, '  Ass ( floor 1 )\r\nLắp ráp tầng 1', null, '2. 생산일자\r\nNgày sản xuất', null, null], [' Day time - Ca ngày'],
  ["Ass'y Machine\r\nMáy lắp ráp", 'MC No\r\nSố máy ', 'Code\r\nMã hàng', 'Description\r\nChi tiết', 'Kind\r\nLoại', "Ok Q'ty\r\nSố lượng đạt", "NG Q'ty\r\nSố lượng lỗi", 'Date', 'Injection date/Ngày nhựa', null, null, null, 'Tổng'], [null, null, null, null, null, null, null, 'Refill', 'Barrel', 'Spoon', 'Holder', 'Nose', null]].concat(rows, [[0, null, null, 0, 0, null, null, null, null, null, null, null, 0]]));
  dateCell(ws, 'G4', iso); return ws; };
const asmBook = (d1, day, d2, night) => book([['Sheet1', XLSX.utils.aoa_to_sheet([['No.', 'Mã mặt hàng', 'Tên mặt hàng', 'Danh mục mặt hàng', 'CL-1'], ['1', 'AB101', 'Brick Red', '[Bán thành phẩm]', 'Mini']])], ['BC lắp ráp Ca ngày', asmSheet(d1, day)], ['BC lắp ráp Ca đêm', asmSheet(d2, night)]]);

(async () => {
  const dataDir = tmp('erp-v22-'); const S = await serverMod.start({ appDir: path.join(ROOT, 'app'), dataDir, host: '127.0.0.1', port: 7990 + Math.floor(Math.random() * 40), backupDelay: 3600000, pcName: 'SOO-PC' });
  const browser = await pw.chromium.launch(exe ? { executablePath: exe } : {}); const errors = [];
  const A = await (await browser.newContext({ viewport: { width: 1480, height: 920 } })).newPage(); A.on('pageerror', e => errors.push('pageerror: ' + e.message));
  A.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|Failed to fetch/.test(m.text())) errors.push('console: ' + m.text()); });
  const ev = (fn, arg) => A.evaluate(fn, arg); const settle = () => A.waitForTimeout(300);
  await A.goto(S.url + '/#/home'); await A.waitForFunction(() => window.ERP && ERP.db && ERP.db.ready && document.querySelector('.side'), null, { timeout: 180000 });
  await ev(async () => { await ERP.db.wipe(); });
  /** 읽기만 (미리보기) */
  const read = (wb, file) => ev((o) => ERP.xl.analyze(XLSX.read(o.b, { type: 'base64', cellNF: true }), { file: o.file }).map(j => ({ id: j.id, sheet: j.sheet, table: j.table, date: j.date, include: !!j.include, need: !!j.needDate, note: j.note || '', rows: j.rows.map(r => Object.assign({}, r)) })), { b: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), file });
  /** 읽고 고른 것을 모두 반영 */
  const put = (wb, file) => ev((o) => ERP.xl.analyze(XLSX.read(o.b, { type: 'base64', cellNF: true }), { file: o.file }).filter(j => j.include).map(j => ERP.xl.apply(j)), { b: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), file });
  const log = (d, p) => ev((o) => ERP.db.rows('prod_log').filter(r => r.date === o.d && r.process === o.p).map(r => Object.assign({}, r)), { d, p });
  const pickK = (r, ks) => ks.map(k => (r[k] === undefined ? null : r[k]));
  const setLog = (rows) => ev((rs) => ERP.db.replace('prod_log', rs), rows);
  const P1 = [0, '5100900001-2', '24ct Mini - USA', '52-0001-A-001', '5200010201', 100, 1200, 1000, 0.8, 24];
  const P2 = [0, 'OD0001', '12ct Regular - UK', '52-0002-A-001', '5200020202', 10, 500, 300, 0.6, null];
  await ev(() => { ERP.db.replace('po', [{ po_no: '5100900001', item_no: '52-0001-A-001', kind: 'Mini', color: '24', sets: 1200, pcs: 28800 }, { po_no: '77700001', item_no: '9905085', kind: 'Bic', color: '12', sets: 5000, pcs: 60000 }]); });

  await sec('1. 포장: 품번 · 리테일 번호 · set 수량 · NG (ea)', async () => {
    const j = await read(pckBook('2026-12-17', [P1, P2, [0, '26000001', 'Bic 9905085', 'BIC', 'BIC', 0, 5000, 700, 0.1, 7]]), 'BÁO CÁO ĐG 17-12-2026.xlsx');
    eq('작업 하나 · 날짜 · 반영', j.map(x => [x.id, x.table, x.date, x.include]), [['foreman-pck', 'prod_log', '2026-12-17', true]]);
    const r = j[0].rows; const K = ['po_no', 'code', 'retail_no', 'ok_qty', 'ok_ea', 'unit', 'ng_qty', 'division', 'source'];
    eq('줄 1: PO 뒤 -2 는 수주에 맞춰 뗌', pickK(r[0], K), ['5100900001', '52-0001-A-001', '5200010201', 1000, 24000, 'set', 24, 'Mini', 'foreman']);
    eq('줄 2: NG 빈칸은 0 · 수주에 없는 PO 는 그대로', pickK(r[1], K), ['OD0001', '52-0002-A-001', '5200020202', 300, 3600, 'set', 0, 'Dial', 'foreman']);
    eq('BIC: 자루 수는 이름 속 품번의 수주에서', [r[2].ok_ea, r[2].ng_qty], [8400, 7]);
    eq('빈 줄 (0) 은 안 읽음', r.length, 3);
  });

  await sec('2. 리필 심: 코드 · 색 · 실제 무게 · 실제 수량 · 로스 (계획 · 주야 무시) · 일월이 바뀐 날짜', async () => {
    const R = [['Mini', 1, 'RM103', 'Scarlet', 'Mini V2', 100000, 50000, 97000, 44000, 3000, 'D'], ['Mini', 1, 'RM103', 'Scarlet', 'Mini V2', 100000, 50000, 97000, 44000, 3000, 'N'], ['Peel', 2, 'RWP02', 'Red', 'Small', 50000, 20000, 30000, 12000, 20000, 'N']];
    const j = await read(refBook('2026-12-17', R), 'Báo cáo ép lõi 17.12.2026.xlsx');
    eq('딸린 기준표 (Sheet2) 는 기본으로 넣지 않음', j.filter(x => x.include).map(x => x.id), ['foreman-ref']);
    const f = j.find(x => x.id === 'foreman-ref'); const K = ['machine', 'machine_no', 'code', 'name', 'division', 'ok_qty', 'ok_ea', 'weight_kg', 'loss_kg', 'shift'];
    eq('줄 1', pickK(f.rows[0], K), ['Mini', '1', 'RM103', 'Scarlet', 'Mini', 44000, 44000, 97, 3, 'D']);
    eq('야간도 구분 없이 모두 · 계획 합계 줄은 안 읽음', [f.rows.length, new Set(f.rows.map(r => r.shift)).size, f.rows.some(r => r.plan_qty)], [3, 1, false]);
    ok('로스 10% 넘는 줄을 알림', /RWP02/.test(f.note) && !/RM103/.test(f.note.split('10%')[1]), f.note);
    eq('날짜 칸이 1월 12일로 저장된 12월 1일 파일 → 12-01', (await read(refBook('2026-01-12', R), 'Báo cáo ép lõi 01.12.2026.xlsx'))[0].date, '2026-12-01');
    eq('글자 날짜 17/12/2026', (await read(refBook(null, R, '17/12/2026'), 'x.xlsx'))[0].date, '2026-12-17');
    eq('파일 이름과 그냥 다르면 칸의 날짜 그대로 (화면이 알림)', (await read(refBook('2026-12-16', R), 'Báo cáo ép lõi 17.12.2026.xlsx'))[0].date, '2026-12-16');
    eq('날짜 판단', await ev(() => [ERP.xl.foremanDate('2026-01-12', null, '2026-12-02').date, ERP.xl.foremanDate('2026-12-01', '2026-12-01', '2026-12-02').date, ERP.xl.foremanDate(null, '2026-12-03', '2026-12-04').date, ERP.xl.foremanDate(null, null, '2026-12-04').date, ERP.xl.foremanDate('2026-11-12', null, '2026-11-13').date]), ['2026-12-01', '2026-12-01', '2026-12-03', '', '2026-11-12']);
  });

  const DAY = [['Mini Assy', 1, 'BM01033', 'Violet', 'V2', 10000, 2, 9.1, 11.1, 10.12, 10.12, null, 40500], ['Mini Assy', 3, 'BM01050', 'White', 'V2', 6000, null, 21.11, 16.12, 16.12, 16.12, null, 40500], null, ['Regular Assy', 1, 'BR1010', 'Pink', 'V2', 5000, null, 20.11, 11.11, 16.12, 15.12, null, 5000], ['Click pencil Assy M/C', 1, 'CPCL003A', 'Orange', "Click Ass'Y", 1000, 5, 5.8, 7.12, 10.12, 15.12, 4.9, 3000], ['Click pencil Assy M/C', 1, 'CPCL003', 'Orange', 'Click', 2000, 1, 6.8, 7.12, 10.12, 14.12, 4.3, 3000]].map(r => r || []);
  const NIGHT = [['Mini Assy', 3, 'BM01050', 'White', 'V2', 15000, 5, 21.11, 16.12, 16.12, 16.12, null, 15000], ['Pencil Assy', 4, 'BP028', 'Blue Violet', 'V2', 42000, 17, 8.12, 15.12, 16.12, 27.11, 7.11, 42000]];
  await sec('3. 조립: 주간 · 야간 시트를 합쳐 전체 수량 · NG (부품 날짜 · Tổng 무시)', async () => {
    const j = await read(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), 'BÁO CÁO LẮP RÁP 17-12-2026.xlsx');
    eq('반영할 작업은 하나', j.filter(x => x.include).map(x => [x.id, x.date]), [['foreman-asm', '2026-12-17']]);
    const r = j.find(x => x.id === 'foreman-asm').rows; const K = ['machine_no', 'code', 'name', 'division', 'ok_qty', 'ok_ea', 'ng_qty', 'shift'];
    eq('줄', r.map(x => pickK(x, K)), [['1', 'BM01033', 'Violet', 'Mini', 10000, 10000, 2, 'D'], ['3', 'BM01050', 'White', 'Mini', 21000, 21000, 5, 'D'], ['1', 'BR1010', 'Pink', 'Dial', 5000, 5000, 0, 'D'], ['1', 'CPCL003', 'Orange', 'Click pencil', 3000, 3000, 6, 'D'], ['4', 'BP028', 'Blue Violet', 'Pencil', 42000, 42000, 17, 'D']]);
    eq('주간 · 야간 모두 NG 를 적으면 한 줄', (await read(asmBook('2026-12-17', [DAY[0]], '2026-12-17', [['Mini Assy', 1, 'BM01033', 'Violet', 'V2', 500, 3]]), 'a.xlsx')).find(x => x.id === 'foreman-asm').rows.map(x => [x.ok_qty, x.ng_qty]), [[10500, 5]]);
    await put(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), 'a.xlsx'); await put(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), 'a.xlsx');
    eq('반영: 야간이 주간을 지우지 않고, 두 번 올려도 그대로', [(await log('2026-12-17', 'ASM')).length, (await log('2026-12-17', 'ASM')).reduce((a, x) => a + x.ok_qty, 0)], [5, 81000]);
    const d = (await read(asmBook('2026-12-17', DAY, '2026-12-16', NIGHT), 'a.xlsx')).filter(x => x.id === 'foreman-asm');
    eq('두 시트의 날짜가 다르면 알리고 기다림', d.map(x => [x.date, x.include, /⚠/.test(x.note)]), [['2026-12-17', false, true], ['2026-12-16', false, true]]);
    eq('빈 NG 칸은 0, 읽지 못한 글만 두 시트를 합쳐 한 번 알림', (await read(asmBook('2026-12-17', DAY, '2026-12-17', [NIGHT[0], ['Pencil Assy', 4, 'BP028', 'Blue Violet', 'V2', 1, '?'], ['Pencil Assy', 5, 'BP028', 'Blue Violet', 'V2', 1, '-']]), 'a.xlsx')).find(x => x.id === 'foreman-asm').note, 'NG 칸을 읽지 못한 줄 1개');
    eq('화면에서 날짜를 고쳐 같은 날이 되면 반영 때 합침', await ev((b) => { const j = ERP.xl.analyze(XLSX.read(b, { type: 'base64', cellNF: true }), { file: 'a.xlsx' }).filter(x => x.id === 'foreman-asm'); j[1].rows.forEach(r => { r.date = '2026-12-17'; }); ERP.xl.joinAsm(j); return ERP.xl.joinAsm(j).map(x => [x.rows.length, x.rows.reduce((a, r) => a + r.ok_qty, 0)]); }, XLSX.write(asmBook('2026-12-17', DAY, '2026-12-16', NIGHT), { type: 'base64', bookType: 'xlsx' })), [[5, 81000]]);
    eq('야간 시트가 비면 주간만', (await read(asmBook('2026-12-17', DAY, '2026-12-16', []), 'a.xlsx')).filter(x => x.id === 'foreman-asm').map(x => [x.date, x.include, x.rows.length]), [['2026-12-17', true, 4]]);
  });

  await sec('4. 반장 파일 우선 (사용자 답): 그날 이력을 바꾸고, 나중에 올린 생산관리 파일이 덮지 않음', async () => {
    const H = (date, process, code, q) => ({ date, process, shift: 'D', source: 'history', code, ok_qty: q, ok_ea: q, ng_qty: 0 });
    await setLog([H('2026-12-17', 'PCK', 'OLD', 1), H('2026-12-16', 'PCK', 'KEEP', 2), H('2026-12-17', 'ASM', 'BM01033', 9), { date: '2026-12-17', process: 'PCK', shift: 'N', source: 'daily-report', code: 'OLD2', ok_qty: 3 }]);
    await put(pckBook('2026-12-17', [P1]), 'BÁO CÁO ĐG 17-12-2026.xlsx');
    eq('그날 포장은 반장 줄만', (await log('2026-12-17', 'PCK')).map(r => [r.source, r.code]), [['foreman', '52-0001-A-001']]);
    eq('다른 날 · 다른 공정은 그대로', [(await log('2026-12-16', 'PCK')).length, (await log('2026-12-17', 'ASM')).length], [1, 1]);
    const res = await ev((rows) => ERP.xl.apply({ table: 'prod_log', mode: 'range', proc: 'PCK', rows }), [H('2026-12-16', 'PCK', 'NEW', 5), H('2026-12-17', 'PCK', 'NEW', 6), H('2026-12-18', 'PCK', 'NEW', 7)]);
    eq('생산관리 파일: 반장 날은 건너뜀', [res.added, res.skipped, (await log('2026-12-17', 'PCK')).map(r => r.code), (await log('2026-12-16', 'PCK')).map(r => r.code), (await log('2026-12-17', 'PCK'))[0].ng_qty], [2, 1, ['52-0001-A-001'], ['NEW'], 24]);
    for (const m of ['skip', 'replace']) await ev((o) => ERP.xl.apply({ table: 'prod_log', mode: 'range', overlapMode: o.m, rows: [{ date: '2026-12-17', process: 'PCK', shift: 'D', source: 'daily-report', code: 'TPL', ok_qty: 1 }] }), { m });
    eq('예전 모양 일보도 덮거나 더하지 않음', (await log('2026-12-17', 'PCK')).map(r => r.code), ['52-0001-A-001']);
  });

  await sec('4-1. 같은 날짜를 수량만 고쳐 다시 올리면 바뀜 (1.18.1, 사용자 2026-12-23) · 두 PC 가 따로 올려도 하나만', async () => {
    await setLog([]); const q = async (d) => (await log(d || '2026-12-17', 'PCK')).map(r => [r.code, r.ok_qty]); const P1b = P1.slice(); P1b[7] = 1100;
    await put(pckBook('2026-12-17', [P1, P2]), 'a.xlsx'); await put(pckBook('2026-12-17', [P1b, P2]), 'a (2).xlsx');
    eq('수량을 고친 파일 → 고친 수량만', await q(), [['52-0001-A-001', 1100], ['52-0002-A-001', 300]]);
    await put(pckBook('2026-12-17', [P1b]), 'b.xlsx'); eq('뺀 줄은 없어짐', await q(), [['52-0001-A-001', 1100]]);
    await put(pckBook('2026-12-18', [P1]), 'c.xlsx'); eq('다른 날은 그대로 · 따로', [await q(), await q('2026-12-18')], [[['52-0001-A-001', 1100]], [['52-0001-A-001', 1000]]]);
    const r = await ev((bs) => { const DB = ERP.db, sig = DB._sigOf, cl = (x) => JSON.parse(JSON.stringify(x)); const up = (b, start) => { DB.replace('prod_log', cl(start)); ERP.xl.analyze(XLSX.read(b, { type: 'base64', cellNF: true }), { file: 'x.xlsx' }).filter(j => j.include).forEach(j => ERP.xl.apply(j)); return cl(DB.rows('prod_log')); };
      const start = [{ _id: 'h1', date: '2026-12-17', process: 'PCK', source: 'history', code: 'H', ok_qty: 1 }, { _id: 'm1', date: '2026-12-17', process: 'PCK', source: 'manual', code: 'HAND', ok_qty: 2 }]; const base = () => new Map(start.map(x => [x._id, sig(x)]));
      const real = Date.now; let t = real(); Date.now = () => t; const one = up(bs[0], start); t += 60000; const two = up(bs[1], start); t -= 3600000; const late = up(bs[0], two); Date.now = real;
      const f = (x) => x.map(y => [y.code, y.ok_qty]).sort(); const mg = (b, l, m) => DB._merge3(b, cl(l), cl(m)).rows;
      const hist = [{ _id: 'n1', date: '2026-12-17', process: 'PCK', source: 'history', code: 'NEW', ok_qty: 9 }, { _id: 'n2', date: '2026-12-19', process: 'PCK', source: 'history', code: 'NEW', ok_qty: 9 }];
      const edited = cl(one); edited.find(x => x.source === 'foreman').remark = '메모'; const moved = cl(one).filter(x => x.source === 'foreman').map(x => Object.assign(x, { date: '2026-12-20' }));
      const noUp = [{ _id: 'o1', date: '2026-12-17', process: 'PCK', source: 'foreman', workplace: two[1].workplace, code: 'OLD', ok_qty: 5 }];
      const out = { raw: one.concat(two).filter(x => x.source === 'foreman').length, ab: f(mg(base(), one, two)), ba: f(mg(base(), two, one)), late: f(late), lateWins: f(mg(base(), late, two)),
        hist: f(mg(base(), one, start.concat(hist))), histBack: f(mg(base(), start.concat(hist), one)), keepBase: f(mg(base(), one, one.concat(start[0]))), edited: f(mg(new Map(one.map(x => [x._id, sig(x)])), edited, two)), moved: f(mg(new Map(), moved, two.filter(x => x.source === 'foreman'))), noUp: f(mg(new Map(), noUp, two.filter(x => x.source === 'foreman'))) };
      DB.replace('prod_log', []); return out; }, [P1, P1b].map(p => XLSX.write(pckBook('2026-12-17', [p]), { type: 'base64', bookType: 'xlsx' })));
    const H = ['HAND', 2], N = ['52-0001-A-001', 1100], O = ['52-0001-A-001', 1000];
    eq('두 PC 가 따로 올림: 어느 쪽에서 합쳐도 나중 것만, 손으로 넣은 줄은 그대로', [r.raw, r.ab, r.ba], [2, [N, H], [N, H]]);
    eq('시계가 1시간 늦은 PC 도 본 뒤에 올리면 그것이 나중', [r.late, r.lateWins], [[O, H], [O, H]]);
    eq('생산관리 파일을 다른 PC 가 같은 때 올림: 그날은 반장만, 다른 날 이력은 그대로', [r.hist, r.histBack], [[O, H, ['NEW', 9]], [O, H, ['NEW', 9]]]);
    eq('한 PC 가 예전 줄에 메모, 다른 PC 가 다시 올림 → 두 번 남지 않음', r.edited, [N, H]);
    eq('날짜를 손으로 옮긴 줄 · 표시가 없는 예전 줄은 지우지 않음', [r.moved.length, r.noUp.length], [2, 2]);
    const u = await ev(() => { const G = ERP.merge, sig = ERP.db._sigOf, cl = (x) => JSON.parse(JSON.stringify(x)); const mk = (id, t, p, box, q) => { const r = { _id: id, date: '2026-12-17', process: p, source: 'foreman', workplace: 'A', machine: p === 'PCK' ? 'PK' : 'WR', ok_qty: q || 1 }; return Object.assign(r, { _up: G.upStamp([], t)(r, box) }); };
      const T0 = 1.8e12, base = (a) => new Map(a.map(x => [x._id, sig(x)])), ids = (m) => m.rows.map(r => r._id).sort(); const o1 = mk('o1', T0, 'WRP'), o2 = Object.assign({}, o1, { _id: 'o2' }), n1 = mk('n1', T0 + 9, 'WRP'), n2 = Object.assign({}, n1, { _id: 'n2' });
      const back = G.restamp([n1, n2], cl([o1, o2])); const h = { _id: 'h', source: 'history', date: '2026-12-18', process: 'WRP', workplace: 'B' };
      return [ids(G.merge3(base([n1, n2]), back, [Object.assign({}, n1, { remark: '메모' }), n2])), ids(G.merge3(new Map(), [mk('w1', T0, 'WRP'), mk('pk', T0, 'PCK')], [mk('w2', T0 + 5, 'WRP', true)])), ids(G.merge3(new Map(), [mk('w1', T0 + 5, 'WRP'), mk('pk', T0 + 5, 'PCK')], [mk('w2', T0, 'WRP', true)])), ids(G.merge3(new Map(), [Object.assign({}, o1, { date: '2026-12-18' })], [h]))]; });
    eq('되돌린 일보가 남음 (다른 PC 가 메모를 고쳤어도) · 다른 PC 의 박스 포장도 0 으로 · 나중에 올린 박스는 남음 · 손으로 옮긴 줄은 이력을 지우지 않음', u, [['o1', 'o2'], ['w2'], ['pk', 'w1'], ['h', 'o1']]);
    await put(pckBook('2026-12-17', [P1]), 'a.xlsx'); eq('작업장 이름이 다르면 알림', await ev(() => { const x = ERP.db.rows('prod_log')[0]; return [ERP.xl.foremanOther([x]).length, ERP.xl.foremanOther([Object.assign({}, x, { workplace: 'Khác' })])[0] === x.workplace]; }), [0, true]);
  });

  await sec('4-2. 종이 권취: WR = 권취 (양품 = 생산수량 − NG) · PK = 박스 포장 (CT · set · ea)', async () => {
    const wbk = (date, wr, pk) => book([['Sheet1', XLSX.utils.aoa_to_sheet([['BOSUNG VINA'], ['BÁO CÁO SẢN XUẤT HÀNG NGÀY'], ['Bộ phận/Section: Quấn giấy'], ['1. 작업장명 \r\n Tên công đoạn', null, null, '  Paper wrapped pencils  \r\nQuấn giấy bọc bút chì', null, '2. 생산일자   Ngày sản xuất', date],
      ['MC', 'MC No.', 'Color code', 'Color name', 'PO No.', "Product Q'ty", "NG Q'ty", 'DAY/NIGHT'], ['Tên thiết bị', 'Mã thiết bị', 'Mã màu', 'Tên màu', 'Số PO', 'Sản lượng (ea)', 'Hàng lỗi', 'Ca']].concat(wr, [[null, null, null, 0], [], ['MC', 'MC No.', 'Product Code', 'Products Color', 'PO No.', 'PO Qty (CT)', 'Packed Qty\r\n(CT)', 'Product Qty'], [' Tên thiết bị', 'Mã thiết bị', 'Mã hàng', 'Sản phẩm', 'Số PO', 'Số lượng PO(CT)', 'Số lượng đã đóng', 'Sản lượng (CT)', 'Sản lượng (set)', 'Sản lượng (ea)']], pk, [[null, null, null, 0, null, null, null, null, 0, 0]]))], ['Sheet3', XLSX.utils.aoa_to_sheet([['AAA', 'AAA - CARTON', '[Nguyên vật liệu phụ]']])]]);
    const WR = [['WR', 1, 'PC001', 'White', 'EX1-3', 4500, 210, ' D'], ['WR', 1, 'PC001', 'White', 'EX1-3', 4300, 250, ' N'], ['WR', 9, 'P012', 'Black', 'EX1-3', 5400, 300, ' N'], ['WR', 5, 'pc016', 'Gray', 'EX1-3', 5000, null, ' N'], ['WR', 6, 'PC001', 'White', 'EX1-3', 5000, 5000, ' N']];
    const PK = [['PK', 1, 'EXBK', 'EX - BLACK', 'EX1-3', 36, 0, 36, 5184, 62208], ['PK', 1, 'EXRD', 'EX - RED', 'EX1-3', 3, 0, 3, 'BULK', 6840]];
    await ev(() => { ERP.db.replace('items', ['PC001', 'PC012', 'PC016', 'EXBK', 'EXRD'].map(c => ({ code: c, name: c, unit: /^EX/.test(c) ? 'CT' : 'PCS', stage: /^EX/.test(c) ? 'FG' : 'WIP' }))); ERP.db.replace('code_map', [{ kind: 'daily', proc: 'WRP', src: 'Black', item: 'PC012' }]); });
    const j = (await read(wbk('17-12-2026', WR, PK), 'Báo cáo Quấn giấy17-12-2026.xlsx')).filter(x => x.include);
    eq('작업 둘 (권취 · 박스 포장)', j.map(x => [x.id, x.date, x.rows[0].process]), [['foreman-wrp', '2026-12-17', 'WRP'], ['foreman-wrp', '2026-12-17', 'PCK']]);
    eq('권취 줄', j[0].rows.map(x => pickK(x, ['machine_no', 'code', 'item', 'name', 'po_no', 'plan_qty', 'ok_qty', 'ng_qty', 'division', 'shift'])), [['1', 'PC001', null, 'White', 'EX1-3', 4500, 4290, 210, 'Glass', 'D'], ['1', 'PC001', null, 'White', 'EX1-3', 4300, 4050, 250, 'Glass', 'D'], ['9', 'P012', 'PC012', 'Black', 'EX1-3', 5400, 5100, 300, 'Glass', 'D'], ['5', 'PC016', null, 'Gray', 'EX1-3', 5000, 5000, null, 'Glass', 'D'], ['6', 'PC001', null, 'White', 'EX1-3', 5000, 0, 5000, 'Glass', 'D']]);
    ok('안내: 색 이름으로 연결 · 큰 NG', /P012 → PC012/.test(j[0].note) && /5,000 \/ 5,000/.test(j[0].note), j[0].note);
    { const keep = await ev(() => JSON.parse(JSON.stringify(ERP.db.rows('prod_log')))); await setLog([]); const n = async () => [(await log('2026-12-17', 'WRP')).length > 0, (await log('2026-12-17', 'PCK')).map(r => r.code).sort()];
      await put(pckBook('2026-12-17', [P1]), 'p.xlsx'); await put(wbk('17-12-2026', WR, PK), 'w.xlsx'); const a = await n(); await put(wbk('17-12-2026', WR, PK.map(x => x.slice(0, 5).concat([0, 0, 0, 0, 0]))), 'w.xlsx'); const b = await n();
      eq('박스 포장을 0 으로 고쳐 다시 올리면 예전 박스 포장이 없어짐 · 포장 일보는 그대로 (1.18.1)', [a, b], [[true, ['52-0001-A-001', 'EXBK', 'EXRD']], [true, ['52-0001-A-001']]]);
      await put(wbk('17-12-2026', WR, PK), 'w.xlsx'); await put(wbk('17-12-2026', WR, PK.map(x => x.slice(0, 5).concat([0, 0, null, 5184, null]))), 'w.xlsx'); eq('박스 줄을 읽지 못한 것이면 예전 박스 포장을 지우지 않음', (await n())[1], ['52-0001-A-001', 'EXBK', 'EXRD']); await setLog(keep); }
    ok('품목에 없는 코드를 알림 (조립)', /BM01033/.test((await read(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), 'a.xlsx')).find(x => x.id === 'foreman-asm').note));
    eq('박스 포장 줄 (BULK 는 set 없이)', j[1].rows.map(x => pickK(x, ['code', 'po_no', 'ok_ct', 'ok_qty', 'ok_ea', 'ng_qty'])), [['EXBK', 'EX1-3', 36, 5184, 62208, null], ['EXRD', 'EX1-3', 3, 0, 6840, null]]);
    eq('못 읽는 날짜 (01-12026) 는 파일 이름에서', (await read(wbk('01-12026', WR, PK), 'Báo cáo Quấn giấy01-12-2026.xlsx'))[0].date, '2026-12-01');
    const H = (code, div) => ({ date: '2026-12-17', process: 'PCK', shift: 'D', source: 'history', code, division: div, ok_qty: 1 });
    await setLog([H('MINI', 'Mini'), H('GL', 'Glass')]); await put(wbk('17-12-2026', WR, PK), 'w.xlsx');
    eq('박스 포장은 그날의 다른 포장 이력을 지우지 않음', (await log('2026-12-17', 'PCK')).map(r => r.code), ['MINI', 'EXBK', 'EXRD']);
    await put(pckBook('2026-12-17', [P1]), 'p.xlsx'); eq('포장 일보도 박스 포장을 지우지 않음', (await log('2026-12-17', 'PCK')).map(r => r.code), ['EXBK', 'EXRD', '52-0001-A-001']);
    eq('불량률 = NG ÷ 생산수량', await ev(() => { const x = ERP.defect.pick(ERP.db.rows('prod_log').filter(r => r.process === 'WRP'), 'WRP'); return [x.list.reduce((a, y) => a + y.bad, 0), x.list.reduce((a, y) => a + y.base, 0), x.skip]; }), [5760, 19200, 1]);
    eq('같은 날짜의 다른 파일 둘은 알림', await ev((bs) => { const js = bs.map((b, i) => ERP.xl.analyze(XLSX.read(b, { type: 'base64', cellNF: true }), { file: 'f' + i }).filter(x => x.include).map(x => Object.assign(x, { file: 'f' + i }))).flat(); return [ERP.xl.foremanClash(js).length, ERP.xl.foremanClash(js.slice(0, 2)).length, ERP.xl.foremanPrev(js[0].rows).n]; }, [XLSX.write(wbk('17-12-2026', WR, PK), { type: 'base64', bookType: 'xlsx' }), XLSX.write(wbk('17-12-2026', [WR[0]], []), { type: 'base64', bookType: 'xlsx' })]), [1, 0, 5]);
    await setLog([{ date: '2026-12-17', process: 'PCK', shift: 'D', source: 'template', code: 'T', ok_qty: 1 }]); await ev((b) => ERP.xl.analyze(XLSX.read(b, { type: 'base64', cellNF: true }), { file: 'p.xlsx' }).filter(x => x.include).forEach(x => ERP.xl.apply(Object.assign(x, { overlapMode: 'skip' }))), XLSX.write(pckBook('2026-12-17', [P1]), { type: 'base64', bookType: 'xlsx' }));
    const fr = (code, div) => ({ date: '2026-12-20', process: 'PCK', shift: 'D', source: 'foreman', code, division: div, ok_qty: 1 });
    for (const x of [fr('G', 'Glass'), fr('M', 'Mini')]) await ev((r) => ERP.xl.apply({ table: 'prod_log', mode: 'range', rows: [r] }), x);
    await setLog([]); for (const x of [fr('G', 'Glass'), Object.assign(fr('K', 'Glass'), { machine: 'PK' })]) await ev((r) => ERP.xl.apply({ table: 'prod_log', mode: 'range', rows: [r] }), x);
    eq('포장 일보에 Glass 수주가 있어도 박스 포장과 서로 지우지 않음', (await log('2026-12-20', 'PCK')).map(r => r.code), ['G', 'K']); await setLog([]);
    for (const x of [Object.assign(fr('G', 'Glass'), { machine: 'PK' }), fr('M', 'Mini')]) await ev((r) => ERP.xl.apply({ table: 'prod_log', mode: 'range', rows: [r] }), x);
    { const wb = asmBook('2026-12-17', [DAY[0], DAY[1]], '2026-12-17', []); let n = 0; Object.values(wb.Sheets).forEach(ws => Object.keys(ws).forEach(a => { if (ws[a].v === 2 && !n) { n = 1; ws[a] = { t: 'e', v: 23, w: '#REF!' }; } })); const g = (await read(wb, 'a.xlsx')).find(x => x.id === 'foreman-asm'); eq('NG 수식이 깨진 줄은 0 이 아니라 못 읽음 · 빈칸은 0', [n, g.rows.map(r => (r.ng_qty === undefined ? null : r.ng_qty)), /NG 칸을 읽지 못한 줄 1개/.test(g.note)], [1, [null, 0], true]); }
    const askB = await ev((b) => { const real = ERP.fmt.today; ERP.fmt.today = () => '2026-12-22'; const j = ERP.xl.analyze(XLSX.read(b, { type: 'base64', cellNF: true }), { file: 'report.xlsx' })[0]; ERP.fmt.today = real; return [j.date, j.include, /확인하고 체크/.test(j.note)]; }, XLSX.write(pckBook('2026-03-12', [P1]), { type: 'base64', bookType: 'xlsx' }));
    eq('파일 이름에 날짜가 없고 일 · 월이 바뀐 듯하면 체크를 끄고 묻기', askB, ['2026-12-03', false, true]);
    eq('작업장 칸이 비어도 두 포장은 서로 지우지 않음', (await log('2026-12-20', 'PCK')).map(r => r.code), ['G', 'M']);
    await setLog([Object.assign(fr('G', 'Glass')), Object.assign(fr('H', 'Mini'), { source: 'history' })]); await ev((r) => ERP.xl.apply({ table: 'prod_log', mode: 'range', overlapMode: 'replace', rows: [r] }), Object.assign(fr('T', 'Glass'), { source: 'template' }));
    eq('건너뛸 양식 줄 때문에 다른 이력을 지우지 않음', (await log('2026-12-20', 'PCK')).map(r => r.code), ['G', 'H']);
    eq('이름이 같은 다른 조립 파일은 합치지 않고 알림', await ev((b) => { const one = () => ERP.xl.analyze(XLSX.read(b, { type: 'base64', cellNF: true }), { file: 'a.xlsx' }).filter(x => x.id === 'foreman-asm').map(x => Object.assign(x, { file: 'a.xlsx' })); const js = ERP.xl.joinAsm(one().concat(one())); return [js.length, ERP.xl.foremanClash(js).length]; }, XLSX.write(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), { type: 'base64', bookType: 'xlsx' })), [2, 1]);
    await setLog([{ date: '2026-12-17', process: 'PCK', shift: 'D', source: 'template', code: 'T', ok_qty: 1 }]); await put(pckBook('2026-12-17', [P1]), 'p.xlsx');
    eq('반장 일보는 언제나 예전 줄을 바꿈', (await log('2026-12-17', 'PCK')).map(r => r.source), ['foreman']); await ev(() => ERP.db.replace('items', []));
  });

  await sec('5. 불량률 계산: 불량 ÷ (양품 + 불량), 기록 없는 줄은 빼고 셈', async () => {
    const r = await ev(() => { const f = (rows, p) => { const x = ERP.defect.pick(rows, p); const s = x.list.reduce((a, y) => ({ bad: a.bad + y.bad, base: a.base + y.base }), { bad: 0, base: 0 }); return [s.bad, s.base, x.skip, ERP.defect.rate(s)]; }; const F = { date: '2026-12-17', source: 'foreman' };
      return [f([Object.assign({ ok_qty: 100, ok_ea: 2376, ng_qty: 24 }, F), Object.assign({ ok_qty: 100, ok_ea: 1200 }, F), Object.assign({ ok_qty: 100, ok_ea: 0, ng_qty: 5 }, F)], 'PCK'), f([Object.assign({ weight_kg: 97, loss_kg: 2 }, F), Object.assign({ weight_kg: 0, loss_kg: 1 }, F), Object.assign({ loss_kg: 9 }, F)], 'REF'), f([{ date: '2026-12-01', source: 'history', ok_qty: 100, ok_ea: 100, ng_qty: 0 }], 'ASM'), f([], 'ASM')]; });
    eq('포장 · 리필 로스 · 불량을 안 적은 이력 · 빈 달', r, [[24, 2400, 2, 0.01], [3, 100, 1, 0.03], [0, 0, 1, null], [0, 0, 0, null]]);
  });

  await sec('6. 화면: 불량률 관리 탭 · 목표 · 업로드 화면 · 베트남어 · 휴대폰 폭', async () => {
    await put(refBook('2026-12-17', [['Mini', 1, 'RM103', 'Scarlet', 'Mini V2', 1, 1, 97000, 44000, 3000, 'D']]), 'x.xlsx'); await put(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), 'a.xlsx');
    await ev(() => { ERP.state.pdef = { month: '2026-12', proc: 'PCK', by: 'code' }; ERP.goto('production'); ERP.render(); }); await settle();
    await ev(() => Array.from(document.querySelectorAll('main .tab')).find(x => /불량률 관리/.test(x.innerText)).click()); await A.waitForSelector('.pdef table'); await settle();
    const txt = () => ev(() => document.querySelector('.pdef').innerText);
    ok('포장: 품번 · 리테일 번호 · 불량률 0.1%', /52-0001-A-001/.test(await txt()) && /5200010201/.test(await txt()) && /0\.1%/.test(await txt()), await txt());
    await A.selectOption('.pdef [data-f=proc]', 'REF'); await settle(); ok('리필: 로스율 3%', /로스율/.test(await txt()) && /3%/.test(await txt()), await txt());
    await A.fill('.pdef [data-f=target]', '2'); await A.press('.pdef [data-f=target]', 'Tab'); await settle();
    eq('목표 2% 를 넘은 칸은 빨강 · 공정마다 저장', await ev(() => [Array.from(document.querySelectorAll('.pdef [data-t=daily] td.num')).filter(x => x.style.color).length > 0, ERP.db.setting('defectTarget')]), [true, { REF: 2 }]);
    await ev(() => { ERP.setLang('vi'); ERP.render(); }); await settle(); ok('베트남어에 한글 없음', !/[가-힣]/.test(await txt()), (await txt()).match(/.{0,20}[가-힣]+/g));
    await A.setViewportSize({ width: 390, height: 800 }); await settle(); ok('휴대폰 폭에서 넘치지 않음', await ev(() => document.documentElement.scrollWidth <= window.innerWidth + 1)); await A.setViewportSize({ width: 1480, height: 920 });
    await ev(() => { ERP.setLang('ko'); ERP.state.imp = { jobs: [] }; ERP.state.dataTab = 'import'; ERP.goto('data'); ERP.render(); }); await settle();
    const f = path.join(dataDir, 'BÁO CÁO LẮP RÁP 17-12-2026.xlsx'); XLSX.writeFile(asmBook('2026-12-17', DAY, '2026-12-17', NIGHT), f);
    await A.setInputFiles('.drop input[type=file]', [f]); await A.waitForFunction(() => ERP.state.imp.jobs.length >= 1, null, { timeout: 60000 }); await settle();
    ok('업로드 화면: 반장 일보로 보임', /반장 일보/.test(await ev(() => document.querySelector('main').innerText)));
    const n0 = (await log('2026-12-17', 'ASM')).length; await A.click('text=선택 항목 모두 반영'); await A.waitForTimeout(600); eq('버튼으로 반영해도 같은 줄 수', (await log('2026-12-17', 'ASM')).length, n0);
    // 사출 (사용자 "c열 종류 d열 품명 n 열 수량을 적용한다 … 종류 품명 색상명을 너가 판단해서 코드를 붙여넣어서" · "pp gpps hdpe 사용량도")
    const inj = await ev(async () => { const DB = ERP.db, keepI = DB.rows('items').slice(), keepL = DB.rows('prod_log').slice(); const it = (code, name, erp) => ERP.inv.classify({ code, name, erp_code: erp, unit: 'PCS', src: 'test' });
      DB.replace('items', keepI.concat([it('TNP1', 'RED ORANGE [Nose cone]', 'WIP02-PEN-NCONE-TNP1'), it('TNP2', 'LIGHT BROWN [Nose cone]', 'WIP02-PEN-NCONE-TNP2'), it('TBR7', 'SKY BLUE', 'WIP01-REG-BRR-TBR7'), it('TSP', 'F.YELLOW', 'WIP04-PEN-SP-TSP'), it('TBP', 'BARREL PENCIL', 'WIP01-PEN-BRR-TBP'), it('TBPG', 'Graphite Pencil - Barrel', 'WIP01-PEN-BRR-TBPG'),
        it('TC1', 'Sky Blue', 'WIP01-CPC-BRR-TC1'), it('TC2', 'SKY BLUE [1-1]', 'WIP01-CPC-BRR-TC2'), it('TMH', 'MINI HOLDER', 'WIP03-MINI-HD-TMH')]));
      const X = XLSX, H = ['호기', null, '종류품명', '품명', '색상명', '가동시간', '캐비티', '캐비티2', '톤수', 'CT', '중량(kg)', '사출시간', 'Shot수', '수량', '수리현황', '중량수량'];
      const r = (no, sh, div, part, col, kg, qty) => [no, sh, div, part, col, 11, 48, 47, 'A', 30, kg, 45, 100, qty, null, qty - 7.3]; const D = '“';
      const M = [[46371, null, null, null, null, '사 출 생 산 현 황'], [], [], H, r(1, 'D', 'Pencil', 'Nose cone', 'RED ORANG', 8, 1000), r(1, 'N', D, D, 'L.T BROWN', 9, 2000), [null, null, D, D, null, null, 48, 47, D, D, null, D, null, 0, null, 0],
        r(2, 'D', 'regular', 'Barrel', 'SKY BLUE(BIC)', 10, 3000), r(3, 'D', 'Pencil', 'Spoon', 'YELLOW', 11, 4000), r(4, 'D', 'Pencil', 'Barrel', 'PP', 12, 5000), r(5, 'N', 'CLICKPencil', 'Barrel', 'SKY BLUE', 13, 6000), r(6, 'D', 'Mini', 'holder', 'HDPE', 14, 7000), r(6, 'N', D, D, D, '15', 8000),
        [null, null, null, null, null, null, null, null, null, null, null, null, null, 36000, null, 1]];
      const wb = X.utils.book_new(), ws = X.utils.aoa_to_sheet(M); ws.A1.z = 'mm/dd/yyyy'; X.utils.book_append_sheet(wb, ws, '12- 15'); const j = ERP.xl.analyze(X.read(X.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellNF: true }), { file: '2026.12.15.xlsx' })[0];
      ERP.xl.apply(j); const raw = ERP.calc.rawUse()['2026-12-15'];
      // 생산관리 파일의 injection 탭: “ 줄도 부품 · 원료를 앎, 반장 일보가 있는 날은 덮지 않음
      const HH = ['Date', 'Machine No.', 'Division', 'product classification', '가동시간', '캐비티', '톤수', 'CT', '중량(kg)', 'Shot수', '수량', '원료', '원료 사용량(kg)']; const h1 = (d, div, part, q, raw0, kg) => [d, '7', div, part, 11, 60, 'F', 20, kg, 9, q, raw0, kg];
      const wb2 = X.utils.book_new(); X.utils.book_append_sheet(wb2, X.utils.aoa_to_sheet([HH, h1('2026-12-15', 'Mini', 'Spoon', 1, 'GPPS', 1), h1('2026-12-16', 'Mini', 'Spoon', 100, 'GPPS', 5), h1('2026-12-16', D, D, 200, null, 6), h1('2026-12-17', D, D, 50, null, 7), h1('2026-12-17', D, D, 51, null, 8)]), 'INJECTION');
      const k = ERP.xl.analyze(X.read(X.write(wb2, { type: 'array', bookType: 'xlsx' }), { type: 'array' }), { file: 'p.xlsx' }).find(x => x.id === 'h-inj'); const res = k && ERP.xl.apply(k);
      const pick2 = [['CASE', 'Pencil(25)', 'VIOLET '], ['CASE', 'Pencil(25)', 'RED'], ['Barrel', 'CLICKPencil', 'SKY BLUE 파스텔'], ['Barrel', 'CLICKPencil', 'SKY BLUE 네온'], ['Barrel', 'CLICKPencil', 'Classic SKY BLUE'], ['Barrel', 'Dial', 'GREEEN']]; DB.replace('items', DB.rows('items').concat([it('04-1421-0-900', 'PURPLE PLASTIC CASE', 'SM-PCASE-CPC-04-1421-0-900'), it('CPBNO5T', 'SKY BLUE', 'WIP01-CPC-BRR-CPBNO5T'), it('CPBCL7T', 'SKY BLUE [1]', 'WIP01-CPC-BRR-CPBCL7T'), it('BRG1', 'GREENN', 'WIP01-REG-BRR-BRG1'), it('XXG1', 'GREYEN', 'WIP01-REG-BRR-XXG1')])); const amb = pick2.map(a => { const m = ERP.inv.injItem(...a); return m.item ? m.item.code : m.why; });
      const sw = X.utils.aoa_to_sheet([[46034]].concat(M.slice(1))); sw.A1.z = 'mm/dd/yyyy'; const wb3 = X.utils.book_new(); X.utils.book_append_sheet(wb3, sw, 's'); const j3 = ERP.xl.analyze(X.read(X.write(wb3, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellNF: true }), { file: '01-12-2026.xlsx' })[0];
      const M4 = M.map(x => x.slice()); M4[4][13] = null; const wb4 = X.utils.book_new(), s4 = X.utils.aoa_to_sheet(M4); s4.A1.z = 'mm/dd/yyyy'; X.utils.book_append_sheet(wb4, s4, 's'); const j4 = ERP.xl.analyze(X.read(X.write(wb4, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellNF: true }), { file: '2026.12.15.xlsx' })[0];
      const OLD = ['Date', 'Machine No.', 'product classification', 'Part', 'Hours', 'Cavity', 'Cavity 2', 'Machine', 'CT', 'Weight', 'Inj time', 'Shots', 'Qty', null, null, null, null, null, 'Raw', 'Raw kg']; const o1 = (div, part, q, raw0) => ['2026-12-16', 3, div, part, 8, 64, 64, 'S', 26, 5, 18, 4, q, null, null, null, null, null, raw0, 5]; const wb5 = X.utils.book_new(); X.utils.book_append_sheet(wb5, X.utils.aoa_to_sheet([OLD, o1('Mini', 'Spoon', 10, 'GPPS'), o1(D, D, 20, null)]), 'old'); const j5 = ERP.xl.analyze(X.read(X.write(wb5, { type: 'array', bookType: 'xlsx' }), { type: 'array' }), {}).find(x => x.id === 'h-inj');
      const out = { noQty: [j4.include, j4.rows[0].ok_qty, /수량 칸을 읽지 못한 호기.*1/.test(j4.note)], old: j5.rows.map(o => [o.division, o.part, o.raw_material]), amb, swap: [j3.date, j3.rows[0].date], id: j.id, rows: j.rows.map(o => [o.machine_no, o.shift, o.part, o.code || '', o.ok_qty, o.raw_material, o.raw_kg]), raw, note: j.note, src: Array.from(new Set(j.rows.map(o => o.source))), hist: k && k.rows.map(o => [o.date, o.division || '', o.part || '', o.ok_qty, o.raw_material || '']), skipped: res && res.skipped, day15: ERP.db.rows('prod_log').filter(o => o.date === '2026-12-15' && o.process === 'INJ').length };
      DB.replace('items', keepI); DB.replace('prod_log', keepL); await DB.flush(); return out; });
    eq('사출: 수량 칸 · 위와 같음 표시 · 색 → 코드 (꼬리말 · 줄임말 · 한 글자 오타, 헷갈리면 비움) · 부품별 원료', [inj.id, inj.src, inj.rows], ['foreman-inj', ['foreman'], [['1', 'D', 'Nose cone', 'TNP1', 1000, 'PP', 8], ['1', 'N', 'Nose cone', 'TNP2', 2000, 'PP', 9], ['2', 'D', 'Barrel', 'TBR7', 3000, 'PP', 10], ['3', 'D', 'Spoon', '', 4000, 'PS', 11],
      ['4', 'D', 'Barrel', 'TBP', 5000, 'PP', 12], ['5', 'N', 'Barrel', '', 6000, 'PP', 13], ['6', 'D', 'Holder', 'TMH', 7000, 'HDPE', 14], ['6', 'N', 'Holder', 'TMH', 8000, 'HDPE', 15]]]);
    eq('사출: 클릭펜슬 네온 · 클래식을 적으면 구분, 오타 후보가 둘이면 비움 · 일 · 월이 바뀐 날짜 바로잡기', [inj.amb, inj.swap], [['04-1421-0-900', 'none', 'none', 'CPBNO5T', 'CPBCL7T', 'many'], ['2026-12-01', '2026-12-01']]);
    eq('사출: 수량 칸이 비면 중량수량으로 짐작하지 않고 체크를 끔 · 예전 injection 양식의 위와 같음 줄', [inj.noQty, inj.old], [[false, 0, true], [['Mini', 'Spoon', 'GPPS'], ['Mini', 'Spoon', 'PS']]]);
    eq('사출: 원료별 하루 사용량 (kg)', inj.raw, { PP: 52, PS: 11, HDPE: 29 });
    ok('사출: 오타로 맞춘 줄 · 못 맞춘 줄을 알림', /RED ORANG → RED ORANGE/.test(inj.note) && /3호기 Spoon/.test(inj.note) && /TC1 · TC2/.test(inj.note), inj.note);
    eq('생산관리 파일 injection 탭: 위와 같음 줄도 부품 · 원료 (날짜가 바뀌면 이어받지 않음) · 반장 날은 그대로', [inj.hist, inj.skipped, inj.day15], [[['2026-12-15', 'Mini', 'Spoon', 1, 'GPPS'], ['2026-12-16', 'Mini', 'Spoon', 100, 'GPPS'], ['2026-12-16', 'Mini', 'Spoon', 200, 'PS'], ['2026-12-17', '', '', 50, ''], ['2026-12-17', '', '', 51, '']], 1, 8]);
    const up = async (wb, name) => { await ev(() => { ERP.state.imp = { jobs: [] }; ERP.state.dataTab = 'import'; ERP.goto('data'); ERP.render(); }); await settle(); const p = path.join(dataDir, name); XLSX.writeFile(wb, p); await A.setInputFiles('.drop input[type=file]', [p]); await A.waitForFunction(() => ERP.state.imp.jobs.length >= 1, null, { timeout: 60000 }); await settle(); };
    const nd = pckBook('2026-12-17', [P1]); delete nd.Sheets['Báo cáo hàng ngày'].I4; await up(nd, 'nodate.xlsx'); const all = await ev(() => ERP.db.rows('prod_log').length);
    await A.click('main table.tbl tbody input[type=checkbox]'); await A.click('text=선택 항목 모두 반영'); await A.waitForTimeout(500); eq('날짜가 없으면 반영하지 않음', await ev(() => ERP.db.rows('prod_log').length), all);
    await up(pckBook('2026-12-18', [P1]), 'fix.xlsx'); await A.fill('main table.tbl tbody td input[type=date]:not([title])', '2026-12-15'); await A.press('main table.tbl tbody td input[type=date]:not([title])', 'Tab'); await settle(); await A.click('text=선택 항목 모두 반영'); await A.waitForTimeout(600);
    eq('고친 날짜가 업로드 이력에도', await ev(() => { const u = ERP.db.rows('uploads').slice(-1)[0]; return [u.date, /12-15/.test(u.note), ERP.db.rows('prod_log').filter(r => r.date === '2026-12-15').length]; }), ['2026-12-15', true, 1]);
    eq('화면 오류 없음', errors, []);
  });

  await browser.close(); await S.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* 지우기 실패는 무시 */ }
  console.log('\n' + (fail ? '실패 ' + fail + '개 / ' : '') + '통과 ' + pass + '개');
  if (fail) { console.log(failures.map(x => ' - ' + x).join('\n')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
