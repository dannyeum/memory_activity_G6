// 공통: 실시간 상태 받기 (SSE + 주기 점검 폴백), 작은 도우미
'use strict';

window.LP = {
  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },
  toast(msg, ms = 2600) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.add('hidden'), ms);
  },
  async api(path, { method = 'GET', body, headers = {} } = {}) {
    const res = await fetch(path, {
      method, cache: 'no-store',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    let data = {};
    try { data = await res.json(); } catch { }
    if (!res.ok) { const e = new Error(data.error || `오류 (${res.status})`); e.status = res.status; throw e; }
    return data;
  },
  /**
   * 실시간 상태 구독. 서버가 보낸 version이 같거나 클 때만 화면에 반영합니다.
   * @param {{stream:string, fetchState:()=>Promise<any>, onState:(s:any)=>void, onConn?:(ok:boolean)=>void, onGone?:()=>void, pollMs?:number}} o
   */
  live(o) {
    let es = null, last = -1, alive = true;
    const conn = ok => o.onConn && o.onConn(ok);
    const apply = s => { if (!s) return; if (typeof s.version !== 'number' || s.version >= last) { last = s.version ?? last; o.onState(s); } };
    const refresh = () => o.fetchState().then(s => { apply(s); }).catch(e => { if (e.status === 404 || e.status === 403) { o.onGone && o.onGone(e); } else conn(false); });
    function open() {
      if (!alive) return;
      if (es) es.close();
      es = new EventSource(o.stream);
      es.addEventListener('state', e => { conn(true); apply(JSON.parse(e.data)); });
      es.addEventListener('gone', () => { alive = false; es.close(); o.onGone && o.onGone(); });
      es.onopen = () => conn(true);
      es.onerror = () => { conn(false); if (es.readyState === EventSource.CLOSED) setTimeout(open, 3000); };
    }
    open();
    const timer = setInterval(() => { if (!alive) return clearInterval(timer); refresh(); if (es && es.readyState === EventSource.CLOSED) open(); }, o.pollMs || 8000);
    window.addEventListener('online', () => { refresh(); open(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); if (es && es.readyState !== EventSource.OPEN) open(); } });
    return { refresh, stop() { alive = false; es && es.close(); clearInterval(timer); } };
  },
  // 결과 막대그래프 HTML (유효 응답 기준 비율)
  barsHtml(options, r, { answer = null } = {}) {
    return `<div class="bars">${options.map((o, i) => {
      const cls = ['bar', r.top && r.top.includes(i) ? 'lead' : '', answer === i ? 'answer' : ''].join(' ');
      const w = r.pct[i];
      return `<div class="${cls}"><div class="label">${answer === i ? '✅ ' : ''}${LP.esc(o)}</div>
        <div class="track"><div class="fill" style="width:${w}%"></div></div>
        <div class="num">${r.counts[i]}표 · ${r.pct[i]}%</div></div>`;
    }).join('')}</div>`;
  },
  typeName: { poll: '투표', talk: '짝 대화', quiz: '추억 퀴즈', order: '순서 맞추기', cheer: '졸업 응원' }
};
