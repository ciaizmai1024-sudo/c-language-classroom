const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const prefix = process.env.BENCH_PREFIX || 'b';
const ids = Array.from({ length: 24 }, (_, i) =>
  prefix + String(i + 1).padStart(2, '0'),
);
const pw = process.argv[3] || '1234567890';
const mode = process.argv[2] || 'api';
const n = Number(process.argv[4] || 12);

const H = { 'Content-Type': 'application/json', 'X-Classroom-Request': '1' };
import { readdirSync } from 'node:fs';
const asset = '/assets/' + readdirSync('dist-local/assets').find((f) => f.endsWith('.js'));
const css = '/assets/' + readdirSync('dist-local/assets').find((f) => f.endsWith('.css'));
const q = (a) => {
  a = a.slice().sort((x, y) => x - y);
  const p = (f) => a[Math.min(a.length - 1, Math.floor(a.length * f))];
  return { n: a.length, p50: p(0.5), p95: p(0.95), max: a.at(-1) };
};
async function login(id) {
  const r = await fetch(BASE + '/api/login', {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ id, password: pw }),
  });
  if (!r.ok) throw Error(id + ' 登录失败 ' + r.status + ' ' + (await r.text()));
  return r.headers.get('set-cookie').split(';')[0];
}

if (mode === 'api') {
  const cookies = [];
  for (const id of ids.slice(0, n)) cookies.push(await login(id));
  const rounds = Number(process.argv[5] || 5);
  for (let r = 0; r < rounds; r++) {
    const t0 = Date.now();
    const jobs = [];
    for (const c of cookies) {
      jobs.push(fetch(BASE + '/', { headers: { Cookie: c } }).then((x) => x.text()));
      jobs.push(fetch(BASE + asset, { cache: 'force-cache' }).then((x) => x.text()));
      jobs.push(fetch(BASE + css, { cache: 'force-cache' }).then((x) => x.text()));
      jobs.push(fetch(BASE + '/api/conversations', { headers: { Cookie: c } }).then((x) => x.json()));
      jobs.push(fetch(BASE + '/api/submissions', { headers: { Cookie: c } }).then((x) => x.json()));
      jobs.push(fetch(BASE + '/api/progress', { headers: { Cookie: c } }).then((x) => x.json()));
      jobs.push(fetch(BASE + '/homework/0922%E4%BD%9C%E4%B8%9A.pdf', { headers: { Cookie: c } }).then(async (x) => (await x.arrayBuffer()).byteLength));
    }
    const marks = [];
    const wrapped = jobs.map((p) => {
      const s = Date.now();
      return p.then((v) => {
        marks.push(Date.now() - s);
        return v;
      });
    });
    const res = await Promise.allSettled(wrapped);
    console.log(
      `第 ${r + 1} 轮 ${cookies.length} 人 × 6 个请求 = ${jobs.length} 个并发请求 · 总耗时 ${Date.now() - t0}ms · 单请求 ${JSON.stringify(q(marks))} · 失败 ${res.filter((x) => x.status === 'rejected').length}`,
    );
  }
}

if (mode === 'chat') {
  const group = ids.slice(0, n);
  const students = [];
  for (const id of group) {
    const cookie = await login(id);
    const r = await fetch(BASE + '/api/conversations', {
      method: 'POST',
      headers: { ...H, Cookie: cookie },
      body: JSON.stringify({ topic: '循环结构', mode: '启发式答疑' }),
    });
    students.push({ id, cookie, conv: (await r.json()).id });
  }
  const t0 = Date.now();
  const results = await Promise.all(
    students.map(async (s) => {
      const r = await fetch(BASE + '/api/chat', {
        method: 'POST',
        headers: { ...H, Cookie: s.cookie },
        body: JSON.stringify({
          conversationId: s.conv,
          content: 'for(i=0;i<3;i++) 循环体执行几次？只给一句话提示。',
        }),
      });
      if (!r.ok) return { id: s.id, status: r.status, error: (await r.json()).error };
      let text = '', queue = 0, first = 0, end = 0;
      for await (const chunk of r.body) {
        for (const line of Buffer.from(chunk).toString().split('\n')) {
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === 'queue') queue = Math.max(queue, e.position);
          if (e.type === 'delta') {
            if (!text.length) first = Date.now() - t0;
            text += e.text;
            end = Date.now() - t0;
          }
          if (e.type === 'done') return { id: s.id, ok: true, queue, firstToken: first, total: end, chars: text.length };
          if (e.type === 'error') return { id: s.id, ok: false, error: e.message, queue };
        }
      }
      return { id: s.id, ok: false, error: '流提前结束' };
    }),
  );
  const ok = results.filter((r) => r.ok);
  console.log(`并发 ${group.length} 人 · 成功 ${ok.length} · 失败/超时 ${results.length - ok.length} · 全部完成耗时 ${Date.now() - t0}ms`);
  console.log('首字延迟:', JSON.stringify(q(ok.map((r) => r.firstToken))));
  console.log('整轮耗时:', JSON.stringify(q(ok.map((r) => r.total))));
  console.log('排队位次分布:', ok.map((r) => r.queue).join(','));
  const bad = results.filter((r) => !r.ok);
  if (bad.length) console.log('失败明细:', bad.map((b) => `${b.id}:${b.error}`).join(' | '));
}
