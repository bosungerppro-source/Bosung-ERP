/* 1.18.0: 관리자 잠금 (사용자 2026-12-22 "직원들에게 파일나눠줄건대 데이터를 초기화하거나 전체 삭제 같은거 못하게").
   사장님이 관리자 비밀번호를 정하면 (서버 /api/admin → 공유 설정 adminLock) 비밀번호를 넣은 PC 말고는 모두 잠긴다.
   잠긴 PC 는 입력 · 수정 · 업로드는 그대로 하고, 자료를 통째로 지우거나 바꾸는 것만 못 한다. */
(function () {
  'use strict';
  const ERP = window.ERP, DB = ERP.db;
  /** 잠긴 PC 에서 한 번에 지울 수 있는 줄 수 */
  ERP.LOCK_ROWS = 10;
  ERP.locked = () => DB.mode === 'server' && !!DB.locked;
  ERP.lockText = () => L('관리자 PC 에서만 할 수 있습니다 (설정 → 관리자 잠금)', 'Chỉ làm được trên máy quản lý (Cài đặt → Khóa quản lý)');
  /** 누를 때 확인: 잠겨 있으면 알리고 false */
  ERP.needAdmin = () => { if (!ERP.locked()) return true; ERP.toast(ERP.lockText(), 'warn'); return false; };
  const MSG = { BAD_PW: () => L('비밀번호가 맞지 않습니다', 'Sai mật khẩu'), SHORT: () => L('비밀번호는 6자 이상으로 정하세요', 'Mật khẩu ít nhất 6 ký tự'), ADMIN: () => ERP.lockText(), NO_LOCK: () => L('관리자 비밀번호가 아직 없습니다', 'Chưa có mật khẩu quản lý') };
  async function call(p, body) {
    const r = await fetch('/api/admin' + p, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error === 'WAIT' ? L('여러 번 틀렸습니다 — ' + j.wait + '초 뒤에 다시 하세요', 'Sai nhiều lần — thử lại sau ' + j.wait + ' giây') : MSG[j.error] ? MSG[j.error]() : (j.error || 'HTTP ' + r.status));
    DB.locked = !!j.locked; return j;
  }
  ERP.adminCard = function () {
    const box = h('div', { class: 'card', id: 'adminCard' });
    const pwIn = (name, ph) => h('input', { class: 'inp', type: 'password', name, placeholder: ph, 'aria-label': ph, autocomplete: 'new-password', style: { width: '200px' } });
    const go = (fn, msg) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); if (msg) ERP.toast(msg, 'ok'); ERP.render(); } catch (x) { if (x.message) ERP.toast(x.message, 'bad'); } finally { b.disabled = false; } };
    const button = (kind, text, fn, msg) => h('button', { type: 'button', class: 'btn' + (kind ? ' ' + kind : ''), onclick: go(fn, msg) }, text);
    const stop = () => { throw new Error(''); };
    const newPw = (label) => { const a = pwIn('adminPw', L('새 비밀번호 (6자 이상)', 'Mật khẩu mới (từ 6 ký tự)')), b = pwIn('adminPw2', L('한 번 더', 'Nhập lại'));
      return h('div', { class: 'toolbar' }, a, b, button('primary', label, async () => { if (a.value !== b.value) throw new Error(L('두 비밀번호가 다릅니다', 'Hai mật khẩu không khớp')); await call('/set', { pw: a.value }); }, L('저장했습니다 — 이 PC 는 관리자 PC 입니다', 'Đã lưu — máy này là máy quản lý'))); };
    const what = () => h('p', { class: 'help' }, L('잠긴 PC 에서 못 하는 것: 전체 삭제 · 샘플로 초기화 · 예시 데이터 삭제 · 백업에서 복원 · 구글 시트로 올리기 · 가져오기 · 구글 자료 덮어쓰기 · 공유 끄기 · 업로드 "전체 교체" · PO 전체 삭제 · 해외 주문 칸 지우기 · 한 번에 ' + ERP.LOCK_ROWS + '줄 넘게 지우기. 입력 · 수정 · 엑셀 업로드는 그대로 됩니다.',
      'Máy bị khóa không làm được: xóa toàn bộ · nạp lại dữ liệu mẫu · xóa dữ liệu mẫu · khôi phục từ file · đẩy lên · lấy về Google Sheet · ghi đè dữ liệu Google · tắt dùng chung · tải lên kiểu "Thay toàn bộ" · xóa cả PO · xóa cột đơn đặt · xóa hơn ' + ERP.LOCK_ROWS + ' dòng một lần. Vẫn nhập · sửa · tải Excel bình thường.'));
    function draw(s) {
      box.replaceChildren(h('h3', L('관리자 잠금', 'Khóa quản lý')));
      if (!s.set) { ERP.put(box, h('p', { class: 'help' }, L('관리자 비밀번호를 정하면 이 PC 만 관리자 PC 가 되고, 자료를 같이 쓰는 다른 PC 는 저절로 잠깁니다 (보통 1분 안).', 'Khi đặt mật khẩu quản lý, chỉ máy này là máy quản lý; các máy dùng chung khác sẽ tự khóa (thường trong 1 phút).')), what(),
        s.local ? newPw(L('비밀번호 정하고 잠그기', 'Đặt mật khẩu và khóa')) : h('p', { class: 'help' }, L('ERP 가 실행 중인 PC 에서 정합니다.', 'Đặt trên máy đang chạy ERP.'))); return; }
      if (s.locked) { const a = pwIn('adminPw', L('관리자 비밀번호', 'Mật khẩu quản lý')); a.autocomplete = 'off';
        ERP.put(box, h('div', { class: 'toolbar' }, ERP.chip('warn', L('잠긴 PC (직원용)', 'Máy bị khóa (nhân viên)'))), what(),
          s.local ? h('div', { class: 'toolbar' }, a, button('', L('관리자 PC 로 바꾸기', 'Mở thành máy quản lý'), () => call('/unlock', { pw: a.value }), L('이 PC 는 관리자 PC 입니다', 'Máy này là máy quản lý'))) : null); return; }
      ERP.put(box, h('div', { class: 'toolbar' }, ERP.chip('ok', L('관리자 PC', 'Máy quản lý'))), what(),
        h('p', { class: 'help' }, L('비밀번호를 잊으면 이 PC 에서 새로 정하면 됩니다. 새로 정하면 다른 관리자 PC 도 새 비밀번호를 넣어야 합니다.', 'Nếu quên mật khẩu, hãy đặt mới trên máy này. Khi đó các máy quản lý khác phải nhập mật khẩu mới.')),
        newPw(L('비밀번호 바꾸기', 'Đổi mật khẩu')),
        h('div', { class: 'toolbar' },
          button('', L('이 PC 도 잠그기 (직원용)', 'Khóa máy này (nhân viên)'), async () => { if (!(await ERP.confirm(L('이 PC 를 잠급니다. 다시 풀려면 관리자 비밀번호가 필요합니다. 잠글까요?', 'Khóa máy này? Muốn mở lại cần mật khẩu quản lý.')))) stop(); await call('/lock', {}); }),
          button('', L('잠금 없애기', 'Bỏ khóa'), async () => { if (!(await ERP.confirm(L('관리자 비밀번호를 없앱니다. 모든 PC 에서 전체 삭제 · 초기화를 할 수 있게 됩니다. 없앨까요?', 'Bỏ mật khẩu quản lý? Mọi máy sẽ xóa · nạp lại dữ liệu được.'), L('잠금 없애기', 'Bỏ khóa'), true))) stop(); await call('/clear', {}); })));
    }
    ERP.put(box, h('h3', L('관리자 잠금', 'Khóa quản lý')), h('p', { class: 'help' }, '…'));
    call('').then(draw).catch(e => { box.lastChild.textContent = e.message; });
    return box;
  };
})();
