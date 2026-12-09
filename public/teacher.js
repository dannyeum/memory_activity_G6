// 교사 진행 화면
'use strict';
const $ = id => document.getElementById(id);
const STORE = 'lp.teacher.sessions';   // 이 기기에서 만든 세션 (관리 키 포함) — 이 기기 상태 복원용
const DRAFT = 'lp.teacher.items';      // 이 기기에서 준비 중인 문항
let defaults = [], draft = [], sess = null, A = null, liveConn = null, editItems = null;

const saved = () => { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } };
const saveList = l => localStorage.setItem(STORE, JSON.stringify(l.slice(0, 10)));
const admin = (path, opt = {}) => LP.api(`/api/admin/${sess.id}${path}`, { ...opt, headers: { 'x-admin-key': sess.key } });
const act = (action, extra = {}) => admin('/action', { method: 'POST', body: { action, ...extra } }).then(render).catch(e => LP.toast(e.message));

// ───────── 시작 화면 ─────────
let setupEditor;
async function showSetup() {
  liveConn && liveConn.stop(); liveConn = null; sess = null;
  $('liveTop').classList.add('hidden'); $('live').classList.add('hidden'); $('setup').classList.remove('hidden');
  history.replaceState(null, '', '/teacher');
  const d = await LP.api('/api/defaults');
  defaults = d.items;
  $('pinWrap').classList.toggle('hidden', !d.pinRequired);
  try { draft = JSON.parse(localStorage.getItem(DRAFT)); } catch { }
  if (!Array.isArray(draft) || !draft.length) draft = JSON.parse(JSON.stringify(defaults));
  setupEditor = Editor($('setupEditor'), () => draft, () => localStorage.setItem(DRAFT, JSON.stringify(draft)));
  setupEditor.render();
  const list = saved();
  $('prev').innerHTML = list.length ? `<h3 style="margin-top:1.4rem">이 기기에서 만든 세션</h3><div class="prev-list">${list.map((s, i) =>
    `<div class="item"><span><b>${LP.esc(s.title)}</b> <span class="muted">· 코드 ${s.code} · ${new Date(s.at).toLocaleString('ko-KR')}</span></span>
     <span><button class="btn ghost" data-resume="${i}">이어서 진행</button></span></div>`).join('')}</div>` : '';
  document.querySelectorAll('[data-resume]').forEach(b => b.onclick = () => startLive(list[+b.dataset.resume]));
}
$('btnCreate').onclick = async () => {
  try {
    $('btnCreate').disabled = true;
    const r = await LP.api('/api/sessions', { method: 'POST', body: { title: $('sTitle').value, pin: $('sPin').value, items: draft } });
    const s = { id: r.id, key: r.adminKey, code: r.code, title: $('sTitle').value, at: Date.now() };
    saveList([s, ...saved()]);
    startLive(s);
  } catch (e) { LP.toast(e.message); } finally { $('btnCreate').disabled = false; }
};
$('btnReset').onclick = () => { if (confirm('지금 준비한 문항을 기본 문항으로 바꿀까요?')) { draft = JSON.parse(JSON.stringify(defaults)); localStorage.setItem(DRAFT, JSON.stringify(draft)); setupEditor.render(); } };
$('btnExport').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ items: draft }, null, 2)], { type: 'application/json' }));
  a.download = '우리반-마지막한페이지-문항.json'; a.click();
};
$('fileImport').onchange = async e => {
  try { const d = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(d.items)) throw 0; draft = d.items; localStorage.setItem(DRAFT, JSON.stringify(draft)); setupEditor.render(); LP.toast('문항을 불러왔어요.'); }
  catch { LP.toast('문항 파일 형식이 아니에요.'); }
};

// ───────── 진행 화면 ─────────
function startLive(s) {
  sess = s;
  $('setup').classList.add('hidden'); $('live').classList.remove('hidden'); $('liveTop').classList.remove('hidden');
  history.replaceState(null, '', '/teacher#s=' + s.id);
  $('tCode').textContent = s.code;
  liveConn = LP.live({
    stream: `/api/admin/${s.id}/stream?key=${encodeURIComponent(s.key)}`,
    fetchState: () => admin(''),
    onState: render,
    onConn: ok => $('conn').className = 'dot ' + (ok ? 'on' : 'off'),
    onGone: () => { LP.toast('세션을 찾을 수 없어요. (삭제되었거나 권한이 없음)'); saveList(saved().filter(x => x.id !== s.id)); showSetup(); },
    pollMs: 5000
  });
}

function render(a) {
  if (!a || !a.items) return;
  A = a;
  $('tPart').textContent = a.participants;
  $('tCode').textContent = a.code;
  $('mEnd').classList.toggle('hidden', a.status !== 'live');
  $('mResume').classList.toggle('hidden', a.status === 'live');
  renderAgenda(a);
  renderControl(a);
}

function stateBadge(it, st) {
  if (it.type === 'talk') return st && st.card != null ? '<span class="st badge">카드</span>' : '';
  if (!st) return '';
  if (st.revealed) return '<span class="st badge revealed">공개</span>';
  if (st.phase === 'open') return '<span class="st badge open">투표 중</span>';
  if (st.phase === 'closed') return '<span class="st badge closed">마감</span>';
  return '';
}
function renderAgenda(a) {
  let lastStage = null;
  $('agenda').innerHTML = a.items.map((it, i) => {
    const st = a.states[it.id];
    const head = it.stage !== lastStage ? `<li class="stage-h">${LP.esc(it.stage)}</li>` : '';
    lastStage = it.stage;
    return head + `<li class="${i === a.current ? 'cur' : ''}"><button data-go="${i}"><span class="no">${i + 1}</span><span class="q" title="${LP.esc(it.question)}">${LP.esc(it.type === 'talk' ? '🎴 ' + it.question : it.type === 'quiz' ? '🔎 ' + (it.clues || []).join(' · ') : it.question)}</span>${stateBadge(it, st)}</button></li>`;
  }).join('');
  $('agenda').querySelectorAll('[data-go]').forEach(b => b.onclick = () => act('goto', { index: +b.dataset.go }));
}

function renderControl(a) {
  const it = a.items[a.current];
  const st = a.states[it.id];
  const t = st.tally;
  const ended = a.status !== 'live';
  const isLast = a.current >= a.items.length - 1;
  let steps = '';
  if (it.type === 'talk') {
    steps = `<div class="steps" style="grid-template-columns:1fr auto">
      <button class="step reveal" id="sDraw">🎴 카드 뽑기<small>교실 화면과 학생 화면에 함께 보여요</small></button>
      <button class="step next" id="sNext" ${isLast ? 'disabled' : ''}>다음 활동 ▶</button></div>`;
  } else {
    const label = it.type === 'cheer' ? ['응원 받기 열기', '받기 마감'] : ['투표 열기', '마감'];
    steps = `<div class="steps">
      <button class="step open" id="sOpen" ${st.phase === 'open' || ended ? 'disabled' : ''}>① ${st.phase === 'closed' ? '다시 열기' : label[0]}<small>학생 휴대폰에 버튼이 열려요</small></button>
      <button class="step close" id="sClose" ${st.phase !== 'open' ? 'disabled' : ''}>② ${label[1]}<small>더 이상 제출할 수 없어요</small></button>
      ${it.type === 'cheer'
        ? `<button class="step reveal" disabled>③ 승인한 문장만 공개<small>아래 목록에서 승인해요</small></button>`
        : `<button class="step reveal ${st.revealed ? 'on' : ''}" id="sReveal">③ ${st.revealed ? '결과 숨기기' : '결과 공개'}<small>${st.revealed ? '교실 화면에 공개 중' : '교실 화면에 막대그래프 표시'}</small></button>`}
      <button class="step next" id="sNext" ${isLast ? 'disabled' : ''}>다음 문항 ▶<small>${isLast ? '마지막 활동' : '투표 중이면 자동 마감'}</small></button></div>`;
  }

  let tallyHtml = '';
  if (it.type === 'talk') {
    const now = st.card;
    tallyHtml = `<div class="paper-card tally"><h3>대화 카드 ${it.cards.length}장</h3>
      <div class="talk-now">${now != null ? '💬 ' + LP.esc(it.cards[now]) : '아직 뽑은 카드가 없어요. [카드 뽑기]를 누르거나 아래에서 골라요.'}</div>
      <p class="muted small">학생은 자기 화면에서 다른 카드를 직접 뽑아 짝과 이야기할 수도 있어요.</p>
      <div class="cards-grid">${it.cards.map((c, i) => `<button data-card="${i}" class="${i === now ? 'now' : ''} ${st.cardHistory.includes(i) ? 'used' : ''}">${i + 1}. ${LP.esc(c)}</button>`).join('')}</div></div>`;
  } else {
    const kpis = `<div class="kpis"><span class="kpi"><b>${t.submitted}</b>/ ${a.participants}명 제출</span><span class="kpi"><b>${t.valid}</b>유효 응답</span><span class="kpi"><b>${t.skipped}</b>건너뜀</span>${a.participants > t.submitted ? `<span class="kpi"><b>${a.participants - t.submitted}</b>미응답</span>` : ''}</div>`;
    let body = '';
    if (it.type === 'poll' || it.type === 'quiz') body = t.submitted ? LP.barsHtml(it.options, t, { answer: it.type === 'quiz' ? it.answer : null }) : '<p class="muted">아직 제출이 없어요.</p>';
    if (it.type === 'order') body = `<ol>${it.events.map((e, i) => `<li>${LP.esc(e)} <span class="muted">— ${t.positionRight[i]}명이 이 자리에 놓음</span></li>`).join('')}</ol><p>모두 맞힌 학생 <b>${t.allRight}명</b> (${t.allRightPct}%)</p>`;
    if (it.type === 'cheer') {
      const list = a.cheers.filter(c => c.itemId === it.id);
      body = list.length ? `<div class="cheers">${list.map(c => `<div class="cheer ${c.status === 'approved' ? 'approved' : c.status === 'hidden' ? 'hidden-c' : ''}">
        <span>${LP.esc(c.text)}</span><span class="acts">${c.status !== 'approved' ? `<button class="btn ghost" data-cheer="${c.id}" data-st="approved">✔ 승인·공개</button>` : `<span class="badge open">공개 중</span>`}
        ${c.status !== 'hidden' ? `<button class="btn ghost" data-cheer="${c.id}" data-st="hidden">숨기기</button>` : ''}</span></div>`).join('')}</div>` : '<p class="muted">아직 받은 응원 문장이 없어요.</p>';
    }
    tallyHtml = `<div class="paper-card tally"><h3>🔒 교사만 보는 실시간 집계 ${st.revealed ? '<span class="badge revealed">교실 화면 공개 중</span>' : '<span class="badge">교실 화면에는 제출 수만 표시</span>'}</h3>${kpis}${body}
      <div class="navrow"><span class="muted small">${it.type === 'cheer' ? '승인한 문장만 교실 화면에 보여요. 이름이 들어간 문장은 숨겨 주세요.' : '비율은 건너뛴 응답을 뺀 유효 응답 기준이에요.'}</span><button class="btn ghost" id="sClear">이 문항 응답 지우기</button></div></div>`;
  }

  $('control').innerHTML = `<div class="paper-card cur-card">
      <div class="row between" style="align-items:center"><div><span class="badge">${a.current + 1} / ${a.items.length}</span> <span class="badge">${LP.esc(it.stage)}</span> <span class="badge">${LP.typeName[it.type]}</span> ${it.example ? '<span class="badge example">예시</span>' : ''} ${ended ? '<span class="badge closed">세션 종료됨</span>' : ''}</div>
      <div><button class="btn ghost" id="sPrev" ${a.current === 0 ? 'disabled' : ''}>◀ 이전</button></div></div>
      <div class="q">${LP.esc(it.question)}</div>
      ${it.type === 'quiz' ? `<p class="muted">단서: ${it.clues.map(LP.esc).join(' · ')} — 정답: <b>${LP.esc(it.options[it.answer])}</b> (교사만 보임)</p>` : ''}
      ${steps}
      ${it.followUps && it.followUps.length ? `<div class="follow"><b>결과를 본 뒤 나눌 질문</b><ul>${it.followUps.map(f => `<li>${LP.esc(f)}</li>`).join('')}</ul></div>` : ''}
    </div>${tallyHtml}`;

  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on('sOpen', () => act('open'));
  on('sClose', () => act('close'));
  on('sReveal', () => act(st.revealed ? 'hide' : 'reveal'));
  on('sNext', () => act('goto', { index: a.current + 1 }));
  on('sPrev', () => act('goto', { index: a.current - 1 }));
  on('sDraw', () => act('draw'));
  on('sClear', () => { if (confirm('이 문항의 응답을 모두 지울까요?')) act('clearItem'); });
  document.querySelectorAll('[data-card]').forEach(b => b.onclick = () => act('draw', { card: +b.dataset.card }));
  document.querySelectorAll('[data-cheer]').forEach(b => b.onclick = () => act('cheer', { id: b.dataset.cheer, status: b.dataset.st }));
}

// ───────── 상단 버튼·대화상자 ─────────
let base = location.origin;
LP.api('/api-base').then(r => base = r.base).catch(() => { });
const joinUrl = () => `${base}/j/${A ? A.code : sess.code}`;
$('btnQR').onclick = () => { $('qrImg').src = `/qr/${A.code}.svg`; $('qrCode').textContent = A.code; $('qrUrl').textContent = joinUrl(); $('dlgQR').showModal(); };
$('btnQRClose').onclick = () => $('dlgQR').close();
$('btnCopy').onclick = () => navigator.clipboard.writeText(joinUrl()).then(() => LP.toast('참여 링크를 복사했어요.'));
$('btnDisplay').onclick = () => window.open(`/display?c=${A.code}`, 'lp-display');
$('btnMenu').onclick = () => $('dlgMenu').showModal();
$('btnMenuClose').onclick = () => $('dlgMenu').close();
$('mEnd').onclick = () => { if (confirm('세션을 종료할까요? 학생은 더 이상 입장·제출할 수 없어요.')) { act('end'); $('dlgMenu').close(); } };
$('mResume').onclick = () => { act('resume'); $('dlgMenu').close(); };
$('mWipe').onclick = () => { if (confirm('모든 학생 응답, 응원 문장, 참여 기록을 지울까요? 되돌릴 수 없어요.')) { act('wipe'); $('dlgMenu').close(); } };
$('mDelete').onclick = async () => {
  if (!confirm('세션과 모든 응답을 서버에서 완전히 삭제할까요? 되돌릴 수 없어요.')) return;
  try { await admin('', { method: 'DELETE' }); saveList(saved().filter(x => x.id !== sess.id)); $('dlgMenu').close(); LP.toast('세션을 삭제했어요.'); showSetup(); } catch (e) { LP.toast(e.message); }
};
$('mTeacherLink').onclick = () => navigator.clipboard.writeText(`${base}/teacher#s=${sess.id}&k=${sess.key}`).then(() => LP.toast('교사 링크를 복사했어요. 학생에게 보내지 마세요.'));
$('mLeave').onclick = () => { $('dlgMenu').close(); showSetup(); };

// 진행 중 문항 편집
$('btnTab').onclick = () => {
  editItems = JSON.parse(JSON.stringify(A.items));
  $('live').classList.add('editing'); $('liveEditWrap').classList.remove('hidden');
  Editor($('liveEditor'), () => editItems, () => { }).render();
};
const closeEdit = () => { $('live').classList.remove('editing'); $('liveEditWrap').classList.add('hidden'); editItems = null; };
$('btnEditCancel').onclick = closeEdit;
$('btnEditSave').onclick = async () => {
  try { render(await admin('/items', { method: 'PUT', body: { items: editItems } })); closeEdit(); LP.toast('문항을 저장했어요.'); }
  catch (e) { LP.toast(e.message); }
};

// ───────── 시작 ─────────
(function boot() {
  const h = new URLSearchParams(location.hash.slice(1));
  const id = h.get('s'), key = h.get('k');
  if (id && key) { // 다른 기기용 교사 링크로 들어온 경우
    LP.api(`/api/admin/${id}`, { headers: { 'x-admin-key': key } }).then(a => {
      const s = { id, key, code: a.code, title: a.title, at: a.createdAt };
      saveList([s, ...saved().filter(x => x.id !== id)]); startLive(s);
    }).catch(() => { LP.toast('교사 링크가 올바르지 않아요.'); showSetup(); });
    return;
  }
  const s = id && saved().find(x => x.id === id);
  s ? startLive(s) : showSetup();
})();
