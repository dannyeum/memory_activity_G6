// 우리 반, 마지막 한 페이지 — 실시간 학급 투표 서버
// Node.js 18+ 내장 모듈 + qrcode 패키지만 사용합니다.
// 실시간 전송: Server-Sent Events(SSE) + 클라이언트 주기 점검(폴백)
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const DEFAULT_ITEMS = require('./default-content');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const TEACHER_PIN = process.env.TEACHER_PIN || '';           // 설정하면 세션 만들 때 PIN 필요
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'sessions.json');
const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS || 48); // 지난 세션 자동 삭제
const PUBLIC_DIR = path.join(__dirname, 'public');

const LIMITS = { items: 40, options: 8, cards: 30, clues: 6, events: 8, text: 120, cheer: 80, participants: 300 };

// ───────────────────────── 저장소 ─────────────────────────
/** @type {Map<string, any>} */
const sessions = new Map();     // id -> session
const codeIndex = new Map();    // 입장 코드 -> id

function loadData() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    for (const s of raw.sessions || []) { sessions.set(s.id, s); codeIndex.set(s.code, s.id); }
    console.log(`[data] ${sessions.size}개 세션을 불러왔습니다.`);
  } catch (e) { if (e.code !== 'ENOENT') console.error('[data] 불러오기 실패', e.message); }
}
let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ sessions: [...sessions.values()] }));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) { console.error('[data] 저장 실패', e.message); }
  }, 400);
}
function purgeOld() {
  const cutoff = Date.now() - SESSION_TTL_HOURS * 3600e3;
  for (const s of sessions.values()) if (s.updatedAt < cutoff) deleteSession(s);
}
function deleteSession(s) {
  sessions.delete(s.id); codeIndex.delete(s.code);
  for (const c of streams.get(s.id) || []) { send(c, 'gone', {}); c.res.end(); }
  streams.delete(s.id);
  scheduleSave();
}

// ───────────────────────── 유틸 ─────────────────────────
const rid = (n = 16) => crypto.randomBytes(n).toString('base64url');
function newCode() {
  for (let i = 0; i < 1000; i++) {
    const c = String(crypto.randomInt(10000, 100000)); // 5자리 숫자
    if (!codeIndex.has(c)) return c;
  }
  throw new Error('입장 코드를 만들 수 없습니다.');
}
function safeEq(a, b) {
  const A = Buffer.from(String(a || '')), B = Buffer.from(String(b || ''));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
const str = (v, max = LIMITS.text) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const strList = (arr, maxN, maxLen = LIMITS.text) =>
  (Array.isArray(arr) ? arr : []).map(v => str(v, maxLen)).filter(Boolean).slice(0, maxN);
function shuffledPerm(n) {
  const p = [...Array(n).keys()];
  for (let tries = 0; tries < 10; tries++) {
    for (let i = n - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [p[i], p[j]] = [p[j], p[i]]; }
    if (n < 2 || p.some((v, i) => v !== i)) break; // 정답 순서 그대로 나오지 않게
  }
  return p;
}

// 교사가 보낸 활동 목록을 검사·정리
function sanitizeItems(input) {
  if (!Array.isArray(input) || input.length === 0) throw httpErr(400, '활동이 하나 이상 있어야 합니다.');
  const used = new Set();
  return input.slice(0, LIMITS.items).map((raw, i) => {
    const type = ['poll', 'talk', 'quiz', 'order', 'cheer'].includes(raw.type) ? raw.type : 'poll';
    let id = str(raw.id, 40).replace(/[^\w-]/g, '') || `item-${rid(4)}`;
    while (used.has(id)) id = `${id}-${rid(2)}`;
    used.add(id);
    const it = {
      id, type,
      stage: str(raw.stage, 30) || '활동',
      minutes: Math.max(0, Math.min(60, Number(raw.minutes) || 0)),
      question: str(raw.question) || `${i + 1}번 활동`,
      followUps: strList(raw.followUps, 5),
      example: !!raw.example
    };
    if (type === 'poll' || type === 'quiz') {
      it.options = strList(raw.options, LIMITS.options, 40);
      if (it.options.length < 2) throw httpErr(400, `“${it.question}”에는 선택지가 2개 이상 필요합니다.`);
    }
    if (type === 'quiz') {
      it.clues = strList(raw.clues, LIMITS.clues, 40);
      const a = Number(raw.answer);
      it.answer = Number.isInteger(a) && a >= 0 && a < it.options.length ? a : 0;
    }
    if (type === 'order') {
      it.events = strList(raw.events, LIMITS.events, 40);
      if (it.events.length < 2) throw httpErr(400, `“${it.question}”에는 사건이 2개 이상 필요합니다.`);
    }
    if (type === 'talk') {
      it.cards = strList(raw.cards, LIMITS.cards);
      if (it.cards.length < 1) throw httpErr(400, '대화 카드가 1장 이상 필요합니다.');
    }
    return it;
  });
}
const contentKey = it => JSON.stringify([it.type, it.options, it.answer, it.events]);

function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

// ───────────────────────── 세션 상태 ─────────────────────────
function itemState(s, it) {
  if (!s.itemState[it.id]) {
    s.itemState[it.id] = { phase: 'ready', revealed: false, card: null, cardHistory: [] };
    if (it.type === 'order') s.itemState[it.id].perm = shuffledPerm(it.events.length);
  }
  return s.itemState[it.id];
}
function touch(s) { s.version++; s.updatedAt = Date.now(); scheduleSave(); broadcast(s); }

function tally(s, it) {
  const votes = s.votes[it.id] || {};
  const entries = Object.values(votes);
  const submitted = entries.length;
  const skipped = entries.filter(v => v.choice === 'skip').length;
  const valid = submitted - skipped;
  const out = { submitted, skipped, valid };
  if (it.type === 'poll' || it.type === 'quiz') {
    const counts = it.options.map(() => 0);
    for (const v of entries) if (Number.isInteger(v.choice)) counts[v.choice]++;
    out.counts = counts;
    out.pct = counts.map(c => (valid ? Math.round((c / valid) * 1000) / 10 : 0));
    const max = Math.max(0, ...counts);
    out.top = max > 0 ? counts.map((c, i) => (c === max ? i : -1)).filter(i => i >= 0) : [];
    if (it.type === 'quiz') out.answer = it.answer;
  }
  if (it.type === 'order') {
    const n = it.events.length;
    const pos = Array(n).fill(0); let allRight = 0;
    for (const v of entries) if (Array.isArray(v.choice)) {
      let ok = true;
      v.choice.forEach((e, i) => { if (e === i) pos[i]++; else ok = false; });
      if (ok) allRight++;
    }
    out.allRight = allRight;
    out.allRightPct = valid ? Math.round((allRight / valid) * 1000) / 10 : 0;
    out.positionRight = pos;
    out.events = it.events;
  }
  if (it.type === 'cheer') {
    out.pending = s.cheers.filter(c => c.itemId === it.id && c.status === 'pending').length;
  }
  return out;
}

// 학생·교실 화면에 보내는 공개 정보 (정답·개별 응답·응답자 정보 없음)
function publicView(s) {
  const it = s.items[s.current];
  const st = it ? itemState(s, it) : null;
  const view = {
    code: s.code, title: s.title, status: s.status, version: s.version,
    index: s.current, total: s.items.length,
    participants: Object.keys(s.participants).length
  };
  if (!it) return view;
  const item = { id: it.id, type: it.type, stage: it.stage, question: it.question, followUps: it.followUps, example: it.example };
  if (it.type === 'poll' || it.type === 'quiz') item.options = it.options;
  if (it.type === 'quiz') item.clues = it.clues;
  if (it.type === 'order') item.events = st.perm.map(i => ({ key: i, text: it.events[i] }));
  if (it.type === 'talk') { item.card = st.card == null ? null : it.cards[st.card]; item.cardNo = st.card; item.cardCount = it.cards.length; item.cards = it.cards; }
  view.item = item;
  view.phase = st.phase;
  view.revealed = st.revealed;
  const t = tally(s, it);
  view.counts = { submitted: t.submitted };
  if (st.revealed) view.results = t;          // 교사가 공개한 뒤에만 결과 포함
  if (it.type === 'cheer') {
    view.cheers = s.cheers.filter(c => c.itemId === it.id && c.status === 'approved').map(c => ({ id: c.id, text: c.text }));
  }
  return view;
}
function studentView(s, token) {
  const v = publicView(s);
  const it = s.items[s.current];
  v.joined = !!(token && s.participants[token]);
  if (it && v.joined) {
    const mine = (s.votes[it.id] || {})[token];
    v.my = mine ? { submitted: true, choice: mine.choice } : { submitted: false };
    if (it.type === 'cheer' && mine && mine.choice !== 'skip') {
      const c = s.cheers.find(x => x.itemId === it.id && x.token === token);
      if (c) v.my.text = c.text, v.my.cheerStatus = c.status;
    }
  }
  return v;
}
function adminView(s) {
  return {
    id: s.id, code: s.code, title: s.title, status: s.status, version: s.version,
    current: s.current, createdAt: s.createdAt,
    participants: Object.keys(s.participants).length,
    items: s.items,
    states: Object.fromEntries(s.items.map(it => [it.id, { ...itemState(s, it), tally: it.type === 'talk' ? null : tally(s, it) }])),
    cheers: s.cheers.map(c => ({ id: c.id, itemId: c.itemId, text: c.text, status: c.status, at: c.at })),
    public: publicView(s)
  };
}

// ───────────────────────── 실시간(SSE) ─────────────────────────
const streams = new Map(); // sessionId -> Set<{res, kind, token}>
function send(c, event, data) {
  try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* 끊긴 연결 */ }
}
const pending = new Set();
function broadcast(s) {
  if (pending.has(s.id)) return;
  pending.add(s.id);
  setTimeout(() => {            // 짧은 시간 안의 변경을 묶어서 한 번만 전송
    pending.delete(s.id);
    if (!sessions.has(s.id)) return;
    let pub = null, adm = null;
    for (const c of streams.get(s.id) || []) {
      if (c.kind === 'admin') send(c, 'state', adm ||= adminView(s));
      else if (c.kind === 'student') send(c, 'state', studentView(s, c.token));
      else send(c, 'state', pub ||= publicView(s));
    }
  }, 60);
}
function openStream(req, res, s, kind, token) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 2000\n\n');
  const c = { res, kind, token };
  if (!streams.has(s.id)) streams.set(s.id, new Set());
  streams.get(s.id).add(c);
  send(c, 'state', kind === 'admin' ? adminView(s) : kind === 'student' ? studentView(s, token) : publicView(s));
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch { } }, 15000);
  req.on('close', () => { clearInterval(hb); streams.get(s.id)?.delete(c); });
}

// ───────────────────────── 요청 처리 ─────────────────────────
function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req, max = 200_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', ch => { size += ch.length; if (size > max) { reject(httpErr(413, '요청이 너무 큽니다.')); req.destroy(); } else chunks.push(ch); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(httpErr(400, '잘못된 요청 형식입니다.')); }
    });
    req.on('error', reject);
  });
}
function baseUrl(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket.encrypted ? 'https' : 'http');
  const host = (req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

// 간단한 요청 제한 (입장·제출 남용 방지)
const buckets = new Map();
function rateLimit(req, key, perMin) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const k = `${key}:${ip}`; const now = Date.now();
  const b = buckets.get(k) || { n: 0, t: now };
  if (now - b.t > 60_000) { b.n = 0; b.t = now; }
  b.n++; buckets.set(k, b);
  if (b.n > perMin) throw httpErr(429, '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now - b.t > 120_000) buckets.delete(k); }, 60_000).unref();

function getByCode(code) {
  const s = sessions.get(codeIndex.get(String(code || '')));
  if (!s) throw httpErr(404, '입장 코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.');
  return s;
}
function requireAdmin(req, url, id) {
  const s = sessions.get(id);
  const key = req.headers['x-admin-key'] || url.searchParams.get('key');
  if (!s || !safeEq(key, s.adminKey)) throw httpErr(403, '교사 권한이 없습니다.');
  return s;
}

async function api(req, res, url) {
  const p = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const m = req.method;

  // 기본 문항
  if (m === 'GET' && p[1] === 'defaults') return json(res, 200, { items: DEFAULT_ITEMS, pinRequired: !!TEACHER_PIN });

  // 세션 만들기 (교사)
  if (m === 'POST' && p[1] === 'sessions' && p.length === 2) {
    rateLimit(req, 'create', 10);
    const body = await readBody(req);
    if (TEACHER_PIN && !safeEq(body.pin, TEACHER_PIN)) throw httpErr(403, '교사 PIN이 맞지 않습니다.');
    const items = sanitizeItems(body.items && body.items.length ? body.items : DEFAULT_ITEMS);
    const s = {
      id: rid(12), code: newCode(), adminKey: rid(24),
      title: str(body.title, 40) || '우리 반, 마지막 한 페이지',
      createdAt: Date.now(), updatedAt: Date.now(), version: 1,
      status: 'live', current: 0, items, itemState: {}, participants: {}, votes: {}, cheers: []
    };
    sessions.set(s.id, s); codeIndex.set(s.code, s.id); scheduleSave();
    return json(res, 201, { id: s.id, code: s.code, adminKey: s.adminKey });
  }

  // ── 교사 전용 ──
  if (p[1] === 'admin' && p[2]) {
    const s = requireAdmin(req, url, p[2]);
    const sub = p[3];
    if (m === 'GET' && sub === 'stream') return openStream(req, res, s, 'admin');
    if (m === 'GET' && !sub) return json(res, 200, adminView(s));
    if (m === 'DELETE' && !sub) { deleteSession(s); return json(res, 200, { ok: true }); }
    if (m === 'PUT' && sub === 'items') {
      const body = await readBody(req);
      const next = sanitizeItems(body.items);
      const prev = new Map(s.items.map(it => [it.id, it]));
      const keep = new Set(next.map(it => it.id));
      for (const it of next) {            // 선택지·정답이 바뀐 문항은 기존 응답을 지움
        const old = prev.get(it.id);
        if (old && contentKey(old) !== contentKey(it)) { delete s.votes[it.id]; delete s.itemState[it.id]; s.cheers = s.cheers.filter(c => c.itemId !== it.id); }
      }
      for (const id of prev.keys()) if (!keep.has(id)) { delete s.votes[id]; delete s.itemState[id]; s.cheers = s.cheers.filter(c => c.itemId !== id); }
      const curId = s.items[s.current]?.id;
      s.items = next;
      const ni = next.findIndex(it => it.id === curId);
      s.current = ni >= 0 ? ni : Math.min(s.current, next.length - 1);
      if (typeof body.title === 'string') s.title = str(body.title, 40) || s.title;
      touch(s);
      return json(res, 200, adminView(s));
    }
    if (m === 'POST' && sub === 'action') {
      const body = await readBody(req);
      const it = s.items[s.current];
      const st = it && itemState(s, it);
      switch (body.action) {
        case 'open':   if (s.status !== 'live') throw httpErr(409, '종료된 세션입니다.'); st.phase = 'open'; break;
        case 'close':  st.phase = 'closed'; break;
        case 'reveal': st.revealed = true; break;
        case 'hide':   st.revealed = false; break;
        case 'goto': {
          const i = Number(body.index);
          if (!Number.isInteger(i) || i < 0 || i >= s.items.length) throw httpErr(400, '없는 활동입니다.');
          if (st && st.phase === 'open' && body.autoClose !== false) st.phase = 'closed'; // 이동하면 이전 투표는 자동 마감
          s.current = i; itemState(s, s.items[i]);
          break;
        }
        case 'draw': {                    // 대화 카드 뽑기
          if (it.type !== 'talk') throw httpErr(400, '대화 카드 활동이 아닙니다.');
          const n = it.cards.length;
          if (Number.isInteger(body.card) && body.card >= 0 && body.card < n) st.card = body.card;
          else {
            if (st.cardHistory.length >= n) st.cardHistory = [];
            const left = [...Array(n).keys()].filter(i => !st.cardHistory.includes(i));
            st.card = left[crypto.randomInt(0, left.length)];
          }
          st.cardHistory.push(st.card);
          break;
        }
        case 'clearItem': delete s.votes[it.id]; s.cheers = s.cheers.filter(c => c.itemId !== it.id); st.revealed = false; st.phase = 'ready'; break;
        case 'cheer': {
          const c = s.cheers.find(x => x.id === body.id);
          if (!c) throw httpErr(404, '없는 응원 문장입니다.');
          if (!['approved', 'hidden', 'pending'].includes(body.status)) throw httpErr(400, '잘못된 상태입니다.');
          c.status = body.status; break;
        }
        case 'end':    s.status = 'ended'; for (const x of Object.values(s.itemState)) if (x.phase === 'open') x.phase = 'closed'; break;
        case 'resume': s.status = 'live'; break;
        case 'wipe':   s.votes = {}; s.cheers = []; s.participants = {}; for (const x of Object.values(s.itemState)) { x.revealed = false; if (x.phase !== 'open') x.phase = 'ready'; } break;
        default: throw httpErr(400, '알 수 없는 동작입니다.');
      }
      touch(s);
      return json(res, 200, adminView(s));
    }
    throw httpErr(404, '없는 주소입니다.');
  }

  // ── 학생·교실 화면 (입장 코드 기반) ──
  if (p[1] === 's' && p[2]) {
    const s = getByCode(p[2]);
    const sub = p[3];
    const token = url.searchParams.get('t') || '';
    if (m === 'GET' && sub === 'stream') return openStream(req, res, s, url.searchParams.get('view') === 'display' ? 'display' : 'student', token);
    if (m === 'GET' && sub === 'state') return json(res, 200, url.searchParams.get('view') === 'display' ? publicView(s) : studentView(s, token));
    if (m === 'POST' && sub === 'join') {
      rateLimit(req, 'join', 300);   // 학교는 학생 전체가 같은 공인 IP를 쓰므로 넉넉하게
      const body = await readBody(req, 2000);
      if (body.token && s.participants[body.token]) return json(res, 200, { token: body.token, resumed: true });
      if (s.status !== 'live') throw httpErr(410, '이미 끝난 활동이에요.');
      if (Object.keys(s.participants).length >= LIMITS.participants) throw httpErr(409, '참여 인원이 가득 찼어요.');
      const t = rid(18);
      s.participants[t] = { joinedAt: Date.now() };
      touch(s);
      return json(res, 201, { token: t, resumed: false });
    }
    if (m === 'POST' && sub === 'submit') {
      rateLimit(req, 'submit', 600);
      const body = await readBody(req, 4000);
      const t = String(body.token || '');
      if (!s.participants[t]) throw httpErr(401, '입장 정보가 없어요. 다시 입장해 주세요.');
      if (s.status !== 'live') throw httpErr(410, '이미 끝난 활동이에요.');
      const it = s.items[s.current];
      if (!it || it.id !== body.itemId) throw httpErr(409, '지금 진행 중인 문항이 아니에요. 화면이 곧 바뀝니다.');
      if (it.type === 'talk') throw httpErr(400, '이 활동은 교실에서 직접 이야기해요.');
      const st = itemState(s, it);
      const box = (s.votes[it.id] ||= {});
      if (box[t]) return json(res, 200, { ok: true, already: true, choice: box[t].choice }); // 중복 제출은 같은 제출로 처리
      if (st.phase !== 'open') throw httpErr(409, st.phase === 'closed' ? '투표가 마감되었어요.' : '아직 투표가 열리지 않았어요.');
      let choice;
      if (body.choice === 'skip') choice = 'skip';
      else if (it.type === 'poll' || it.type === 'quiz') {
        choice = Number(body.choice);
        if (!Number.isInteger(choice) || choice < 0 || choice >= it.options.length) throw httpErr(400, '없는 선택지예요.');
      } else if (it.type === 'order') {
        const n = it.events.length; const arr = body.choice;
        if (!Array.isArray(arr) || arr.length !== n || new Set(arr).size !== n || arr.some(x => !Number.isInteger(x) || x < 0 || x >= n)) throw httpErr(400, '순서를 다시 확인해 주세요.');
        choice = arr;
      } else if (it.type === 'cheer') {
        const text = str(body.text, LIMITS.cheer);
        if (!text) throw httpErr(400, '한 문장을 입력하거나 건너뛰기를 눌러 주세요.');
        choice = 'text';
        s.cheers.push({ id: rid(6), itemId: it.id, token: t, text, status: 'pending', at: Date.now() });
      }
      box[t] = { choice, at: Date.now() };
      touch(s);
      return json(res, 201, { ok: true, already: false, choice });
    }
    throw httpErr(404, '없는 주소입니다.');
  }
  throw httpErr(404, '없는 주소입니다.');
}

// ───────────────────────── 정적 파일 ─────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveFile(res, file) {
  const fp = path.join(PUBLIC_DIR, file);
  if (!fp.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('페이지를 찾을 수 없습니다.'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/healthz') return json(res, 200, { ok: true, sessions: sessions.size });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    // 참여 QR (SVG) — 학생 참여 주소만 담습니다
    let mq = url.pathname.match(/^\/qr\/(\d{5})\.svg$/);
    if (mq) {
      getByCode(mq[1]);
      const svg = await QRCode.toString(`${baseUrl(req)}/j/${mq[1]}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#3b2a1a', light: '#ffffff' } });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      return res.end(svg);
    }
    if (url.pathname === '/api-base') return json(res, 200, { base: baseUrl(req) });
    if (/^\/j\/\d{5}\/?$/.test(url.pathname) || url.pathname === '/join') return serveFile(res, 'student.html');
    if (url.pathname === '/' ) return serveFile(res, 'index.html');
    if (url.pathname === '/teacher') return serveFile(res, 'teacher.html');
    if (url.pathname === '/display') return serveFile(res, 'display.html');
    return serveFile(res, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
  } catch (e) {
    if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : '서버 오류가 발생했어요.' });
    if (!e.status) console.error(e);
  }
});

loadData();
purgeOld();
setInterval(purgeOld, 3600e3).unref();
server.listen(PORT, () => console.log(`우리 반, 마지막 한 페이지 — http://localhost:${PORT}`));
module.exports = server;
