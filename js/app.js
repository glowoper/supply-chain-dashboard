// 대시보드 화면. 데이터는 로그인 후 서버(data.get)에서만 받는다. 화면에 넣는 문자열은 모두 esc() 처리.
(function () {
  const $ = (s, el) => (el || document).querySelector(s);
  const S = { view: '', set: null, data: null, answers: [], user: null, tab: 'reco', open: {}, q: '', popOnly: false, issueType: '' };
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const CHOICE = { same: '같은 품목', discontinued: '단종', paused: '일시단종', exclude: '제외', free: '주관식' };
  const fmt = (v) => (v == null ? '<span class="na">-</span>' : Number(v).toLocaleString('ko-KR'));
  const wd = (iso) => WD[new Date(iso + 'T00:00:00').getDay()];
  const md = (iso) => iso.slice(5).replace('-', '/') + '(' + wd(iso) + ')';

  const sess = Auth.get();
  if (!sess) { location.replace('login.html'); return; }
  S.user = sess.user;

  async function boot() {
    $('#who').textContent = S.user.name + ' · ' + S.user.role;
    if (S.user.role === '관리자') $('#admintab').classList.remove('hidden');
    const [d, a] = await Promise.all([Api.call('data.get'), Api.call('answers.list')]);
    if (!d.ok) { $('#banner').innerHTML = '<b>' + esc(Api.msg(d.error)) + '</b>'; return; }
    S.data = d.data;
    S.answers = a.ok ? a.answers : [];
    const st = await Api.call('settings.get');
    if (st.ok) S.set = st;
    recalc();
    renderBanner();
    renderAll();
    setInterval(pollSettings, 30000);   // 다른 관리자가 바꾼 값을 30초 안에 반영
  }

  // ───── 생산 조정(관리자가 바꾼 목표 폐기율·행사 추가수량으로 추천을 바로 다시 계산) ─────
  // 새벽 계산도 같은 값을 읽는다. 아래는 그 사이에 화면에서 바로 보이게 하는 임시 재계산이다(공격형 증가분과 작업량 %는 새벽에 확정).
  function targetDay() { const x = S.data.items.find((i) => i.recoDay); return x ? x.recoDay : ''; }
  function recalc() {
    const d = S.data, set = S.set;
    if (!set) return;
    const w = set.waste, day = targetDay();
    let baked = 0, now = 0;
    const apply = (list, dayStr, L, track) => {
      const adds = {};
      set.adjusts.filter((a) => a.date === dayStr).forEach((a) => { adds[a.item] = (adds[a.item] || 0) + a.qty; });
      list.forEach((i) => {
        if (!i._o) i._o = { baked: i.recoAddQty || 0 };
        if (track) { baked += i._o.baked; now += adds[i.name] || 0; }
        const c = i.recoCalc;
        if (!c) return;
        const parts = {}; let tot = c.fixed || 0;
        Object.keys(c.exp).forEach((k) => { parts[k] = Math.ceil(c.exp[k] / (1 - w)); });
        if (parts['성수'] != null) parts['성수'] += adds[i.name] || 0;
        Object.keys(parts).forEach((k) => { tot += parts[k]; });
        if (c.fixed) parts['납품'] = c.fixed;
        i.recoQty = tot;
        i.recoSheet = (i.recoWithDeliv || i.deliveryOnly) ? tot : parts['성수'];
        if (!i.deliveryOnly) i.recoParts = parts;
        i.recoAddQty = adds[i.name] || 0;
        i.aggrQty = tot + (i.aggrAdd || 0);
        i.aggrSheet = i.recoSheet + (i.aggrAdd ? (i.recoWithDeliv ? i.aggrAdd : ((i.aggrParts || {})['성수'] || 0)) : 0);
      });
      const A = L && L.aggr;
      if (A && L.headcount && L.typical) {
        const g = (i) => i.gongsu || 0;
        const base = list.reduce((t, i) => t + (i.recoQty || 0) * g(i), 0);
        const ag = list.reduce((t, i) => t + (i.aggrQty || 0) * g(i), 0);
        A.baseTotal = Math.round(base * 10) / 10; A.total = Math.round(ag * 10) / 10;
        A.basePct = Math.round(base / L.headcount / L.typical.median * 100);
        A.pct = Math.round(ag / L.headcount / L.typical.median * 100);
      }
    };
    apply(d.items, day, d.labor || {}, true);
    (d.pastDays || []).forEach((p) => apply(p.items, p.day, p.labor, false));
    S.pending = Math.abs(w - (d.cfg ? d.cfg['목표폐기율'] : w)) > 1e-9 || baked !== now;
  }
  // 지금 보고 있는 날(기본은 최신 D+2, 날짜 선택기로 D+2보다 앞 날짜도 볼 수 있다)
  function currentView() {
    const d = S.data;
    const p = S.view && (d.pastDays || []).find((x) => x.day === S.view);
    if (p) return { items: p.items, day: p.day, labor: p.labor, weather: p.weather, past: true };
    return { items: d.items, day: targetDay(), labor: d.labor || {}, weather: d.weather, past: false };
  }
  async function pollSettings() {
    if (!S.data || document.hidden) return;
    const st = await Api.call('settings.get');
    if (!st.ok || (S.set && st.version === S.set.version)) return;
    S.set = st; recalc(); renderReco(); renderItems();
    if (!$('#adjdlg').classList.contains('hidden')) openAdjust();
  }
  function openAdjust() {
    const set = S.set || { waste: 0.05, adjusts: [] }, day = targetDay();
    const names = (S.data.itemNames || []).slice().sort((a, b) => a.localeCompare(b, 'ko'));
    const rows = set.adjusts.slice().sort((a, b) => a.date.localeCompare(b.date)).map((a) =>
      '<tr><td>' + esc(a.date.slice(5).replace('-', '/')) + '</td><td style="text-align:left">' + esc(a.item) + '</td><td><b>' + (a.qty > 0 ? '+' : '') + a.qty + '</b></td><td style="text-align:left">' + esc(a.memo || '') + '</td><td class="note">' + esc(a.name) + '</td><td><button class="btn ghost small" data-adel="' + esc(a.id) + '">삭제</button></td></tr>').join('');
    $('#adjbody').innerHTML =
      '<div class="fsec"><div class="ft">목표 폐기율</div><div class="fb"><form id="wf" class="inl"><input id="wv" type="number" step="0.5" min="0" max="30" value="' + (set.waste * 100) + '" style="width:80px"> % <button class="btn small">저장</button></form>' +
      '<div class="note">전체 품목 공통. 바꾸면 모든 품목의 추천이 바로 다시 계산됩니다.' + (set.wasteBy ? ' (마지막 변경: ' + esc(set.wasteBy) + ')' : '') + '</div></div></div>' +
      '<div class="fsec"><div class="ft">행사 추가수량</div><div class="fb"><form id="af" class="inl">' +
      '<input id="ad" type="date" value="' + esc(day) + '" required> ' +
      '<select id="ai" required><option value="">품목 선택</option>' + names.map((n) => '<option>' + esc(n) + '</option>').join('') + '</select> ' +
      '<input id="aq" type="number" step="1" placeholder="수량(+/-)" style="width:100px" required> ' +
      '<input id="am" type="text" placeholder="사유(예: 단체주문)" maxlength="100" style="width:160px"> <button class="btn small">추가</button></form>' +
      '<div class="note">그 날짜의 그 품목 추천(성수 몫)에 그대로 더합니다. 빼려면 마이너스 수량.</div><div id="aerr2" class="err"></div>' +
      (rows ? '<div class="scroll"><table><thead><tr><th>날짜</th><th>품목</th><th>수량</th><th>사유</th><th>입력</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="note">등록된 행사 추가수량이 없습니다.</div>') + '</div></div>';
    $('#adjdlg').classList.remove('hidden');
    const after = (r) => { if (!r.ok) { $('#aerr2').textContent = Api.msg(r.error); return; } S.set = r; recalc(); renderReco(); renderItems(); openAdjust(); };
    $('#wf').onsubmit = async (e) => { e.preventDefault(); after(await Api.call('settings.waste', { value: Number($('#wv').value) / 100 })); };
    $('#af').onsubmit = async (e) => { e.preventDefault(); after(await Api.call('adjust.add', { date: $('#ad').value, item: $('#ai').value, qty: Number($('#aq').value), memo: $('#am').value })); };
    document.querySelectorAll('[data-adel]').forEach((b) => b.onclick = async () => { after(await Api.call('adjust.del', { id: b.dataset.adel })); });
  }

  function renderBanner() {
    const d = S.data;
    $('#banner').innerHTML = '<span>입력 기준일 <b>' + esc(d.inputEnd.slice(5).replace('-', '/')) + '</b> · 판매 기준일 <b>' + esc(d.salesEnd.slice(5).replace('-', '/')) + '</b> · 갱신 ' + esc(d.generated.slice(5)) + '</span>';
  }

  function openIssues() {
    return S.data.issues.filter((i) => !resolved(i.id));
  }
  function activeAnswers(id) { return S.answers.filter((a) => a.issueId === id && a.status !== '취소'); }
  function resolved(id) { return activeAnswers(id).find((a) => a.choice !== 'free' || a.applied); /* 주관식은 반영일이 찍히면 처리됨 */ }

  function renderAll() {
    const n = openIssues().length;
    const b = $('#ibadge'); b.textContent = n; b.classList.toggle('hidden', !n);
    renderReco(); renderItems(); renderIssues(); renderFactory();
    if (S.user.role === '관리자') renderAdmin();
  }

  // ───── 품목 ─────
  function renderItems() {
    const d = S.data;
    const q = S.q.trim().toLowerCase();
    const list = d.items.filter((i) => (!S.popOnly || i.popular) && (!q || i.name.toLowerCase().includes(q)));
    const rows = list.map((i) => {
      const s = i.sum14;
      const rate = s.wasteRate == null ? '<span class="na">-</span>' : (s.wasteRate * 100).toFixed(1) + '%';
      let reco;
      if (i.recoQty == null) {
        reco = '<span class="na">자료 부족</span>';
      } else {
        const diff = i.recoAvgSupply == null ? null : Math.round(i.recoQty - i.recoAvgSupply);
        reco = '<span class="reco big">' + fmt(i.recoQty) + '</span>' +
          (diff == null ? '' : '<div class="note">최근 같은 요일 공급 평균 ' + fmt(Math.round(i.recoAvgSupply)) + ' 대비 <b class="' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '">' + (diff > 0 ? '+' : '') + diff + '</b></div>') +
          (i.recoWithDeliv ? '<div class="note">성수 판매분 ' + fmt(i.recoSungsu) + ' + 납품 ' + fmt(i.recoDeliv) + '</div>'
            : (i.recoDeliv > 0 ? '<div class="note">성수 몫만 · 납품은 별도 탭(중앙값 ' + fmt(i.recoDeliv) + ')</div>' : '')) +
          (i.recoCut ? '<div class="note">수요대로 ' + fmt(i.recoRaw) + ' → 공수 한도 때문에 <b class="down">-' + fmt(i.recoCut) + '</b> (공수 ' + i.gongsu + ')</div>' : '') +
          (i.recoNote ? '<div class="note">' + esc(i.recoNote) + '</div>' : '');
      }
      const open = S.open[i.name];
      return '<tr class="item" data-n="' + esc(i.name) + '"><td>' + (i.popular ? '<span class="star" title="인기상품(판매수량 기여도 상위 10)">★</span> ' : '') + esc(i.name) +
        (i.deliveryOnly ? ' <span class="pill wait" title="성수에서는 팔지 않고 더현대·신촌에 납품하는 품목">납품 전용</span>' : '') + '</td>' +
        '<td class="recocell">' + reco + '</td>' +
        '<td>' + fmt(s.supply) + '</td><td>' + fmt(s.sold) + '</td><td>' + fmt(s.waste) + '</td><td class="hide-m">' + rate + '</td></tr>' +
        (open ? '<tr class="detail"><td colspan="6">' + detail(i) + '</td></tr>' : '');
    }).join('');
    $('#v-items').innerHTML = laborCard(d.labor) +
      '<div class="tools"><input type="text" id="q" placeholder="품목 검색" value="' + esc(S.q) + '">' +
      '<label class="chk" style="margin:0"><input type="checkbox" id="pop"' + (S.popOnly ? ' checked' : '') + '> ★ 인기상품만</label></div>' +
      '<div class="scroll"><table><thead><tr><th>품목</th>' +
      '<th>D+2 생산 추천<br><span class="note">' + esc(list[0] ? list[0].recoDay.slice(5).replace('-', '/') + '(' + wd(list[0].recoDay) + ') 총 수량 · 참고' : '') + '</span></th>' +
      '<th>공급<br><span class="note">최근14일</span></th><th>판매</th><th>폐기</th><th class="hide-m">폐기율</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" class="na">해당하는 품목이 없습니다.</td></tr>') + '</tbody></table></div>';
    $('#q').oninput = (e) => { S.q = e.target.value; const p = e.target.selectionStart; renderItems(); const q2 = $('#q'); q2.focus(); q2.setSelectionRange(p, p); };
    $('#pop').onchange = (e) => { S.popOnly = e.target.checked; renderItems(); };
    document.querySelectorAll('#v-items tr.item').forEach((tr) => {
      tr.onclick = () => { const n = tr.dataset.n; S.open[n] = !S.open[n]; renderItems(); };
    });
  }

  // ───── 생산 추천(성수 생산내역 시트와 같은 순서) ─────
  function renderReco() {
    const d = S.data, V = currentView();
    const by = {};
    V.items.forEach((i) => { by[i.name] = i; });
    const used = new Set();
    const rows = (d.sheetRows || []).map((r) => {
      const it = by[r.item];
      if (it) used.add(it.name);
      return { r, it };
    });
    const extra = V.items.filter((i) => !used.has(i.name) && i.recoQty != null);   // 시트에 줄이 없는 품목은 맨 아래
    const day = { recoDay: V.day };
    const secRows = (sec) => rows.filter((x) => x.r.sec === sec && x.r.sold !== false);   // 이번 달 판매 기록이 없는 시트 줄은 뺀다
    const ST = S.store || '';   // '' = 전체(합계), 아니면 성수/더현대/신촌 중 한 매장의 몫만 본다
    const stQty = (it) => { const P = it && it.recoParts; if (!P || P[ST] == null) return null; return (ST !== '성수' && !P[ST]) ? null : P[ST]; };
    const stActTxt = (it) => {
      const a = it.act && it.act[ST];
      if (!a) return '';
      const n = (v) => v == null ? '-' : Number(v).toLocaleString('ko-KR');
      return '<span class="act">실제 판매 <b>' + n(a.sold) + '</b> · 폐기 <b>' + n(a.waste) + '</b>' + (a.inb != null ? ' · 납품입고 <b>' + n(a.inb) + '</b>' : '') + (a.own ? ' · 자체생산 <b>' + n(a.own) + '</b>' : '') + (a.soldout === 'Y' ? ' · <b class="down">품절</b>' : '') + '</span><br>';
    };
    const storeLine = (no, name, it) => {
      const q = stQty(it);
      if (q == null) return '';
      const add = (it.aggrParts || {})[ST] || 0;
      const av = (it.recoAvgParts || {})[ST];
      const dv = av == null ? null : Math.round(q - av);
      const avTxt = dv == null ? '' : '<span class="note">평균 ' + (ST === '성수' ? '공급 ' : '납품입고 ') + fmt(Math.round(av)) + ' 대비 </span><b class="' + (dv > 0 ? 'up' : dv < 0 ? 'down' : '') + '">' + (dv > 0 ? '+' : '') + dv + '</b>';
      return '<tr class="rr"><td class="no">' + no + '</td><td class="nm">' + (it.popular ? '<span class="star">★</span> ' : '') + esc(name) + '</td>' +
        '<td class="q">' + fmt(q) + '</td><td class="q ag' + (add ? ' up' : '') + '">' + fmt(q + add) + '</td>' +
        '<td class="sub">' + stActTxt(it) + (add ? '<span class="pill ok">공격 +' + fmt(add) + '</span> ' : '') + (ST === '성수' && it.recoAddQty ? '<span class="pill ok">추가 +' + fmt(it.recoAddQty) + '</span> ' : '') + avTxt + '</td></tr>';
    };
    const line = (no, name, it) => {
      if (ST) return storeLine(no, name, it);
      if (!it || it.recoQty == null) {
        return '<tr class="rr off"><td class="no">' + no + '</td><td class="nm">' + esc(name) + '</td><td class="q">-</td><td class="q ag">-</td><td class="sub">' + (it ? '자료 부족' : '') + '</td></tr>';
      }
      const diff = it.recoAvgSupply == null ? null : Math.round((it.recoSheet != null ? it.recoSheet : it.recoQty) - it.recoAvgSupply);
      const P = it.recoParts;
      const split = P ? '<span class="split">' + ['성수', '더현대', '신촌', '납품'].filter((k) => P[k] != null && (k === '성수' || P[k] > 0)).map((k) => k + ' <b>' + fmt(P[k]) + '</b>').join(' · ') + '</span><br>' : '';
      const tags = (it.deliveryOnly ? '<span class="pill wait">납품 전용</span> ' : '') +
        (it.recoCut ? '<span class="pill warn">공수 -' + fmt(it.recoCut) + '</span> ' : '') +
        (it.recoAddQty ? '<span class="pill ok">추가 +' + fmt(it.recoAddQty) + '</span> ' : '');
      return '<tr class="rr"><td class="no">' + no + '</td><td class="nm">' + (it.popular ? '<span class="star">★</span> ' : '') + esc(name) + '</td>' +
        '<td class="q">' + fmt(it.recoQty) + '</td>' +
        '<td class="q ag' + (it.aggrAdd ? ' up' : '') + '">' + fmt(it.aggrQty != null ? it.aggrQty : it.recoQty) + '</td>' +
        '<td class="sub">' + split + actualTxt(it) + (it.aggrAdd ? '<span class="pill ok">공격 +' + fmt(it.aggrAdd) + '</span> <span class="note">' + esc(it.aggrWhy) + '</span><br>' : '') + tags + (diff == null ? '' : '<span class="note">평균 공급 ' + fmt(Math.round(it.recoAvgSupply)) + ' 대비 </span><b class="' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '">' + (diff > 0 ? '+' : '') + diff + '</b>') + '</td></tr>';
    };
    const block = (sec, title) => {
      const rs = secRows(sec);
      const body = rs.map((x) => line(x.r.no, x.r.sheet, x.it)).join('');
      if (!rs.length || !body) return '';
      return '<div class="recosec"><div class="rechead"><b>' + title + '</b>' +
        (ST ? '' : '<button class="btn ghost small" data-copy="' + sec + '">수량 복사</button>') + '</div>' +
        '<table class="recotable"><thead><tr><th></th><th></th><th>기본</th><th>공격</th><th></th></tr></thead><tbody>' + body + '</tbody></table></div>';
    };
    const tabs = '<div class="storetabs">' + [['', '전체(합계)'], ['성수', '성수'], ['더현대', '더현대'], ['신촌', '신촌']].map((t) =>
      '<button class="stab' + (ST === t[0] ? ' on' : '') + '" data-st="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';
    const stNote = ST ? '<div class="note" style="margin:6px 0">' + ST + ' 몫만 보여줍니다(성수 주방이 ' + ST + '에서 팔 양으로 만들 수량). ' +
      (ST === '성수' ? '더현대·신촌 납품분은 빠집니다. 성수 생산내역 시트에 적는 값은 <b>전체(합계)</b> 탭의 수량 복사를 쓰세요.' : '이 매장에서 팔지 않거나 매장 판매 자료가 없는 품목은 보이지 않습니다.') + '</div>' : '';
    const extraBody = extra.map((i) => line('', i.name, i)).join('');
    const L = V.labor || {}, A = L.aggr || {};
    $('#v-reco').innerHTML = '<div class="recotop"><b class="recoday">' + (day ? esc(md(day.recoDay)) : '') + ' 생산 추천</b>' + daySelect(d, V) + weatherChip(V.weather) +
      (!ST && A.basePct != null ? '<span class="chip">기본 작업량 ' + A.basePct + '%</span><span class="chip ag">공격 ' + A.pct + '%</span>' : '') +
      (S.set ? '<span class="chip">목표 폐기율 ' + Math.round(S.set.waste * 1000) / 10 + '%</span>' : '') +
      (S.set && S.set.adjusts.filter((a) => a.date === (day && day.recoDay)).length ? '<span class="chip ag">행사 추가 ' + S.set.adjusts.filter((a) => a.date === day.recoDay).length + '건</span>' : '') +
      (S.pending && !V.past ? '<span class="chip" title="공격형 증가분·작업량 %는 새벽 계산에서 확정됩니다">임시 재계산</span>' : '') +
      (S.user.role === '관리자' ? '<button class="btn small" id="abtn">생산 조정</button>' : '') +
      '<button class="btn small" id="fbtn">계산식 보기</button></div>' +
      tabs + stNote +
      '<div class="recowrap">' + block('제빵', '제빵류') + block('제과', '제과류') + '</div>' +
      (extra.length && extraBody ? '<div class="recosec"><div class="rechead"><b>시트에 줄이 없는 품목</b></div><table class="recotable"><tbody>' +
        extraBody + '</tbody></table></div>' : '');
    document.querySelectorAll('#v-reco .stab').forEach((b) => { b.onclick = () => { S.store = b.dataset.st; renderReco(); }; });
    $('#fbtn').onclick = openFormula;
    if ($('#abtn')) $('#abtn').onclick = openAdjust;
    if ($('#dsel')) $('#dsel').onchange = (e) => { S.view = e.target.value === targetDay() ? '' : e.target.value; renderReco(); };
    document.querySelectorAll('#v-reco [data-copy]').forEach((b) => {
      b.onclick = async () => {
        const txt = secRows(b.dataset.copy).map((x) => (x.it && x.it.recoQty != null ? (x.it.recoSheet != null ? x.it.recoSheet : x.it.recoQty) : '')).join('\n');
        try { await navigator.clipboard.writeText(txt); b.textContent = '복사했습니다'; } catch (e) { window.prompt('아래 값을 복사하세요', txt); }
        setTimeout(() => { b.textContent = '수량 복사'; }, 1500);
      };
    });
  }

  function daySelect(d, V) {
    const days = (d.pastDays || []).map((p) => p.day);
    if (!days.length) return '';
    const cur = targetDay();
    return '<select id="dsel" class="dsel">' + [cur].concat(days).map((x) => '<option value="' + esc(x) + '"' + (x === V.day ? ' selected' : '') + '>' + esc(md(x)) + (x === cur ? ' · 최신' : '') + '</option>').join('') + '</select>';
  }
  function actualTxt(it) {
    const a = it.act;
    if (!a) return '';
    return '<span class="act">실제 생산 <b>' + (a.made == null ? '-' : Number(a.made).toLocaleString('ko-KR')) + '</b> · 판매 <b>' + (a.sold == null ? '-' : Number(a.sold).toLocaleString('ko-KR')) + '</b> · 폐기 <b>' + (a.waste == null ? '-' : Number(a.waste).toLocaleString('ko-KR')) + '</b></span><br>';
  }
  function weatherChip(W) {
    if (!W || (W.temp == null && !W.sky)) return '';
    const t = W.tmin != null && W.tmax != null ? W.tmin + '~' + W.tmax + '℃' : (W.temp != null ? W.temp + '℃(평균)' : '');
    const icon = { 맑음: '☀', 구름많음: '⛅', 흐림: '☁', 비: '🌧', 눈: '❄', '비/눈': '🌨' }[W.sky] || '';
    return '<span class="wchip" title="' + esc((W.source || '') + (W.note ? ' · ' + W.note : '')) + '">' + icon + ' ' + esc(W.sky || '') + (t ? ' · ' + esc(t) : '') + (W.source === '예보' ? ' <i>예보</i>' : ' <i>관측</i>') + '</span>';
  }

  // ───── 계산식 보기(모든 계산식과 현재 설정값) ─────
  function openFormula() {
    const d = S.data, c = Object.assign({}, d.cfg || {}), m = d.model || {}, L = d.labor || {}, A = L.aggr || {}, T = m.trend || {};
    if (S.set) c['목표폐기율'] = S.set.waste;
    const pct = (v) => Math.round(v * 100) + '%';
    const sec = (n, t, body) => '<div class="fsec"><div class="ft"><span class="fn">' + n + '</span>' + t + '</div><div class="fb">' + body + '</div></div>';
    const html =
      sec(1, '수요를 보는 날', '추천 대상일이 <b>월~목</b>이면 최근 월~목 <b>' + c['수요일수_월목'] + '일</b>, <b>금요일</b>이면 최근 금요일 <b>' + c['수요일수_금'] + '회</b>, <b>토·일</b>이면 최근 토·일 <b>' + c['수요일수_토일'] + '일</b>을 봅니다. 공급·폐기가 입력된 날만 쓰고, 최소 2일이 있어야 계산합니다.') +
      sec(2, '품절 판정', '① 폐기 0개이고 판매가 공급의 98% 이상이면 품절<br>② 폐기가 <b>' + c['품절폐기기준'] + '개 미만</b>이고 마감(20시) <b>' + c['품절무매출시간'] + '시간 전</b>(17시)부터 판매가 없으면 품절(마지막 판매가 16시대 이하)') +
      sec(3, '그날의 수요', '품절 없던 날 = <b>판매량</b><br>품절 난 날 = <b>max(판매량, 품절 없던 날 평균)</b><br>모두 품절이면 = <b>그 기간 가장 많이 팔린 개수 × 1.1</b>') +
      sec(4, '성수 전체 예상 수요', '날짜별 전체 수요 T = 그날 모든 품목 수요의 합<br><b>예상 전체 수요 = T의 중앙값 × (1 + 최근 보정) × 날씨 계수</b><br>최근 보정 = ' + c['추세반영비율'] + ' × (최근 2일 평균 ÷ 중앙값 − 1), 상한 ±' + pct(c['추세반영상한']) +
        (T.median != null ? '<br><span class="cur">현재: 중앙값 ' + fmt(T.median) + ' · 최근 2일 평균 ' + fmt(T.recent) + ' · 최근 보정 ' + (T.adj > 0 ? '+' : '') + (T.adj * 100).toFixed(1) + '% · 날씨 ×' + m.weatherFactor + ' → <b>' + fmt(m.storeDemand) + '</b></span>' : '')) +
      sec(5, '날씨 계수', '비 <b>10mm 이상 ×0.90</b>(1~10mm는 영향이 확인되지 않아 보정 없음). 날짜가 미래면 기상청 예보를 쓰고 <b>강수확률 60% 이상일 때만</b> 반영합니다. 눈은 눈 온 날이 5일 쌓이면 자동으로 계산합니다.') +
      sec(6, '품목 예상 판매', '<b>예상 판매 = 예상 전체 수요 × 품목 비중</b><br>품목 비중 = 그 날들의 (품목 수요 ÷ 그날 전체 수요)의 중앙값') +
      sec(7, '기본 추천 생산량 (현재 적용)', '<b>올림( 예상 판매 ÷ (1 − 목표 폐기율 ' + pct(c['목표폐기율']) + ') ) + 추가 수량</b><br>지금은 <b>성수의 판매·폐기·품절</b>로만 계산합니다. 제과는 여기에 더현대·신촌 납품출고(같은 요일 3회 중앙값)를 그대로 더하고, 제빵은 성수 몫만 적습니다.<br>납품 전용 품목(성수에서 안 팔고 납품만) = 올림( 납품출고 중앙값 ÷ (1 − ' + pct(c['목표폐기율']) + ') ), 제과만.') +
      sec(8, '작업량(공수)', '<b>작업량 = Σ(수량 × 원가시트 성수 공수)</b><br>평소 1인당 작업량 = 최근 28일 1인당 작업량의 중앙값<br>평소 대비 % = 작업량 ÷ 주방 인원 ÷ 평소 1인당' +
        (L.typical ? '<br><span class="cur">현재: 평소 1인당 ' + fmt(L.typical.median) + ' · 주방 ' + L.headcount + '명' + (A.basePct != null ? ' · 기본 ' + fmt(A.baseTotal) + ' (평소의 ' + A.basePct + '%)' : '') + '</span>' : '')) +
      sec(9, '공격 시나리오', '<b>한도 = 평소 1인당 작업량 × 주방 인원 × ' + pct(c['공격한도비율']) + '</b>' + (A.limit ? ' (현재 ' + fmt(A.limit) + ')' : '') + '<br>대상: 같은 유형 최근 기록에서 폐기 ' + c['품절폐기기준'] + '개 이상인 날이 없고 품절인 날이 2번 이상인 품목<br>순서: 공수당 공헌이익이 높은 순(같으면 품절이 이른 순)<br>추가 수량 = 시간당 판매 속도 × (20시 − 품절 시각), 속도 = 품절 전 판매량 ÷ (품절 시각 − 10시)<br>한 품목 상한 = 기본의 <b>+' + pct(c['공격품목증가상한']) + '</b><br>한도에 닿으면 멈추고, 기본이 이미 한도 이상이면 공격 = 기본' + (A.total ? '<br><span class="cur">현재: 공격 ' + fmt(A.total) + ' (평소의 ' + A.pct + '%) · 늘린 품목 ' + A.added + '개</span>' : '')) +
      sec(10, '목표 폐기율·행사 추가수량 (관리자 입력)', '관리자가 <b>생산 조정</b> 버튼에서 목표 폐기율과 행사 추가수량(날짜·품목·수량)을 입력하면 서버에 저장되어 <b>모든 접속자에게 같은 값</b>이 적용됩니다(새로고침이나 30초 안에 반영).<br>추가수량은 그 날짜 그 품목의 <b>성수 몫</b>에 그대로 더하고, 바꾼 내역은 기록으로 남습니다.<br>바꾸면 추천 수량은 바로 다시 계산되고, 공격형 증가분과 작업량 %는 <b>새벽 계산에서 확정</b>됩니다(그 전에는 "임시 재계산" 표시).') +
      sec(11, '더현대·신촌 몫 (현재 적용)', '제과·제빵 모두 <b>성수 주방이 만들어서 성수·더현대·신촌에서 팝니다.</b> 그래서 성수 주방이 만들 총량 = <b>성수 몫 + 더현대 몫 + 신촌 몫</b>입니다.<br>더현대·신촌 몫도 <b>성수와 같은 계산식</b>(5일 윈도, 품절 판정, 모두 품절이면 최대×1.1, 최근 보정, 날씨)을 그 매장의 판매·폐기로 적용합니다. 더현대가 직접 굽는 품목은 납품입고 비율만큼만 성수 몫으로 봅니다.<br>표의 큰 숫자는 총량이고, 작은 글씨가 성수/더현대/신촌 몫입니다. <b>수량 복사</b>는 성수 생산내역 시트 칸 값(제과는 납품 포함 합계, 제빵은 성수 몫만)입니다.<br>공격 시나리오도 세 매장의 이른 품절 품목을 후보로 보고, 늘린 수량은 성수 주방 공수 한도(' + pct(c['공격한도비율']) + ')에 함께 넣습니다.<br>이번 달 판매 기록이 없는 시트 줄은 표에서 숨기고, 판매는 있는데 추천이 없는 품목은 <b>특이사항 → 데이터 점검</b>에 모았습니다.') +
      sec(12, '데이터 수집(자동)', '<b>더현대·신촌(OKPOS)</b>: 매일 새벽 3시에 어제까지 빠진 날짜를 자동으로 받습니다.<br><b>성수(매직ERP)</b>: 웹 로그인으로 하루치 상품별 판매수량을 자동으로 받습니다(새벽 작업). 품목별 <b>시간대(품절 시각)</b>는 PC 앱에서만 나와서, 시간대 자료가 없는 날은 수량만 쓰고 품절 시각은 계산하지 못합니다.<br>구글 시트(생산·납품·폐기) 입력은 실시간이 아니라 <b>새벽 4시 실행</b> 때 반영됩니다.<br>화면 위 <b>판매 기준일</b>은 세 매장 중 가장 늦게 들어온 매장에 맞춥니다.');
    $('#fbody').innerHTML = html;
    $('#fdlg').classList.remove('hidden');
  }

  // ───── 시나리오(기본 → 공격) 요약 ─────
  function aggrCard(L) {
    const A = L && L.aggr;
    if (!A) return '';
    if (!A.limit) return '<div class="card" style="margin:0 0 10px"><b>공격 시나리오</b> <span class="na">' + esc(A.note) + '</span></div>';
    const row = (nm, total, pct, cls) => '<tr><td style="text-align:left">' + nm + '</td><td>' + fmt(total) + '</td><td><b class="' + cls + '">' + pct + '%</b></td></tr>';
    const hc = L.headcount;
    return '<div class="card" style="margin:0 0 10px"><b>시나리오 비교</b> <span class="note">(평소 = 최근 ' + (L.typical ? L.typical.days : '') + '일 1인당 공수 중앙값 ' + fmt(L.typical && L.typical.median) + ' = 100%)</span>' +
      '<table style="margin-top:6px"><thead><tr><th style="text-align:left">시나리오</th><th>총 작업량</th><th>1인당 공수(평소 대비, 주방 ' + hc + '명)</th></tr></thead><tbody>' +
      row('① 기본 (수요대로)', A.baseTotal, A.basePct, '') +
      row('② 공격 (평소 ' + Math.round(A.ratio * 100) + '% 한도)', A.total, A.pct, A.added ? 'up' : '') + '</tbody></table>' +
      '<div class="note" style="margin-top:4px">' + (A.added ? '공격은 폐기 적고 품절이 이른 품목 ' + A.added + '개를 늘렸습니다(품절 이후 남은 시간 × 시간당 판매 속도, 한도에 닿으면 멈춤). 늘린 품목은 아래 공격 칸에 표시됩니다.' : esc(A.note || '늘릴 품목이 없습니다.')) + '</div></div>';
  }

  // ───── 공수(작업량) 요약 ─────
  function laborCard(L) {
    const W = S.data.weather;
    const wline = W && W.note ? '<div class="card" style="margin:0 0 10px"><b>' + W.date.slice(5).replace('-', '/') + '(' + wd(W.date) + ') 날씨</b> ' + esc(W.note) + (W.factor < 1 ? ' <span class="note">(성수 판매분에만 적용, 납품분은 그대로)</span>' : '') + '</div>' : '';
    const M = S.data.model;
    const aline = M && M.adjust && M.adjust.length ? '<div class="card" style="margin:0 0 10px"><b>추가 조정</b> ' + M.adjust.map((x) => esc((x.item || '성수 전체') + ' ' + [x.qty ? (x.qty > 0 ? '+' : '') + x.qty + '개' : ''].filter(Boolean).join(' ') + (x.why ? ' (' + x.why + ')' : ''))).join(' · ') + '</div>' : '';
    if (!L) return wline + aline;
    const day = L.day.slice(5).replace('-', '/') + '(' + wd(L.day) + ')';
    if (!L.headcount) {
      return wline + aline + '<div class="card" style="margin:0 0 10px"><b>' + day + ' 작업량</b> 수요대로 만들면 총 공수 <b>' + fmt(L.totalRaw) + '</b> · 이 날 주방 근무표가 없어 한도를 계산하지 못했습니다.</div>';
    }
    let t = '<b>' + day + ' 작업량</b> 주방 ' + L.headcount + '명 · 수요대로 만들면 총 공수 <b>' + fmt(L.totalRaw) + '</b>';
    if (!L.limit) {
      t += ' · <span class="na">1인당 하루 공수(한도)가 아직 정해지지 않아 추천 수량은 조정하지 않았습니다.</span>';
      if (L.perPersonNow != null && L.typical) {
        const dv = Math.round((L.perPersonNow / L.typical.median - 1) * 100);
        t += '<div class="note">1인당 공수 <b>' + fmt(L.perPersonNow) + '</b> — 최근 ' + L.typical.days + '일 평소 중앙값 ' + fmt(L.typical.median) + '(범위 ' + fmt(L.typical.min) + '~' + fmt(L.typical.max) + ') 대비 <b class="' + (dv > 10 ? 'up' : '') + '">' + (dv > 0 ? '+' : '') + dv + '%</b>' + (dv > 10 ? ' · 평소보다 작업량이 많은 날입니다' : '') + '</div>';
      }
    }
    else {
      t += ' · 한도 ' + fmt(L.limit) + ' (1인당 ' + L.perPerson + ')';
      t += L.adjusted ? ' → <b class="down">공수 때문에 일부 줄여 ' + fmt(L.total) + '</b>' + (L.stillOver ? ' (최소 유지율 때문에 아직 한도 초과)' : '') : ' → 한도 안이라 줄이지 않았습니다.';
    }
    if (L.noInfo && L.noInfo.length) t += '<div class="note">공수 정보가 없어 계산에서 뺀 품목: ' + L.noInfo.map(esc).join(', ') + '</div>';
    t += '<div class="note">총 공수 = Σ 수량 × 공수(원가·공수 시트값, 품목 간 상대 난이도)</div>';
    return wline + aline + '<div class="card" style="margin:0 0 10px">' + t + '</div>';
  }

  function detail(i) {
    const rows = i.days.slice().reverse().map((x) => {
      if (!x.filled) return '<tr class="missing"><td>' + md(x.d) + '</td><td colspan="4">미입력 (공급 또는 폐기가 아직 비어 있음)</td></tr>';
      return '<tr><td>' + md(x.d) + '</td><td>' + fmt(x.supply) + '</td><td>' + fmt(x.sold) + '</td><td>' + fmt(x.waste) + '</td><td>' +
        (x.soldout === 'Y' ? '<span class="pill warn">품절</span>' : x.soldout === 'N' ? '' : '<span class="na">-</span>') + '</td></tr>';
    }).join('');
    const dow = wd(i.recoDay);
    const gname = { 0: '월~목', 1: '월~목', 2: '월~목', 3: '월~목', 4: '금', 5: '토·일', 6: '토·일' }[new Date(i.recoDay + 'T00:00:00').getDay() === 0 ? 6 : new Date(i.recoDay + 'T00:00:00').getDay() - 1];
    const brows = (i.recoBasis || []).map((b) => '<tr><td>' + md(b.d) + '</td><td>' + fmt(b.supply) + '</td><td>' + fmt(b.sold) + '</td><td>' + fmt(b.waste) + '</td><td>' + fmt(b.deliv) + '</td><td>' +
      (b.soldout === 'Y' ? '<span class="pill warn">품절</span>' : b.soldout === 'N' ? '' : '<span class="na">-</span>') + '</td><td><b>' + fmt(b.demand) + '</b></td></tr>').join('');
    const how = i.deliveryOnly
      ? '성수에서는 팔지 않고 <b>더현대·신촌에 납품하는 품목</b>입니다(두 매장 최근 14일 판매 ' + fmt(i.otherSold14) + '개). 같은 요일 최근 ' + (i.recoBasis || []).length + '회의 납품출고 중앙값 ' + fmt(i.recoDeliv) + '개를 목표 폐기율 ' + Math.round(((S.data.model || {}).wasteTarget || 0.05) * 100) + '%로 나눠 올렸습니다(÷(1−폐기율)).' + (i.recoWithDeliv ? '' : ' 제빵은 납품이 별도 탭이라 추천 수량이 없습니다.')
      : i.recoWithDeliv
      ? '제과 품목이라 시트 생산 칸에는 <b>더현대·신촌 납품분이 포함</b>됩니다. 추천 ' + fmt(i.recoRaw) + ' = 성수 판매분 ' + fmt(i.recoSungsu) + ' + 납품(같은 요일 중앙값) ' + fmt(i.recoDeliv) + '.'
      : '제빵 품목이라 시트 생산 칸에는 <b>성수 몫만</b> 적고 납품은 별도 탭에 적습니다.' + (i.recoDeliv > 0 ? ' 같은 요일 납품 중앙값은 ' + fmt(i.recoDeliv) + '개입니다.' : '');
    const basis = i.recoQty == null ? '<div class="card" style="margin:0 0 10px">같은 유형(' + gname + ') 자료가 2회 미만이라 추천 수량을 계산하지 못했습니다. 공급(생산·입고)이나 폐기가 비어 있거나 새 품목일 수 있습니다.</div>' :
      '<div class="card" style="margin:0 0 10px"><b>추천 ' + fmt(i.recoRaw) + '개는 이렇게 계산했습니다</b>' +
      '<div class="note" style="margin:4px 0 8px">같은 유형(' + gname + ') 최근 ' + i.recoBasis.length + '일의 “수요”로 계산합니다. 수요 = 품절 없던 날은 판매량 그대로, 품절 있던 날은 판매량과 품절 없던 날 평균 중 큰 값(모두 품절이면 그 기간 가장 많이 팔린 개수×1.1).</div>' +
      (i.recoShare != null && S.data.model && S.data.model.storeDemand != null
        ? '<div class="note" style="margin:0 0 8px"><b>① 성수 전체 예상 수요 ' + fmt(S.data.model.storeDemand) + '개</b> (같은 유형 전체 수요의 중앙값' + (S.data.model.trend && S.data.model.trend.adj ? ' × 최근 추세 ' + (S.data.model.trend.adj > 0 ? '+' : '') + (S.data.model.trend.adj * 100).toFixed(1) + '%' : '') + (S.data.model.weatherFactor < 1 ? ' × 날씨 ' + S.data.model.weatherFactor : '') + ') · <b>② 이 품목 비중 ' + i.recoShare + '%</b> → 예상 판매 ' + fmt(i.recoExpected) + '개 · <b>③ ÷(1−목표 폐기율 ' + Math.round(S.data.model.wasteTarget * 100) + '%)' + (i.recoAdjust ? ' × 추가 조정 ' + (i.recoAdjust > 0 ? '+' : '') + i.recoAdjust + '%' : '') + (i.recoAddQty ? ' ' + (i.recoAddQty > 0 ? '+' : '') + fmt(i.recoAddQty) + '개 추가' : '') + '</b> → 성수 몫 ' + fmt(i.recoSungsu) + '개</div>'
        : '<div class="note" style="margin:0 0 8px">전체 수요 비중을 구할 자료가 부족해 이 품목 자체 수요의 중앙값으로 계산했습니다.</div>') +
      '<div class="scroll"><table class="dtable"><thead><tr><th>날짜</th><th>공급</th><th>판매</th><th>폐기</th><th>납품출고</th><th>품절</th><th>수요로 본 값</th></tr></thead><tbody>' + brows + '</tbody></table></div></div>';
    return basis + '<div class="note" style="margin-bottom:6px">최근 28일 · 공급가액 ' + fmt(i.price) + ' · 원가 ' + fmt(i.cost) + '</div><div class="note" style="margin:0 0 8px">' + how + '</div>' +
      '<div class="scroll"><table class="dtable"><thead><tr><th>날짜</th><th>공급</th><th>판매</th><th>폐기</th><th>품절</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  // ───── 특이사항 ─────
  function renderIssues() {
    const types = Array.from(new Set(S.data.issues.map((i) => i.type)));
    const list = S.data.issues.filter((i) => !S.issueType || i.type === S.issueType);
    const open = list.filter((i) => !resolved(i.id)), done = list.filter((i) => resolved(i.id));
    $('#v-issues').innerHTML =
      '<div class="tools"><select id="itype"><option value="">전체 유형</option>' + types.map((t) => '<option' + (t === S.issueType ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' +
      '<span class="note" style="align-self:center">답이 필요한 것 ' + open.length + '건. 선택형으로 답하면 목록에서 바로 사라지고, 마스터 파일 반영은 다음 새벽 갱신에서 이뤄집니다.</span></div>' +
      open.map(issueCard).join('') || '<div class="card na">특이사항이 없습니다.</div>';
    const checks = S.data.checks || [];
    if (checks.length) {
      $('#v-issues').insertAdjacentHTML('afterbegin', '<div class="checks"><div class="ch"><b>데이터 점검</b> <span class="note">자동으로 찾은 이상한 입력 ' + checks.reduce((a, c) => a + c.rows.length, 0) + '건 (최근 14일)</span></div>' +
        checks.map((c) => '<details class="chk-d"><summary><b>' + esc(c.kind) + '</b> <span class="pill">' + c.rows.length + '건</span></summary><div class="note" style="margin:4px 0 6px">' + esc(c.desc) + '</div>' +
          '<table class="dtable"><tbody>' + c.rows.map((r) => '<tr><td style="white-space:nowrap">' + esc(r.item) + '</td><td style="text-align:left;white-space:normal">' + esc(r.text) + '</td></tr>').join('') + '</tbody></table></details>').join('') + '</div>');
    }
    $('#itype').onchange = (e) => { S.issueType = e.target.value; renderIssues(); };
    document.querySelectorAll('#v-issues .issue').forEach(bindIssue);
  }

  function issueCard(i) {
    const hist = S.answers.filter((a) => a.issueId === i.id);
    const res = resolved(i.id);
    const pill = res ? '<span class="pill ok">처리됨: ' + esc(CHOICE[res.choice]) + (res.target ? ' → ' + esc(res.target) : '') + '</span>'
      : (activeAnswers(i.id).length ? '<span class="pill wait">검토 대기</span>' : (i.isNew ? '<span class="pill new">신규</span>' : '<span class="pill warn">답 필요</span>'));
    const hh = hist.map((a) => '<div>' + esc(a.name) + ' · ' + esc((a.ts || '').slice(0, 16).replace('T', ' ')) + ' · <b>' + esc(CHOICE[a.choice] || a.choice) + '</b>' +
      (a.target ? ' → ' + esc(a.target) : '') + (a.memo ? ' — ' + esc(a.memo) : '') + ' <span class="pill">' + esc(a.status) + '</span>' +
      (a.status !== '취소' && !a.applied && (a.user === S.user.id || S.user.role === '관리자') ? ' <button class="btn ghost small" data-undo="' + esc(a.id) + '">되돌리기</button>' : '') + '</div>').join('');
    const names = '<datalist id="dl">' + S.data.itemNames.map((n) => '<option value="' + esc(n) + '">').join('') + '</datalist>';
    return '<div class="card issue" data-id="' + esc(i.id) + '"><h3>' + pill + ' ' + esc(i.question || ('[' + i.type + '] ' + i.store + ' · ' + i.name)) + '</h3>' +
      '<div class="why">근거: ' + esc(i.why) + ' · ' + esc(i.type) + ' · 처음 발견 ' + esc(i.first) + '</div>' +
      '<div class="hist">' + hh + '</div>' +
      '<div class="row"><select class="ch"><option value="">답변 선택…</option><option value="same">기존 품목과 같아요 (이름만 다름)</option><option value="discontinued">단종됐어요</option><option value="paused">잠시 단종(일시단종)이에요</option><option value="exclude">상품이 아니라서 집계에서 빼주세요</option><option value="free">직접 설명할게요 (검토 대기)</option></select>' +
      '<input type="text" class="tg hidden" list="dl" placeholder="연결할 품목(목록에서 선택)">' +
      '<textarea class="memo" rows="2" maxlength="1000" placeholder="메모(주관식은 필수)"></textarea>' +
      '<button class="btn send">답변 저장</button></div><div class="err"></div>' + names + '</div>';
  }

  function bindIssue(card) {
    const id = card.dataset.id, issue = S.data.issues.find((x) => x.id === id);
    const ch = $('.ch', card), tg = $('.tg', card), err = $('.err', card);
    ch.onchange = () => tg.classList.toggle('hidden', ch.value !== 'same');
    $('.send', card).onclick = async (ev) => {
      err.textContent = '';
      if (!ch.value) { err.textContent = '답변을 먼저 선택하세요.'; return; }
      ev.target.disabled = true;
      const r = await Api.call('answers.submit', { issueId: id, choice: ch.value, target: tg.value, memo: $('.memo', card).value, meta: { type: issue.type, store: issue.store, name: issue.name } });
      ev.target.disabled = false;
      if (!r.ok) { err.textContent = Api.msg(r.error); return; }
      await reloadAnswers();
    };
    card.querySelectorAll('[data-undo]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('이 답변을 취소할까요? (기록은 남습니다)')) return;
        const r = await Api.call('answers.undo', { answerId: b.dataset.undo });
        if (!r.ok) { err.textContent = Api.msg(r.error); return; }
        await reloadAnswers();
      };
    });
  }

  async function reloadAnswers() {
    const a = await Api.call('answers.list');
    if (a.ok) S.answers = a.answers;
    renderAll();
  }

  // ───── 공장 입고 ─────
  function renderFactory() {
    const rows = S.data.factory.slice().sort((a, b) => (a.d < b.d ? 1 : -1)).map((f) =>
      '<tr><td>' + md(f.d) + '</td><td>' + esc(f.cat) + '</td><td>' + esc(f.menu) + '</td><td>' + fmt(f.qty) + '</td><td style="white-space:normal;text-align:left" class="hide-m">' + esc(f.to) + '</td></tr>').join('');
    $('#v-factory').innerHTML = '<div class="note" style="margin:8px 0">청안 입고 기록(최근 28일). 소금빵 생지는 품목별로 쪼개지 않고 계열 합계로 보여줍니다.</div>' +
      '<div class="scroll"><table><thead><tr><th>입고일</th><th>분류</th><th>청안 메뉴</th><th>수량</th><th class="hide-m">쓰이는 판매 품목</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="na">입고 기록이 없습니다.</td></tr>') + '</tbody></table></div>';
  }

  // ───── 계정 관리(관리자) ─────
  async function renderAdmin() {
    const r = await Api.call('accounts.list');
    const el = $('#v-admin');
    if (!r.ok) { el.innerHTML = '<div class="card err">' + esc(Api.msg(r.error)) + '</div>'; return; }
    el.innerHTML = '<div class="scroll"><table><thead><tr><th>아이디</th><th>이름</th><th>구분</th><th>상태</th><th></th></tr></thead><tbody>' +
      r.accounts.map((a) => '<tr><td>' + esc(a.id) + '</td><td>' + esc(a.name) + '</td><td>' + esc(a.role) + '</td><td>' + (a.active ? '사용' : '중지') + (a.mustChange ? ' · 임시비번' : '') + '</td>' +
        '<td><button class="btn ghost small" data-reset="' + esc(a.id) + '">비번 초기화</button> <button class="btn ghost small" data-act="' + esc(a.id) + '" data-on="' + (a.active ? 0 : 1) + '">' + (a.active ? '중지' : '사용') + '</button></td></tr>').join('') +
      '</tbody></table></div>' +
      '<form class="card" id="addf"><b>계정 추가</b><div class="row"><input type="text" id="aid" placeholder="아이디(영소문자·숫자)"><input type="text" id="anm" placeholder="이름"><select id="arl"><option>매장</option><option>본사</option><option>관리자</option></select><input type="text" id="apw" placeholder="임시 비밀번호(8자 이상)"><button class="btn">추가</button></div><div class="err" id="aerr"></div></form>';
    $('#addf').onsubmit = async (e) => {
      e.preventDefault();
      const x = await Api.call('accounts.add', { id: $('#aid').value, name: $('#anm').value, role: $('#arl').value, tempPw: $('#apw').value });
      if (!x.ok) { $('#aerr').textContent = x.message || Api.msg(x.error); return; }
      renderAdmin();
    };
    el.querySelectorAll('[data-reset]').forEach((b) => b.onclick = async () => {
      const pw = prompt(b.dataset.reset + ' 의 새 임시 비밀번호(8자 이상)'); if (!pw) return;
      const x = await Api.call('accounts.reset', { id: b.dataset.reset, tempPw: pw }); alert(x.ok ? '초기화했습니다.' : Api.msg(x.error));
    });
    el.querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
      const x = await Api.call('accounts.active', { id: b.dataset.act, active: b.dataset.on === '1' });
      if (!x.ok) { alert(x.error === 'self' ? '본인 계정은 중지할 수 없습니다.' : Api.msg(x.error)); return; }
      renderAdmin();
    });
  }

  // ───── 공통 동작 ─────
  document.querySelectorAll('#tabs .tab').forEach((t) => {
    t.onclick = () => {
      S.tab = t.dataset.t;
      document.querySelectorAll('#tabs .tab').forEach((x) => x.classList.toggle('on', x === t));
      ['reco', 'items', 'issues', 'factory', 'admin'].forEach((k) => $('#v-' + k).classList.toggle('hidden', k !== S.tab));
    };
  });
  $('#fx').onclick = () => $('#fdlg').classList.add('hidden');
  $('#adjx').onclick = () => $('#adjdlg').classList.add('hidden');
  $('#adjdlg').onclick = (e) => { if (e.target.id === 'adjdlg') $('#adjdlg').classList.add('hidden'); };
  $('#fdlg').onclick = (e) => { if (e.target.id === 'fdlg') $('#fdlg').classList.add('hidden'); };
  $('#out').onclick = () => { Auth.clear(); location.replace('login.html'); };
  $('#pwbtn').onclick = () => $('#pwdlg').classList.remove('hidden');
  $('#pwx').onclick = () => $('#pwdlg').classList.add('hidden');
  $('#pwf').onsubmit = async (e) => {
    e.preventDefault();
    const r = await Api.call('auth.change', { oldPw: $('#op').value, newPw: $('#n1').value });
    if (!r.ok) { $('#pwerr').textContent = Api.msg(r.error); return; }
    Auth.set(r); $('#pwdlg').classList.add('hidden'); $('#op').value = $('#n1').value = '';
    alert('비밀번호를 변경했습니다.');
  };

  boot();
})();
