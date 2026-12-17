// 대시보드 화면. 데이터는 로그인 후 서버(data.get)에서만 받는다. 화면에 넣는 문자열은 모두 esc() 처리.
(function () {
  const $ = (s, el) => (el || document).querySelector(s);
  const S = { data: null, answers: [], user: null, tab: 'reco', open: {}, q: '', popOnly: false, issueType: '' };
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
    renderBanner();
    renderAll();
  }

  function renderBanner() {
    const d = S.data;
    $('#banner').innerHTML =
      '<div><b>입력 기준일 ' + esc(d.inputEnd) + '</b> <span>(공급·폐기·추천 계산 기준, 이후는 미입력)</span></div>' +
      '<div><b>판매 기준일 ' + esc(d.salesEnd) + '</b> <span>(인기상품 기준)</span></div>' +
      '<div><span>데이터 갱신 ' + esc(d.generated) + ' · ' + esc(d.start) + '부터</span></div>';
  }

  function openIssues() {
    return S.data.issues.filter((i) => !resolved(i.id));
  }
  function activeAnswers(id) { return S.answers.filter((a) => a.issueId === id && a.status !== '취소'); }
  function resolved(id) { return activeAnswers(id).find((a) => a.choice !== 'free'); }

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
    const d = S.data;
    const by = {};
    d.items.forEach((i) => { by[i.name] = i; });
    const used = new Set();
    const rows = (d.sheetRows || []).map((r) => {
      const it = by[r.item];
      if (it) used.add(it.name);
      return { r, it };
    });
    const extra = d.items.filter((i) => !used.has(i.name) && i.recoQty != null);   // 시트에 줄이 없는 품목(새 품목 등)은 맨 아래
    const day = d.items.find((i) => i.recoDay);
    const dayTxt = day ? md(day.recoDay) : '';
    const secRows = (sec) => rows.filter((x) => x.r.sec === sec);
    const line = (no, name, it, sub) => {
      if (!it || it.recoQty == null) {
        return '<tr class="rr off"><td class="no">' + no + '</td><td class="nm">' + esc(name) + '</td><td class="q">-</td><td class="q ag">-</td><td class="sub">' + (it ? '자료 부족' : '') + '</td></tr>';
      }
      const diff = it.recoAvgSupply == null ? null : Math.round(it.recoQty - it.recoAvgSupply);
      const tags = (it.deliveryOnly ? '<span class="pill wait">납품 전용</span> ' : '') +
        (it.recoCut ? '<span class="pill warn" title="공수 한도 때문에 줄임">공수 -' + fmt(it.recoCut) + '</span> ' : '') +
        (it.recoAddQty ? '<span class="pill ok">추가 +' + fmt(it.recoAddQty) + '</span> ' : '');
      return '<tr class="rr"><td class="no">' + no + '</td><td class="nm">' + (it.popular ? '<span class="star">★</span> ' : '') + esc(name) + '</td>' +
        '<td class="q">' + fmt(it.recoQty) + '</td>' +
        '<td class="q ag' + (it.aggrAdd ? ' up' : '') + '"' + (it.aggrWhy ? ' title="' + esc(it.aggrWhy) + '"' : '') + '>' + fmt(it.aggrQty != null ? it.aggrQty : it.recoQty) + '</td>' +
        '<td class="sub">' + (it.aggrAdd ? '<span class="pill ok" title="' + esc(it.aggrWhy) + '">공격 +' + fmt(it.aggrAdd) + '</span> <span class="note">' + esc(it.aggrWhy) + '</span><br>' : '') + tags + (diff == null ? '' : '<span class="note">평균 공급 ' + fmt(Math.round(it.recoAvgSupply)) + ' 대비 </span><b class="' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '">' + (diff > 0 ? '+' : '') + diff + '</b>') + '</td></tr>';
    };
    const block = (sec, title) => {
      const rs = secRows(sec);
      if (!rs.length) return '';
      return '<div class="recosec"><div class="rechead"><b>' + title + '</b>' +
        '<button class="btn ghost small" data-copy="' + sec + '">수량 복사 (시트 붙여넣기용)</button></div>' +
        '<table class="recotable"><thead><tr><th></th><th></th><th>기본</th><th>공격</th><th></th></tr></thead><tbody>' + rs.map((x) => line(x.r.no, x.r.sheet, x.it)).join('') + '</tbody></table></div>';
    };
    $('#v-reco').innerHTML = '<div class="note" style="margin:0 0 6px">ETF 성수 생산내역 시트와 같은 순서입니다 · 추천 대상일 <b>' + esc(dayTxt) + '</b> · 총 수량(제과는 더현대·신촌 납품 포함) · 참고값</div>' +
      laborCard(d.labor) + aggrCard(d.labor) +
      '<div class="recowrap">' + block('제빵', '제빵류') + block('제과', '제과류') + '</div>' +
      (extra.length ? '<div class="recosec"><div class="rechead"><b>시트에 줄이 없는 품목</b></div><table class="recotable"><tbody>' +
        extra.map((i) => line('', i.name, i)).join('') + '</tbody></table></div>' : '');
    document.querySelectorAll('#v-reco [data-copy]').forEach((b) => {
      b.onclick = async () => {
        const txt = secRows(b.dataset.copy).map((x) => (x.it && x.it.recoQty != null ? x.it.recoQty : '')).join('\n');
        try { await navigator.clipboard.writeText(txt); b.textContent = '복사했습니다'; } catch (e) { window.prompt('아래 값을 복사하세요', txt); }
        setTimeout(() => { b.textContent = '수량 복사 (시트 붙여넣기용)'; }, 1500);
      };
    });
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
      '<span class="note" style="align-self:center">답이 필요한 것 ' + open.length + '건 · 처리됨 ' + done.length + '건. 선택형 답은 바로 표시되고, 마스터 파일 반영은 다음 새벽 갱신에서 이뤄집니다.</span></div>' +
      open.concat(done).map(issueCard).join('') || '<div class="card na">특이사항이 없습니다.</div>';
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
