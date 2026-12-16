// Apps Script 서버 호출 + 로그인 세션(토큰) 보관. 서버 응답 {ok, error, ...}
// text/plain 으로 보내 CORS 사전요청(preflight)을 피한다.
const Auth = (function () {
  const KEY = 'supply-auth-v1';
  const REMEMBER = 'supply-remember-v1';
  let cache;
  const remember = () => { try { return localStorage.getItem(REMEMBER) === '1'; } catch (e) { return false; } };
  const store = () => (remember() ? localStorage : sessionStorage);
  function get() {
    if (cache !== undefined) return cache;
    try { cache = JSON.parse(store().getItem(KEY) || 'null'); } catch (e) { cache = null; }
    if (cache && cache.exp && cache.exp < Date.now()) cache = null;
    return cache;
  }
  function set(r, rememberMe) {
    if (rememberMe !== undefined) { try { localStorage.setItem(REMEMBER, rememberMe ? '1' : '0'); } catch (e) { /* 저장 불가 */ } }
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    cache = { token: r.token, exp: r.exp, user: r.user };
    try { store().setItem(KEY, JSON.stringify(cache)); } catch (e) { /* ignore */ }
  }
  function clear() {
    cache = null;
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  }
  return { get, set, clear, remember };
})();

const Api = (function () {
  async function call(action, body) {
    const url = (window.CONFIG || {}).API_URL;
    if (!url) return { ok: false, error: 'not_configured' };
    const s = Auth.get();
    const payload = Object.assign({ action: action }, s ? { token: s.token } : {}, body || {});
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow' });
    } catch (e) { return { ok: false, error: 'network' }; }
    let j;
    try { j = await res.json(); } catch (e) { return { ok: false, error: 'bad_response' }; }
    if (j && j.error === 'auth') { Auth.clear(); if (!/login\.html$/.test(location.pathname)) location.replace('login.html'); }
    return j;
  }
  const MSG = {
    bad_credentials: '아이디 또는 비밀번호가 맞지 않습니다.',
    locked: '로그인 실패가 너무 많아 10분간 잠겼습니다. 잠시 후 다시 시도하세요.',
    not_configured: '아직 서버 주소가 설정되지 않았습니다(web/js/config.js).',
    network: '서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.',
    weak_password: '비밀번호는 8자 이상이어야 합니다.',
    no_data: '아직 올라온 데이터가 없습니다. 새벽 갱신 후 다시 확인하세요.',
    forbidden: '권한이 없습니다.',
    bad_target: '연결할 품목을 목록에서 골라 주세요.',
    empty_memo: '내용을 적어 주세요.',
    already_applied: '이미 마스터 파일에 반영되어 되돌릴 수 없습니다. 어시스턴트에게 알려 주세요.'
  };
  const msg = (e) => MSG[e] || '처리하지 못했습니다(' + e + ')';
  return { call, msg };
})();

// 화면에 넣을 문자열은 항상 이스케이프
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
if (top !== self) { try { top.location = self.location; } catch (e) { document.documentElement.style.display = 'none'; } }
