// 로그인 화면 동작: 로그인 → (임시 비밀번호면) 새 비밀번호 설정 → index.html
(function () {
  const $ = (s) => document.querySelector(s);
  const f = $('#f'), err = $('#err'), go = $('#go');
  let pendingPw = '';

  if (Auth.get()) { location.replace('index.html'); return; }
  $('#rem').checked = Auth.remember();

  f.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    err.textContent = '';
    go.disabled = true;
    try {
      if (!$('#change').classList.contains('hidden')) {
        const a = $('#np').value, b = $('#np2').value;
        if (a.length < 8) { err.textContent = Api.msg('weak_password'); return; }
        if (a !== b) { err.textContent = '새 비밀번호 두 칸이 서로 다릅니다.'; return; }
        const r = await Api.call('auth.change', { token: window.__tmpToken, oldPw: pendingPw, newPw: a });
        if (!r.ok) { err.textContent = Api.msg(r.error); return; }
        Auth.set(r);
        location.replace('index.html');
        return;
      }
      const r = await Api.call('auth.login', { id: $('#id').value, pw: $('#pw').value });
      if (!r.ok) { err.textContent = Api.msg(r.error); return; }
      if (r.user && r.user.mustChange) {
        // 임시 비밀번호: 비밀번호를 바꾸기 전에는 세션을 저장하지 않는다. 바꾼 뒤 받은 토큰으로 로그인.
        Auth.set({ token: '', exp: 0, user: {} }, $('#rem').checked);
        Auth.clear();
        window.__tmpToken = r.token;
        pendingPw = $('#pw').value;
        $('#login').classList.add('hidden');
        $('#change').classList.remove('hidden');
        go.textContent = '비밀번호 변경';
        $('#np').focus();
        return;
      }
      Auth.set(r, $('#rem').checked);
      location.replace('index.html');
    } finally { go.disabled = false; }
  });
})();
