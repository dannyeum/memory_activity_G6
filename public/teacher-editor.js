// 문항 편집기 — 시작 화면과 진행 중 편집에서 함께 사용
'use strict';

window.Editor = function Editor(container, getItems, onChange) {
  const open = new Set();
  const lines = a => (a || []).join('\n');
  const split = v => v.split('\n').map(x => x.trim()).filter(Boolean);
  const newItem = type => {
    const base = { id: 'item-' + Math.random().toString(36).slice(2, 8), type, stage: '', question: '', followUps: [], example: false, minutes: 2 };
    if (type === 'poll') Object.assign(base, { stage: '추억 투표와 이야기', question: '새 투표 질문', options: ['선택지 1', '선택지 2', '다른 것'] });
    if (type === 'quiz') Object.assign(base, { stage: '추억 퀴즈', question: '단서를 보고 어떤 일이었는지 맞혀 봐!', clues: ['단서 1', '단서 2'], options: ['정답', '오답 1', '오답 2'], answer: 0, example: true });
    if (type === 'order') Object.assign(base, { stage: '추억 퀴즈', question: '일어난 순서대로 배열해 봐!', events: ['첫 번째 일', '두 번째 일', '세 번째 일'], example: true });
    if (type === 'talk') Object.assign(base, { stage: '짝 대화', question: '대화 카드를 뽑고 짝과 이야기해요.', cards: ['새 대화 카드'] });
    if (type === 'cheer') Object.assign(base, { stage: '졸업 응원', question: '친구들에게 전하고 싶은 말을 한 문장으로 나눠요.' });
    return base;
  };

  function field(label, key, value, { area = false, full = false, hint = '' } = {}) {
    const tag = area ? `<textarea data-k="${key}">${LP.esc(value)}</textarea>` : `<input data-k="${key}" value="${LP.esc(value)}">`;
    return `<label class="field ${full ? 'full' : ''}">${label}${hint ? ` <span class="muted small" style="font-weight:400">${hint}</span>` : ''}${tag}</label>`;
  }

  function render() {
    const items = getItems();
    container.innerHTML = `<div class="ed-list">${items.map((it, i) => `
      <details class="ed-item" data-i="${i}" ${open.has(it.id) ? 'open' : ''}>
        <summary><span class="no">${i + 1}</span><span class="badge">${LP.typeName[it.type]}</span><span class="sum-q">${it.example ? '<span class="badge example">예시</span> ' : ''}${LP.esc(it.question)}</span>
          <span class="ed-tools"><button data-act="up" title="위로" ${i === 0 ? 'disabled' : ''}>▲</button><button data-act="down" title="아래로" ${i === items.length - 1 ? 'disabled' : ''}>▼</button>
          <button data-act="dup" title="복제">⧉</button><button data-act="del" title="삭제">✕</button></span></summary>
        <div class="ed-body">
          ${field('활동 단계', 'stage', it.stage)}
          <label class="field">종류<select data-k="type">${Object.entries(LP.typeName).map(([k, v]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          ${field('질문', 'question', it.question, { full: true })}
          ${it.type === 'poll' || it.type === 'quiz' ? field('선택지', 'options', lines(it.options), { area: true, hint: '한 줄에 하나 (2~8개)' }) : ''}
          ${it.type === 'quiz' ? field('단서', 'clues', lines(it.clues), { area: true, hint: '한 줄에 하나' }) + `<label class="field">정답<select data-k="answer">${(it.options || []).map((o, j) => `<option value="${j}" ${j === it.answer ? 'selected' : ''}>${j + 1}. ${LP.esc(o)}</option>`).join('')}</select></label>` : ''}
          ${it.type === 'order' ? field('사건 (올바른 순서대로)', 'events', lines(it.events), { area: true, hint: '학생에게는 섞여서 보여요' }) : ''}
          ${it.type === 'talk' ? field('대화 카드', 'cards', lines(it.cards), { area: true, full: true, hint: '한 줄에 한 장' }) : ''}
          ${field('결과를 본 뒤 나눌 질문', 'followUps', lines(it.followUps), { area: true, full: it.type !== 'poll' && it.type !== 'quiz', hint: '한 줄에 하나' })}
          <label class="field full" style="display:flex;gap:.5rem;align-items:center"><input type="checkbox" data-k="example" ${it.example ? 'checked' : ''}> ‘예시’ 표시 (실제 있었던 일로 바꾸면 해제)</label>
        </div>
      </details>`).join('')}</div>
      <div class="ed-add"><span class="muted">활동 추가:</span>${Object.entries(LP.typeName).map(([k, v]) => `<button class="btn ghost" data-add="${k}">＋ ${v}</button>`).join('')}</div>`;

    container.querySelectorAll('details').forEach(d => d.addEventListener('toggle', () => {
      const id = getItems()[+d.dataset.i].id; d.open ? open.add(id) : open.delete(id);
    }));
    container.querySelectorAll('[data-act]').forEach(b => b.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      const items = getItems(); const i = +b.closest('details').dataset.i;
      if (b.dataset.act === 'up') [items[i - 1], items[i]] = [items[i], items[i - 1]];
      if (b.dataset.act === 'down') [items[i + 1], items[i]] = [items[i], items[i + 1]];
      if (b.dataset.act === 'dup') { const c = JSON.parse(JSON.stringify(items[i])); c.id = 'item-' + Math.random().toString(36).slice(2, 8); items.splice(i + 1, 0, c); }
      if (b.dataset.act === 'del') { if (items.length <= 1) return LP.toast('활동이 하나 이상 있어야 해요.'); if (!confirm(`“${items[i].question}” 활동을 삭제할까요?`)) return; items.splice(i, 1); }
      onChange(); render();
    });
    container.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
      const it = newItem(b.dataset.add); getItems().push(it); open.add(it.id); onChange(); render();
    });
    container.querySelectorAll('[data-k]').forEach(el => {
      const ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const it = getItems()[+el.closest('details').dataset.i]; const k = el.dataset.k;
        if (k === 'example') it.example = el.checked;
        else if (k === 'answer') it.answer = +el.value;
        else if (k === 'type') { const fresh = newItem(el.value); Object.assign(it, { ...fresh, id: it.id, question: it.question, stage: fresh.stage }); onChange(); return render(); }
        else if (['options', 'clues', 'events', 'cards', 'followUps'].includes(k)) {
          it[k] = split(el.value);
          if (k === 'options' && it.type === 'quiz' && it.answer >= it.options.length) it.answer = 0;
        } else it[k] = el.value;
        if (k === 'question') el.closest('details').querySelector('.sum-q').textContent = el.value;
        onChange();
        if (k === 'options' && it.type === 'quiz') { // 정답 목록 갱신
          const sel = el.closest('details').querySelector('select[data-k="answer"]');
          sel.innerHTML = it.options.map((o, j) => `<option value="${j}" ${j === it.answer ? 'selected' : ''}>${j + 1}. ${LP.esc(o)}</option>`).join('');
        }
      });
    });
  }
  return { render };
};
