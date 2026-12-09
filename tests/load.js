// 26명 동시 입장·제출 + 학생마다 같은 표를 3번씩 동시에 보내는 부하 점검
// 실행: node tests/load.js http://localhost:3000
const BASE = process.argv[2] || 'http://localhost:3000';
const j = async (p, o = {}) => { const r = await fetch(BASE + p, { ...o, headers: { 'Content-Type': 'application/json', ...(o.headers || {}) } }); return [r.status, await r.json()]; };
(async () => {
  const [, s] = await j('/api/sessions', { method: 'POST', body: '{}' });
  const H = { 'x-admin-key': s.adminKey };
  const tokens = await Promise.all([...Array(26)].map(() => j(`/api/s/${s.code}/join`, { method: 'POST', body: '{}' }).then(r => r[1].token)));
  await j(`/api/admin/${s.id}/action`, { method: 'POST', headers: H, body: JSON.stringify({ action: 'open' }) });
  const t0 = Date.now();
  const res = await Promise.all(tokens.flatMap((t, i) => [0, 1, 2].map(() => j(`/api/s/${s.code}/submit`, { method: 'POST', body: JSON.stringify({ token: t, itemId: 'warmup', choice: i % 5 }) }))));
  const ms = Date.now() - t0;
  const [, a] = await j(`/api/admin/${s.id}`, { headers: H });
  const t = a.states.warmup.tally;
  console.log(`동시 요청 ${res.length}건 처리 ${ms}ms, 제출 ${t.submitted}명, 집계 ${JSON.stringify(t.counts)}, 상태코드 ${[...new Set(res.map(r => r[0]))]}`);
  await j(`/api/admin/${s.id}`, { method: 'DELETE', headers: H });
  process.exit(t.submitted === 26 && t.counts.reduce((a, b) => a + b) === 26 ? 0 : 1);
})();
