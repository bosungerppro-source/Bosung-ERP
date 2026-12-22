'use strict';
/* Lightweight local ERP server: static files + JSON table store + Google relay.
   No external dependencies (Node >= 18). Used by Electron and by `npm run server`.
   9차(v1.4.0): 표마다 버전(다른 PC 와 저장 충돌 → 409) · 설정 항목별 저장 · Host/Origin 검사 · 사내망 PIN · 매일 자동 백업
   18차(v1.13.0): 여러 PC 자료 공유 — 구글 드라이브 (cloudsync.js) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const vm = require('vm');
const cloudsync = require('./cloudsync.js');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json; charset=utf-8', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

function safeName(n) { return /^[a-z0-9_]{1,40}$/i.test(n) ? n : null; }
/** local date (the factory's day, not UTC) */
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

function createStore(dataDir) {
  const tdir = path.join(dataDir, 'tables');
  const bdir = path.join(dataDir, 'backup');
  fs.mkdirSync(tdir, { recursive: true });
  fs.mkdirSync(bdir, { recursive: true });
  const metaFile = path.join(dataDir, 'meta.json');
  const verFile = path.join(dataDir, 'versions.json');
  function atomicWrite(file, data) {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  }
  // 1.13.4: 하루 백업 · 14일 정리는 그날 처음 한 번만 확인한다 (예전에는 저장할 때마다 백업 폴더를 훑음)
  let backupDay = null, prunedDay = null; const backedUp = new Set();
  function backupOnce(name) {
    // keep one copy of each table per day (first write of the day), 14 days retained
    const day = today(); if (backupDay !== day) { backupDay = day; backedUp.clear(); }
    if (backedUp.has(name)) return;
    const src = path.join(tdir, name + '.json');
    if (!fs.existsSync(src)) return;
    const d = path.join(bdir, day);
    fs.mkdirSync(d, { recursive: true });
    const dst = path.join(d, name + '.json');
    if (!fs.existsSync(dst)) fs.copyFileSync(src, dst);
    backedUp.add(name);
  }
  function prune() {
    const day = today(); if (prunedDay === day) return; prunedDay = day;
    try {
      const days = fs.readdirSync(bdir).filter(x => /^\d{4}-\d\d-\d\d$/.test(x)).sort();
      while (days.length > 14) fs.rmSync(path.join(bdir, days.shift()), { recursive: true, force: true });
    } catch (e) { /* ignore */ }
  }
  // 표마다 · 설정의 저장 번호. 화면은 마지막으로 받은 번호를 함께 보내고, 그 사이 다른 PC 가 저장했으면 409 로 알려 준다
  let vers = { t: {}, meta: 0 };
  try { vers = Object.assign(vers, JSON.parse(fs.readFileSync(verFile, 'utf8'))); vers.t = vers.t || {}; } catch (e) { /* first run */ }
  const saveVers = () => atomicWrite(verFile, JSON.stringify(vers));
  const readMeta = () => { try { return JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch (e) { return {}; } };
  return {
    dir: dataDir,
    readAll() {
      const tables = {};
      for (const f of fs.readdirSync(tdir)) {
        if (!f.endsWith('.json')) continue;
        try { tables[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(tdir, f), 'utf8')); } catch (e) { console.error('bad table', f, e.message); }
      }
      return { tables, meta: readMeta(), versions: Object.assign({}, vers.t), metaVer: vers.meta || 0 };
    },
    readTable(name) { try { return JSON.parse(fs.readFileSync(path.join(tdir, name + '.json'), 'utf8')); } catch (e) { return []; } },
    readMeta,
    ver: (name) => vers.t[name] || 0,
    versions: () => ({ t: Object.assign({}, vers.t), meta: vers.meta || 0 }),
    writeTable(name, rows) {
      backupOnce(name);
      atomicWrite(path.join(tdir, name + '.json'), JSON.stringify(rows));
      prune();
      vers.t[name] = (vers.t[name] || 0) + 1; saveVers(); return vers.t[name];
    },
    writeMeta(meta) { atomicWrite(metaFile, JSON.stringify(meta)); vers.meta = (vers.meta || 0) + 1; saveVers(); return vers.meta; },
  };
}

/** 사내망 PIN: ERP 가 실행 중인 PC(loopback)는 그대로 쓰고, 다른 PC 브라우저는 PIN 을 한 번 넣어 세션(쿠키)을 받는다 */
function createAuth(dataDir) {
  const file = path.join(dataDir, 'lan.json'); const sessions = new Map(); const fails = new Map();
  const cfg = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
  const hashPin = (pin, salt) => crypto.pbkdf2Sync(String(pin), salt, 120000, 32, 'sha256').toString('hex');
  const DAY = 86400000;
  return {
    hasPin: () => !!cfg().hash,
    setPin(pin) {
      sessions.clear();
      if (!pin) { try { fs.unlinkSync(file); } catch (e) { /* none */ } return; }
      const salt = crypto.randomBytes(16).toString('hex');
      fs.writeFileSync(file, JSON.stringify({ salt, hash: hashPin(pin, salt), at: new Date().toISOString() }), { mode: 0o600 });
    },
    /** returns {token} · {wait: seconds} · {bad: true} · {nopin: true} */
    login(ip, pin) {
      const c = cfg(); if (!c.hash) return { nopin: true };
      const f = fails.get(ip) || { n: 0, until: 0 }; const now = Date.now();
      if (f.until > now) return { wait: Math.ceil((f.until - now) / 1000) };
      const ok = crypto.timingSafeEqual(Buffer.from(hashPin(pin, c.salt), 'hex'), Buffer.from(c.hash, 'hex'));
      if (!ok) { f.n++; if (f.n >= 5) { f.until = now + 60000 * Math.min(10, f.n - 4); } fails.set(ip, f); return { bad: true }; }
      fails.delete(ip); const token = crypto.randomBytes(24).toString('hex'); sessions.set(token, now + 7 * DAY); return { token };
    },
    valid(token) { const e = token && sessions.get(token); if (!e) return false; if (e < Date.now()) { sessions.delete(token); return false; } return true; },
    logout(token) { sessions.delete(token); },
  };
}

/** 사용자가 고른 폴더 만들기 (mkdir -p). Node 의 recursive 는 이상한 경로(예: 쓸 수 없는 특수 폴더)에서 끝없이 돌 수 있어 한 단계씩 만든다 */
function mkdirp(dir) {
  const parts = []; let d = path.resolve(dir);
  for (let i = 0; i < 64 && !fs.existsSync(d); i++) { parts.unshift(d); const up = path.dirname(d); if (up === d) break; d = up; }
  for (const p of parts) { try { fs.mkdirSync(p); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
}

/** 18차(1.13.2): 구글 시트에 쓸 표 이름 · 머리글 = 화면과 같은 한국어 (app/js/schema.js 의 ERP.TABLES 를 읽음). {표: {title, ord, cols: [{k, h, t}]}} */
function loadLayouts(appDir) {
  try {
    const win = { ERP: {} }; const ctx = { window: win, L: (ko) => ko, console };
    vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(appDir, 'js', 'schema.js'), 'utf8'), ctx, { filename: 'schema.js' });
    const T = win.ERP.TABLES || {}; const out = {};
    Object.keys(T).forEach((n, i) => { out[n] = { title: String(T[n].ko || n), ord: i, cols: (T[n].cols || []).map(c => ({ k: c.k, h: String(c.ko || c.k), t: c.t || '' })) }; });
    return out;
  } catch (e) { console.error('layouts', e.message); return {}; }
}

/** Apps Script 웹 앱 주소만 (구글 중계 · 드라이브 백업). 시험은 opts.googleHosts 로 바꾼다 */
const GOOGLE_HOSTS = /(^|\.)script\.google\.com$|(^|\.)googleusercontent\.com$/;
const googleUrlOk = (url, re) => { try { const u = new URL(url); return re ? re.test(u.hostname) : (u.protocol === 'https:' && GOOGLE_HOSTS.test(u.hostname)); } catch (e) { return false; } };
/** 1.13.3: 구글 웹 앱 주소 · 비밀 키는 ERP 가 실행 중인 PC 에서만 바꾸고, 키는 사내망의 다른 PC 브라우저에 보내지 않는다 (AI 키와 같음).
    다른 PC 브라우저의 구글 요청(gproxy)은 서버가 키를 넣어, 연결된 웹 앱 주소로만 보낸다 */
const OWNER_META = ['gUrl', 'gToken'], SECRET_META = ['gToken'];
const metaFor = (m, loop) => { const o = Object.assign({}, m); delete o.adminLock; if (!loop) SECRET_META.forEach(k => { delete o[k]; }); return o; };
/** 1.18.0 관리자 잠금: 설정 adminLock {salt, hash} 은 PC 끼리 공유되고, 이 PC 가 관리자인지는 <data>/admin.json (비밀번호를 넣은 PC 에만) — hash 가 같아야 관리자.
    사내망의 다른 PC 브라우저는 언제나 잠김. adminLock 은 화면에 보내지 않고 /api/admin 으로만 바꾼다 */
function createAdmin(dataDir, store) {
  const file = path.join(dataDir, 'admin.json'); let fails = 0, until = 0;
  const lockOf = (m) => { const a = m && m.adminLock; return a && typeof a.salt === 'string' && typeof a.hash === 'string' && a.hash ? a : null; };
  const mine = () => { try { return String(JSON.parse(fs.readFileSync(file, 'utf8')).hash || ''); } catch (e) { return ''; } };
  const hashPw = (pw, salt) => crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 32).toString('hex');
  const keep = (hash) => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ hash, at: new Date().toISOString() })); fs.renameSync(tmp, file); };
  const okFor = (lock) => !lockOf({ adminLock: lock }) || mine() === lock.hash;
  const cur = () => lockOf(store.readMeta());
  const locked = (loop) => { const a = cur(); return !!a && !(loop && mine() === a.hash); };
  const put = (lock) => { const m = store.readMeta(); if (lock) m.adminLock = lock; else delete m.adminLock; store.writeMeta(m); };
  return { okFor, locked, status: (loop) => ({ set: !!cur(), locked: locked(loop), local: loop }),
    set(pw) { if (String(pw || '').length < 6) return 'SHORT'; const salt = crypto.randomBytes(16).toString('hex'), hash = hashPw(pw, salt); keep(hash); put({ salt, hash, at: new Date().toISOString() }); return ''; },
    unlock(pw) { const a = cur(); if (!a) return 'NO_LOCK'; const now = Date.now(); if (until > now) return { wait: Math.ceil((until - now) / 1000) };
      let good = false; try { good = crypto.timingSafeEqual(Buffer.from(hashPw(pw, a.salt), 'hex'), Buffer.from(a.hash, 'hex')); } catch (e) { good = false; }
      if (!good) { if (++fails >= 5) { fails = 0; until = now + 60000; } return 'BAD_PW'; }
      fails = 0; keep(a.hash); return ''; },
    lock() { try { fs.unlinkSync(file); } catch (e) { /* 없음 */ } }, clear() { put(null); try { fs.unlinkSync(file); } catch (e) { /* 없음 */ } } };
}
/** 화면에 그대로 보이는 서버 오류 글 = 한국어 / 베트남어 (화면 글자 규칙과 같음, 1.13.4) */
const ONLY_HERE = 'ERP 가 실행 중인 PC 에서만 됩니다 / Chỉ làm được trên máy đang chạy ERP.';

/** 매일 자동 백업: 지정한 폴더(USB · NAS · 구글 드라이브 동기화 폴더)에 전체 JSON + (선택) 구글 드라이브에 압축본 */
function createBackup(dataDir, store, googleHosts, doFetch) {
  const file = path.join(dataDir, 'backup.json');
  const cfg = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
  const save = (c) => fs.writeFileSync(file, JSON.stringify(c, null, 1));
  const keepOf = (c) => Math.max(3, Math.min(365, Number(c.keep) || 30));
  let running = null;
  async function runNow() {
    const c = cfg(); const day = today(); const at = new Date().toISOString(); const errs = []; const res = { at };
    const all = store.readAll();
    const json = JSON.stringify({ app: 'colorpencil-erp', version: 1, created: at, meta: all.meta, tables: all.tables });
    const name = 'ERP_backup_' + day + '.json'; res.size = Buffer.byteLength(json);
    if (c.dir) {
      try {
        mkdirp(c.dir); const tmp = path.join(c.dir, name + '.tmp');
        fs.writeFileSync(tmp, json); fs.renameSync(tmp, path.join(c.dir, name)); res.file = path.join(c.dir, name);
        const files = fs.readdirSync(c.dir).filter(f => /^ERP_backup_\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
        while (files.length > keepOf(c)) fs.rmSync(path.join(c.dir, files.shift()), { force: true });
      } catch (e) { errs.push('folder: ' + e.message); }
    }
    if (c.google) {
      const g = all.meta || {};
      if (!g.gUrl) errs.push('google: Apps Script URL 없음 / chưa có URL');
      else if (!googleUrlOk(g.gUrl, googleHosts)) errs.push('google: Apps Script 주소가 아닙니다 / không phải URL Apps Script');
      else {
        try {
          const b64 = zlib.gzipSync(json).toString('base64');
          const r = await doFetch(g.gUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: AbortSignal.timeout(180000),
            body: JSON.stringify({ token: g.gToken, action: 'backup', name: name + '.gz', b64, keep: keepOf(c) }) });
          const j = await r.json().catch(() => ({}));
          if (j.ok) res.drive = j.url || j.name;
          else errs.push('google: ' + (j.error === 'unknown action' ? 'Apps Script 가 옛 판입니다 — google/Code.gs 3판을 다시 배포하세요 / Hãy triển khai lại Code.gs bản 3' : (j.error || ('HTTP ' + r.status))));
        } catch (e) { errs.push('google: ' + e.message); }
      }
    }
    const n = cfg(); n.lastTry = at; if (!errs.length) n.lastOk = at; n.lastFile = res.file || n.lastFile || null; if (res.drive) n.lastDrive = res.drive; n.lastError = errs.join(' · ') || null; n.lastSize = res.size; save(n);
    return Object.assign(res, { error: n.lastError });
  }
  return {
    cfg,
    set(o) {
      const c = cfg();
      if (o.dir !== undefined) c.dir = String(o.dir || '').trim() || null;
      if (c.dir && !path.isAbsolute(c.dir)) throw new Error('폴더 전체 경로를 넣으세요 (예: E:\\ERP백업) / Nhập đường dẫn đầy đủ');
      if (o.keep !== undefined) c.keep = keepOf({ keep: o.keep });
      if (o.google !== undefined) c.google = !!o.google;
      if (c.dir) { mkdirp(c.dir); const t = path.join(c.dir, '.erp_write_test'); fs.writeFileSync(t, 'ok'); fs.rmSync(t, { force: true }); }   // 쓸 수 있는 폴더인지 바로 확인
      save(c); return c;
    },
    run() { if (!running) running = runNow().finally(() => { running = null; }); return running; },
    /** 스케줄러: 오늘 성공한 백업이 없고, 마지막 시도가 30분 넘게 지났으면 실행 */
    due() { const c = cfg(); if (!c.dir && !c.google) return false; if (c.lastOk && c.lastOk.slice(0, 10) === today()) return false; return !c.lastTry || Date.now() - Date.parse(c.lastTry) > 30 * 60000; },
  };
}

/** 21차 (1.16.0): 작업지시서 자동 반영 — 이 PC 의 작업지시서 정리 파일. 경로 · 켜기 · 기록은 PC 마다 (<data>/wo.json, 구글 공유 안 함).
    서버는 파일을 읽어 주고 (바뀜 = 수정 시각 · 크기, 내용 지문 = sha256), 반영 전 수주 표를 백업하고 (<data>/backup/wo, 30개), 기록 (20개, 되돌리기용) 만 한다.
    엑셀 읽기 · 수주 반영은 화면 (app/js/woauto.js) 이 엑셀 업로드와 같은 규칙으로 한다 */
function createWatch(dataDir, opts) {
  const file = path.join(dataDir, 'wo.json'); const bdir = path.join(dataDir, 'backup', 'wo');
  const cfg = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
  const save = (c) => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(c)); fs.renameSync(tmp, file); };
  const stat = (f) => { try { const s = fs.statSync(f); if (!s.isFile()) return { exists: false }; const m = Math.round(s.mtimeMs); return { exists: true, mtimeMs: m, size: s.size, sig: m + ':' + s.size }; } catch (e) { return { exists: false }; } };
  const brief = (h) => (h ? { at: h.at, sig: h.sig, hash: h.hash, name: h.name, result: h.result || null, undone: h.undone || null, checked: h.checked || null } : null);
  const fail = (code, msg) => { const e = new Error(msg); e.code = code; return e; };
  const stamp = () => { const d = new Date(); const p2 = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + '_' + String(d.getMilliseconds()).padStart(3, '0'); };
  let claim = null;
  const W = {
    status() {
      const c = cfg(); const s = c.file ? stat(c.file) : { exists: false };
      return Object.assign({ on: !!c.on, file: c.file || '', name: c.file ? path.basename(c.file) : '', last: brief(c.last), error: c.error || null,
        history: (c.history || []).slice(-10).reverse().map(brief), picker: !!opts.pickFile }, s);
    },
    lastKeys() { const c = cfg(); return (c.last && c.last.keys) || null; },
    set(o) {
      const c = cfg();
      if (o.file !== undefined) {
        const f = String(o.file || '').trim().replace(/^"(.*)"$/, '$1');   // 탐색기의 '경로로 복사' 는 따옴표가 붙는다
        if (f) {
          if (!path.isAbsolute(f)) throw fail(400, '파일 전체 경로를 넣으세요 (예: D:\\업무\\작업지시서 정리.xlsx) / Nhập đường dẫn đầy đủ của file');
          if (!/\.(xlsx|xlsm|xls)$/i.test(f)) throw fail(400, '엑셀 파일 (.xlsx · .xlsm · .xls) 만 됩니다 / Chỉ nhận file Excel');
          if (!stat(f).exists) throw fail(400, '파일이 없습니다 / Không tìm thấy file: ' + f);
        }
        if (f !== (c.file || '')) { c.file = f || null; delete c.last; delete c.error; }   // 다른 파일 → 첫 반영은 다시 미리보기 + 확인
      }
      if (o.on !== undefined) c.on = !!o.on;
      if (c.on && !c.file) throw fail(400, '먼저 파일을 고르세요 / Hãy chọn file trước');
      save(c); return W.status();
    },
    /** 파일 내용 — 읽는 사이에 바뀌면 (엑셀이 저장 중) 409 */
    read() {
      const c = cfg(); if (!c.file) throw fail(400, '작업지시서 파일을 고르지 않았습니다 / Chưa chọn file');
      const s1 = stat(c.file); if (!s1.exists) throw fail(404, '파일이 없습니다 / Không tìm thấy file: ' + c.file);
      let buf; try { buf = fs.readFileSync(c.file); } catch (e) { throw fail(409, '파일을 읽을 수 없습니다 (저장 중?) / Không đọc được file: ' + e.message); }
      const s2 = stat(c.file);
      if (s1.sig !== s2.sig || buf.length !== s2.size) throw fail(409, '파일을 저장하는 중입니다 / File đang được lưu');
      return { buf, sig: s2.sig, hash: crypto.createHash('sha256').update(buf).digest('hex'), name: path.basename(c.file) };
    },
    /** 반영 시작: 한 번에 하나 (3분) · 지금 수주 표를 백업 */
    claim(sig) {
      const now = Date.now(); if (claim && now - claim.at < 180000) return null;
      let backup = null; const src = path.join(dataDir, 'tables', 'po.json');
      if (fs.existsSync(src)) {
        fs.mkdirSync(bdir, { recursive: true }); backup = path.join(bdir, stamp() + '_po.json'); fs.copyFileSync(src, backup);
        const old = fs.readdirSync(bdir).filter(f => /_po\.json$/.test(f)).sort(); while (old.length > 30) fs.rmSync(path.join(bdir, old.shift()), { force: true });
      }
      claim = { sig: String(sig || ''), at: now, backup }; return { ok: true, backup };
    },
    /** 반영 끝 (same = 내용이 같아 반영 안 함): 마지막 · 기록 (바뀐 것이 있을 때만) */
    done(b) {
      const c = cfg(); const at = new Date().toISOString();
      if (b.same && c.last) { c.last.sig = String(b.sig || ''); c.last.checked = at; }
      else {
        const h = { at, sig: String(b.sig || ''), hash: String(b.hash || ''), name: c.file ? path.basename(c.file) : '', result: b.result || null, backup: (claim && claim.backup) || null };
        c.last = Object.assign({}, h, { keys: Array.isArray(b.keys) ? b.keys : null });
        const r = b.result || {}; if (r.added || r.changed) c.history = (c.history || []).concat([Object.assign({}, h, { log: b.log || null })]).slice(-20);
      }
      delete c.error; claim = null; save(c); return { ok: true, at };
    },
    fail(msg) { const c = cfg(); c.error = { at: new Date().toISOString(), msg: String(msg || '').slice(0, 500) }; claim = null; save(c); return { ok: true }; },
    entry(at) { return (cfg().history || []).find(x => x.at === at) || null; },
    undone(at) { const c = cfg(); const x = (c.history || []).find(y => y.at === at); if (!x) return null; x.undone = new Date().toISOString(); save(c); return brief(x); },
    pick() { return opts.pickFile ? opts.pickFile(cfg().file || '') : null; },
  };
  return W;
}

// ---- AI 중계 (9차): 정해진 필드만 넘기고 모델 · 길이는 서버 설정으로 — 다른 PC 브라우저가 비싼 모델이나 서버 도구(웹 검색 등)를 쓰지 못하게 ----
const AI_MAX_TOKENS = 16000, AI_DAILY_DEFAULT = 400, AI_MODEL = 'claude-sonnet-5-5';
// 안전 정책으로 거절되면 Anthropic 이 알맞은 다른 모델로 다시 답하는 fallbacks: "default" (Claude API, 베타 헤더 필요)
const AI_FALLBACK_MODELS = /^claude-(sonnet-5-5|opus-5-5|opus-5|fable-5-1|fable-5)$/, AI_FALLBACK_BETA = 'server-side-fallback-2026-07-01';
function aiBody(b, model) {
  if (!b || !Array.isArray(b.messages) || !b.messages.length) return { error: 'messages required' };
  const out = { model, max_tokens: Math.min(AI_MAX_TOKENS, Math.max(1, Math.floor(Number(b.max_tokens) || AI_MAX_TOKENS))), messages: b.messages };
  if (typeof b.system === 'string') out.system = b.system;
  else if (Array.isArray(b.system)) {
    if (!b.system.every(x => x && x.type === 'text' && typeof x.text === 'string')) return { error: 'system: text blocks only' };
    out.system = b.system.map(x => (x.cache_control ? { type: 'text', text: x.text, cache_control: { type: 'ephemeral' } } : { type: 'text', text: x.text }));
  }
  if (b.tools !== undefined) {
    if (!Array.isArray(b.tools) || b.tools.length > 32) return { error: 'tools: array (max 32)' };
    for (const t of b.tools) if (!t || typeof t.name !== 'string' || !t.input_schema || typeof t.input_schema !== 'object' || (t.type !== undefined && t.type !== 'custom')) return { error: 'only custom tools are allowed: ' + String((t && (t.type || t.name)) || '?') };
    out.tools = b.tools.map(t => { const x = { name: t.name, input_schema: t.input_schema }; if (typeof t.description === 'string') x.description = t.description; if (t.strict === true) x.strict = true; return x; });
  }
  if (b.tool_choice && ['auto', 'none'].includes(b.tool_choice.type)) out.tool_choice = { type: b.tool_choice.type };
  if (b.output_config && ['low', 'medium', 'high'].includes(b.output_config.effort)) out.output_config = { effort: b.output_config.effort };
  if (b.cache_control) out.cache_control = { type: 'ephemeral' };
  if (b.fallbacks === 'default' && AI_FALLBACK_MODELS.test(model)) out.fallbacks = 'default';
  if (b.thinking && b.thinking.type === 'adaptive') out.thinking = { type: 'adaptive' };
  return { body: out };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function lanAddresses(port) {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const k of Object.keys(ifs)) for (const i of ifs[k]) if (i.family === 'IPv4' && !i.internal) out.push('http://' + i.address + ':' + port);
  return out;
}
/** 이 PC 를 가리키는 이름들 (Host 검사): 127.0.0.1 · localhost · 이 PC 의 IP · 컴퓨터 이름 */
function hostNames() {
  const set = new Set(['127.0.0.1', 'localhost', '[::1]']);
  const ifs = os.networkInterfaces();
  for (const k of Object.keys(ifs)) for (const i of ifs[k]) set.add(i.family === 'IPv6' ? '[' + i.address.toLowerCase() + ']' : i.address);
  const hn = String(os.hostname() || '').toLowerCase(); if (hn) { set.add(hn); set.add(hn.split('.')[0]); set.add(hn.split('.')[0] + '.local'); }
  return set;
}
const isLoop = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const cookieOf = (req, k) => { const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + k + '=([^;]+)')); return m ? m[1] : null; };

function start(opts) {
  opts = opts || {};
  const appDir = path.resolve(opts.appDir || path.join(__dirname, 'app'));
  const dataDir = opts.dataDir || process.env.ERP_DATA || path.join(__dirname, 'data');
  const host = opts.host || process.env.ERP_HOST || '127.0.0.1';
  let port = Number(opts.port || process.env.ERP_PORT || 3210);
  // 바깥 요청(Anthropic · 구글): 설치형은 Electron 의 net.fetch (회사 프록시 · 인증서를 따름), 그 밖에는 Node fetch
  const doFetch = (u, init) => (opts.fetch || global.fetch)(u, init);
  // 이 PC 이름 · IP 말고 다른 이름으로 들어와야 하면 (회사 DNS 이름 등): ERP_ALLOW_HOSTS=erp.bosung.local,erp2
  const extraHosts = String(opts.allowHosts || process.env.ERP_ALLOW_HOSTS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const store = createStore(dataDir);
  const auth = createAuth(dataDir), admin = createAdmin(dataDir, store);
  const backup = createBackup(dataDir, store, opts.googleHosts, doFetch);
  const pcName = opts.pcName || os.hostname();   // 이 PC 이름 (구글 공유 · 작업지시서 자동 반영을 맡은 PC)
  const wo = createWatch(dataDir, opts);   // 21차: 작업지시서 자동 반영
  const up = opts.update || null;   // 15차: electron/updater.js (설치형에서만)
  // 18차: 여러 PC 자료 공유 (구글 드라이브). 켜져 있으면 30초마다 · 이 PC 에서 저장한 뒤 3초에 구글과 맞춘다
  const layouts = loadLayouts(appDir);   // 구글 시트 탭 이름 · 머리글 (1.13.2)
  const cloud = cloudsync.create({ dataDir, store, adminOk: admin.okFor, fetch: doFetch, urlOk: (u) => googleUrlOk(u, opts.googleHosts), codeFile: path.join(__dirname, 'google', 'Code.gs'),
    every: opts.cloudEvery, poke: opts.cloudPoke, log: opts.cloudLog, layout: (n) => layouts[n] || null, pc: pcName,
    sheet: opts.cloudSheet, sheetLag: opts.cloudSheetLag, sheetRetry: opts.cloudSheetRetry });

  /** 다른 웹사이트(DNS rebinding · 다른 출처의 요청)는 막는다: Host 는 이 PC 이름, Origin 이 있으면 같은 곳, 쓰기 요청은 JSON 만 */
  function guard(req, isApi) {
    const names = hostNames(); extraHosts.forEach(x => names.add(x));
    const hm = String(req.headers.host || '').toLowerCase().match(/^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/);
    if (!hm || !names.has(hm[1]) || (hm[2] && Number(hm[2]) !== port)) return 'bad host';
    const origin = req.headers.origin;
    if (origin !== undefined) {
      let o; try { o = new URL(origin); } catch (e) { return 'bad origin'; }
      if (o.protocol !== 'http:' || !names.has(o.hostname.toLowerCase().replace(/^([^[].*:.*)$/, '[$1]')) || Number(o.port || 80) !== port) return 'bad origin';
    }
    if (isApi && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return 'json only';
    return null;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      const p = decodeURIComponent(u.pathname);
      const bad = guard(req, p.startsWith('/api/'));
      if (bad) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: bad })); }
      if (p.startsWith('/api/')) return await api(req, res, p, u);
      const file = path.normalize(path.join(appDir, p === '/' ? 'index.html' : p));
      if (file !== appDir && !file.startsWith(appDir + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
  });

  async function api(req, res, p, u) {
    const send = (code, obj, hdr) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, hdr || {})); res.end(JSON.stringify(obj)); };
    const loop = isLoop(req); const token = cookieOf(req, 'erp_s'); const authed = loop || auth.valid(token);
    // ---- 로그인 (사내망 PIN) ----
    if (p === '/api/ping') return send(200, { ok: true, mode: 'server', version: 2, auth: authed, hasPin: auth.hasPin(), loopback: loop, locked: admin.locked(loop) });
    if (p === '/api/login' && req.method === 'POST') {
      const b = JSON.parse(await readBody(req, 1e4) || '{}'); const r = auth.login(req.socket.remoteAddress, String(b.pin || ''));
      if (r.token) return send(200, { ok: true }, { 'Set-Cookie': 'erp_s=' + r.token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800' });
      return send(r.wait ? 429 : 401, { error: r.nopin ? 'NO_PIN' : r.wait ? 'WAIT' : 'BAD_PIN', wait: r.wait || 0 });
    }
    if (p === '/api/logout' && req.method === 'POST') { auth.logout(token); return send(200, { ok: true }, { 'Set-Cookie': 'erp_s=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }); }
    if (!authed) return send(401, { error: 'LOGIN', hasPin: auth.hasPin() });

    if (p === '/api/info') return send(200, { dataDir: store.dir, port, host, lan: lanAddresses(port), lanOn: host !== '127.0.0.1' && host !== 'localhost', platform: process.platform, hasPin: auth.hasPin(), loopback: loop });
    if (p === '/api/db' && req.method === 'GET') { const all = store.readAll(); all.meta = metaFor(all.meta, loop); return send(200, all); }
    if (p === '/api/versions' && req.method === 'GET') return send(200, Object.assign(store.versions(), { cloud: cloud.brief(), locked: admin.locked(loop) }));
    if (p === '/api/meta' && req.method === 'GET') return send(200, { meta: metaFor(store.readMeta(), loop), ver: store.versions().meta });
    // 설정: 바뀐 항목만 합친다 (다른 PC 가 바꾼 다른 항목은 그대로). 구글 주소 · 키는 ERP 가 실행 중인 PC 에서만 (1.13.3)
    if (p === '/api/meta' && req.method === 'PATCH') {
      const b = JSON.parse(await readBody(req, 5e6)); const m = store.readMeta(); const own = loop && !admin.locked(loop), mine = (k) => k !== 'adminLock' && (own || !OWNER_META.includes(k));
      Object.keys(b.set || {}).forEach(k => { if (mine(k)) m[k] = b.set[k]; }); (b.del || []).forEach(k => { if (mine(k)) delete m[k]; });
      const ver = store.writeMeta(m); cloud.poke(); return send(200, { ok: true, ver, meta: metaFor(m, loop) });
    }
    if (p === '/api/meta' && req.method === 'PUT') {   // 옛 화면(1.3.0 이전)용: 설정 전체
      const m = JSON.parse(await readBody(req, 5e6));
      { const cur = store.readMeta(); (loop && !admin.locked(loop) ? ['adminLock'] : OWNER_META.concat('adminLock')).forEach(k => { if (cur[k] === undefined) delete m[k]; else m[k] = cur[k]; }); }
      const ver = store.writeMeta(m); cloud.poke(); return send(200, { ok: true, ver });
    }
    let m = p.match(/^\/api\/t\/([A-Za-z0-9_]+)$/);
    if (m && req.method === 'GET') { const name = safeName(m[1]); if (!name) return send(400, { error: 'bad name' }); return send(200, { rows: store.readTable(name), ver: store.ver(name) }); }
    if (m && req.method === 'PUT') {
      const name = safeName(m[1]); if (!name) return send(400, { error: 'bad name' });
      const rows = JSON.parse(await readBody(req, 300e6));
      if (!Array.isArray(rows)) return send(400, { error: 'rows must be array' });
      // 화면이 받은 뒤 다른 PC 가 먼저 저장했으면 덮어쓰지 않고 지금 서버 자료를 돌려준다 → 화면이 행 단위로 합쳐 다시 저장
      const base = req.headers['x-base-ver'];
      if (base !== undefined && Number(base) !== store.ver(name)) return send(409, { error: 'CONFLICT', ver: store.ver(name), rows: store.readTable(name) });
      const ver = store.writeTable(name, rows); cloud.poke();
      return send(200, { ok: true, count: rows.length, ver });
    }
    // ---- 사내망 PIN · 자동 백업 설정 (ERP 가 실행 중인 PC 에서만) ----
    if (p === '/api/lan/pin' && req.method === 'PUT') {
      if (!loop) return send(403, { error: ONLY_HERE });
      const b = JSON.parse(await readBody(req, 1e4)); const pin = String(b.pin || '').trim();
      if (pin && !/^\d{4,12}$/.test(pin)) return send(400, { error: 'PIN 은 숫자 4~12자리입니다 / Mã PIN gồm 4~12 chữ số' });
      auth.setPin(pin); return send(200, { ok: true, hasPin: auth.hasPin() });
    }
    if (p === '/api/backup' && req.method === 'GET') return send(200, backup.cfg());
    if (p === '/api/backup' && req.method === 'PUT') {
      if (!loop) return send(403, { error: ONLY_HERE });
      try { return send(200, backup.set(JSON.parse(await readBody(req, 1e5)))); } catch (e) { return send(400, { error: e.message }); }
    }
    if (p === '/api/backup/run' && req.method === 'POST') return send(200, await backup.run());
    // ---- 18차: 여러 PC 자료 공유 (구글 드라이브). 상태 · 지금 맞추기는 누구나, 연결 확인 · 연결 · 끄기 · 코드는 ERP 가 실행 중인 PC 에서만 ----
    // ---- 관리자 잠금 (1.18.0) ----
    if (p === '/api/admin' && req.method === 'GET') return send(200, admin.status(loop));
    if (p.startsWith('/api/admin/') && req.method === 'POST') {
      if (!loop) return send(403, { error: ONLY_HERE });
      const b = JSON.parse(await readBody(req, 1e4) || '{}'), what = p.slice(11); let r = '';
      if (what !== 'unlock' && admin.locked(loop)) return send(403, { error: 'ADMIN' });
      if (what === 'set') r = admin.set(b.pw); else if (what === 'unlock') r = admin.unlock(b.pw); else if (what === 'lock') admin.lock(); else if (what === 'clear') admin.clear(); else return send(404, { error: 'unknown api' });
      if (r && r.wait) return send(429, { error: 'WAIT', wait: r.wait });
      if (r) return send(400, { error: r });
      cloud.poke(); return send(200, admin.status(loop));
    }
    if (p === '/api/cloud' && req.method === 'GET') return send(200, Object.assign(cloud.status(), { local: loop }));
    if (p === '/api/cloud/sync' && req.method === 'POST') return send(200, Object.assign(await cloud.syncNow(), { local: loop }));
    if (p === '/api/cloud/sheet' && req.method === 'POST') {   // 1.13.2: 구글 시트 다시 쓰기 (모든 표)
      try { await cloud.sheetNow(true); return send(200, Object.assign(cloud.status(), { local: loop })); } catch (e) { return send(e.code ? 400 : 500, { code: e.code || 'ERR', error: e.detail || e.message }); }
    }
    if (p.startsWith('/api/cloud/')) {
      if (!loop) return send(403, { error: ONLY_HERE });
      if (req.method !== 'POST') return send(404, { error: 'unknown api' });
      let b; try { b = JSON.parse(await readBody(req, 1e6) || '{}'); } catch (e) { return send(400, { code: 'BAD_JSON', error: e.message }); }
      try {
        if (p === '/api/cloud/check') return send(200, await cloud.check(b.url, b.token));
        if (p === '/api/cloud/preview') return send(200, await cloud.preview(b.url, b.token, b.nat));
        if (p === '/api/cloud/connect') return send(200, await cloud.connect(b));
        if ((p === '/api/cloud/off' || p === '/api/cloud/code') && admin.locked(loop)) return send(403, { code: 'ADMIN', error: 'ADMIN' });
        if (p === '/api/cloud/off') return send(200, await cloud.off());
        if (p === '/api/cloud/code') return send(200, { ok: true, code: cloud.code(b.token) });
      } catch (e) { return send(e.code ? 400 : 500, { code: e.code || 'ERR', error: e.detail || e.message }); }
      return send(404, { error: 'unknown api' });
    }
    // ---- 15차: 프로그램 자동 업데이트 (설치형 Electron 만 opts.update 가 있음). 보기는 누구나, 확인 · 설치 · 켜고 끄기는 ERP 가 실행 중인 PC 에서만 ----
    if (p === '/api/update' && req.method === 'GET') return send(200, up ? Object.assign(up.status(), { desktop: true, local: loop }) : { desktop: false, local: loop });
    if (p === '/api/update' || p.startsWith('/api/update/')) {
      if (!up) return send(404, { error: 'not desktop' });
      if (!loop) return send(403, { error: ONLY_HERE });
      const out = (s) => send(200, Object.assign(s, { desktop: true, local: true }));
      if (p === '/api/update' && req.method === 'PUT') { const b = JSON.parse(await readBody(req, 1e4) || '{}'); return out(b.auto === undefined ? up.status() : up.setAuto(!!b.auto)); }
      // 확인은 길어도 몇 초만 기다린다 — 받기(설치 파일)는 뒤에서 이어지고 화면은 상태를 다시 묻는다
      if (p === '/api/update/check' && req.method === 'POST') return out(await Promise.race([up.check(), new Promise(r => setTimeout(() => r(up.status()), opts.updateWait || 8000))]));
      if (p === '/api/update/install' && req.method === 'POST') { try { return send(200, await up.installNow()); } catch (e) { return send(400, { error: e.message }); } }
      return send(404, { error: 'unknown api' });
    }
    // ---- 21차: 작업지시서 자동 반영 — 파일 경로가 이 PC 의 것이라 ERP 가 실행 중인 PC 에서만 ----
    if (p === '/api/wo' || p.startsWith('/api/wo/')) {
      if (!loop) return send(403, { error: ONLY_HERE });
      const body = async (lim) => JSON.parse(await readBody(req, lim) || '{}');
      try {
        if (p === '/api/wo' && req.method === 'GET') return send(200, Object.assign(wo.status(), { pc: pcName }, u.searchParams.get('keys') ? { keys: wo.lastKeys() } : {}));
        if (p === '/api/wo' && req.method === 'PUT') return send(200, Object.assign(wo.set(await body(1e5)), { pc: pcName }));
        if (p === '/api/wo/pick' && req.method === 'POST') { if (!opts.pickFile) return send(404, { error: 'not desktop' }); return send(200, { file: (await wo.pick()) || null }); }
        if (p === '/api/wo/file' && req.method === 'GET') {
          const r = wo.read();
          res.writeHead(200, { 'Content-Type': MIME['.xlsx'], 'Cache-Control': 'no-store', 'X-Wo-Sig': r.sig, 'X-Wo-Hash': r.hash, 'X-Wo-Name': encodeURIComponent(r.name) }); return res.end(r.buf);
        }
        if (p === '/api/wo/claim' && req.method === 'POST') { const r = wo.claim((await body(1e4)).sig); return r ? send(200, r) : send(409, { error: '다른 창이 반영하는 중입니다 / Cửa sổ khác đang áp dụng' }); }
        if (p === '/api/wo/done' && req.method === 'POST') return send(200, wo.done(await body(50e6)));
        if (p === '/api/wo/fail' && req.method === 'POST') return send(200, wo.fail((await body(1e5)).error));
        if (p === '/api/wo/entry' && req.method === 'GET') { const x = wo.entry(String(u.searchParams.get('at') || '')); return x ? send(200, x) : send(404, { error: 'not found' }); }
        if (p === '/api/wo/undone' && req.method === 'POST') { const x = wo.undone(String((await body(1e4)).at || '')); return x ? send(200, x) : send(404, { error: 'not found' }); }
      } catch (e) { return send(typeof e.code === 'number' ? e.code : 400, { error: e.message }); }
      return send(404, { error: 'unknown api' });
    }
    // ---- AI assistant: API key is kept in <data>/ai.json and never sent to the browser ----
    const aiFile = path.join(dataDir, 'ai.json'), usageFile = path.join(dataDir, 'ai_usage.json');
    const aiCfg = () => { try { return JSON.parse(fs.readFileSync(aiFile, 'utf8')); } catch (e) { return {}; } };
    const usage = () => { try { return JSON.parse(fs.readFileSync(usageFile, 'utf8')); } catch (e) { return {}; } };
    const limitOf = (c) => (c.dailyLimit === undefined || c.dailyLimit === null ? AI_DAILY_DEFAULT : Math.max(0, Math.floor(Number(c.dailyLimit) || 0)));
    // the key is shown only as its last 4 characters; it can be changed only from the PC that runs the ERP (not from LAN browsers)
    const keyTail = (c) => (c.key ? c.key.slice(-4) : (process.env.ANTHROPIC_API_KEY ? 'env' : ''));
    const cfgOut = (c) => ({ hasKey: !!(c.key || process.env.ANTHROPIC_API_KEY), model: c.model || AI_MODEL, keyTail: keyTail(c), dailyLimit: limitOf(c), today: usage()[today()] || { requests: 0 }, canEdit: loop });
    /** 하루 사용량 (호출 수 · 토큰). 120일 보관 */
    const addUsage = (j) => {
      const u = usage(), d = today(), x = u[d] || (u[d] = { requests: 0, input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0, refusals: 0 });
      const us = (j && j.usage) || {}; x.requests++; x.input_tokens += us.input_tokens || 0; x.output_tokens += us.output_tokens || 0;
      x.cache_read += us.cache_read_input_tokens || 0; x.cache_write += us.cache_creation_input_tokens || 0; if (j && j.stop_reason === 'refusal') x.refusals++;
      Object.keys(u).sort().slice(0, -120).forEach(k => { delete u[k]; });
      fs.writeFileSync(usageFile, JSON.stringify(u));
    };
    if (p === '/api/ai/config' && req.method === 'GET') return send(200, cfgOut(aiCfg()));
    if (p === '/api/ai/config' && req.method === 'PUT') {
      if (!loop) return send(403, { error: 'API 키는 ERP 가 실행 중인 PC 에서만 바꿀 수 있습니다 / Chỉ đổi API key trên máy đang chạy ERP.' });
      const b = JSON.parse(await readBody(req, 1e5)); const c = aiCfg();
      if (typeof b.key === 'string') { if (b.key.trim()) c.key = b.key.trim(); else delete c.key; }
      if (b.model) c.model = String(b.model).trim();
      if (b.dailyLimit !== undefined && b.dailyLimit !== null && b.dailyLimit !== '') c.dailyLimit = Math.max(0, Math.floor(Number(b.dailyLimit) || 0));
      fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(aiFile, JSON.stringify(c), { mode: 0o600 });
      return send(200, Object.assign({ ok: true }, cfgOut(c)));
    }
    if (p === '/api/ai/messages' && req.method === 'POST') {
      const c = aiCfg(); const key = c.key || process.env.ANTHROPIC_API_KEY;
      if (!key) return send(400, { error: { message: 'NO_KEY' } });
      const lim = limitOf(c); if (lim > 0 && ((usage()[today()] || {}).requests || 0) >= lim) return send(429, { error: { type: 'daily_limit', message: 'DAILY_LIMIT ' + lim } });
      let b; try { b = JSON.parse(await readBody(req, 20e6)); } catch (e) { return send(400, { error: { message: 'bad request body' } }); }
      const a = aiBody(b, c.model || AI_MODEL); if (a.error) return send(400, { error: { message: a.error } });
      const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' };
      if (a.body.fallbacks) headers['anthropic-beta'] = AI_FALLBACK_BETA;
      try {
        const r = await doFetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(a.body), signal: AbortSignal.timeout(235000) });
        const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* not json */ }
        try { addUsage(j); } catch (e) { console.error('ai usage', e.message); }
        const h = { 'Content-Type': 'application/json; charset=utf-8' }; const ra = r.headers && r.headers.get ? r.headers.get('retry-after') : null; if (ra) h['Retry-After'] = ra;
        res.writeHead(r.status, h); return res.end(text);
      } catch (e) { return send(e.name === 'TimeoutError' ? 504 : 502, { error: { message: (e.name === 'TimeoutError' ? 'Timeout: ' : 'Network: ') + e.message } }); }
    }
    if (p === '/api/gproxy' && req.method === 'POST') {
      const { url, body } = JSON.parse(await readBody(req, 100e6));
      if (!googleUrlOk(url, opts.googleHosts)) return send(400, { error: '구글 Apps Script 웹 앱 주소만 됩니다 / Chỉ nhận URL ứng dụng web Google Apps Script' });
      let out = typeof body === 'string' ? body : JSON.stringify(body);
      // 1.13.3: 키 없이 온 요청 (사내망의 다른 PC 브라우저 — 키를 받지 않음) 은 연결된 웹 앱 주소일 때만 서버가 키를 넣는다
      const gm = store.readMeta();
      if (gm.gToken && url === gm.gUrl) { try { const o = JSON.parse(out); if (o && typeof o === 'object' && !Array.isArray(o) && !o.token) { o.token = gm.gToken; out = JSON.stringify(o); } } catch (e) { /* JSON 이 아니면 그대로 */ } }
      const r = await doFetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: out, redirect: 'follow' });
      const text = await r.text();
      res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(text);
    }
    return send(404, { error: 'unknown api' });
  }

  return new Promise((resolve, reject) => {
    let tries = 0;
    const listen = () => server.listen(port, host);
    server.on('error', e => {
      if (e.code === 'EADDRINUSE' && tries++ < 20) { port++; listen(); } else reject(e);
    });
    server.on('listening', () => {
      // 매일 자동 백업 (켜져 있을 때): 15분마다 확인, 시작 1분 뒤 첫 확인
      const tick = () => { if (backup.due()) backup.run().catch(e => console.error('backup', e.message)); };
      const timer = setInterval(tick, 15 * 60000); timer.unref && timer.unref();
      const first = setTimeout(tick, opts.backupDelay !== undefined ? opts.backupDelay : 60000); first.unref && first.unref();
      cloud.start(opts.cloudFirst);   // 18차: 공유가 켜져 있으면 5초 뒤 첫 판
      resolve({ server, port, host, url: 'http://127.0.0.1:' + port, dataDir, hasPin: () => auth.hasPin(), backup, cloud, close: () => { clearInterval(timer); clearTimeout(first); cloud.stop(); server.close(); } });
    });
    listen();
  });
}

module.exports = { start, aiBody };
if (require.main === module) {
  start({}).then(i => console.log('ERP server running at ' + i.url + '  (data: ' + i.dataDir + ')'));
}
