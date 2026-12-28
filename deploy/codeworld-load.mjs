// Loopback-only load test on a fresh temporary database; no production URL or credentials accepted.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { TASKS } from '../lib/codeworld/tasks.mjs';
import { SKIN_UNLOCK_LEVEL, xpForLevel } from '../lib/codeworld/game.mjs';
import { makeSkin } from '../tests/skin-fixture.mjs';
import { normalizeSkin } from '../lib/codeworld/skin.mjs';

const scenarios = process.argv.slice(2).map(Number);
if (!scenarios.length || scenarios.some((n) => !Number.isInteger(n) || n < 1 || n > 100))
  throw new Error('Usage: node deploy/codeworld-load.mjs 55 100');
const password = 'Local-Load-Test-2026!';
const classroom = 'CodeWorld Load Test';

async function scenario(count) {
  const dir = mkdtempSync(join(tmpdir(), 'cw-load-'));
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: '0', HOST: '127.0.0.1',
    DB_PATH: join(dir, 'suite.sqlite'), OMLX_BASE_URL: 'http://127.0.0.1:9/v1', OMLX_MODEL: 'local-test',
  };
  let server, base, timer;
  let peakRssKiB = 0;
  const phases = [];
  const sessions = Array.from({ length: count }, (_, i) => ({ id: `load-${i}`, cookie: '' }));
  function rss() {
    return Number(execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)], { encoding: 'utf8', timeout: 1500 }).trim());
  }

  async function batch(name, actors, method, path, makeBody, inspect) {
    const samples = await Promise.all(actors.map(async (actor, i) => {
      const started = performance.now();
      try {
        const body = makeBody ? JSON.stringify(makeBody(actor, i)) : undefined;
        const url = `${base}/api/${path}`;
        const options = {
          signal: AbortSignal.timeout(15000),
          headers: { 'Content-Type': 'application/json', 'X-Classroom-Request': '1', Cookie: actor.cookie },
        };
        const response = method === 'GET' ? await fetch(url, options) : await fetch(url, { ...options, method, body });
        const payload = await response.text();
        const received = performance.now();
        assert.ok(response.ok, `HTTP ${response.status}: ${payload.slice(0, 200)}`);
        inspect(JSON.parse(payload), actor, response);
        return { ms: received - started, bytesIn: Buffer.byteLength(payload), bytesOut: Buffer.byteLength(body ?? '') };
      } catch (error) { return { error: String(error), id: actor.id }; }
    }));
    const failures = samples.filter((s) => s.error);
    const valid = samples.filter((s) => !s.error);
    const sorted = valid.map((s) => s.ms).sort((a, b) => a - b);
    const percentile = (p) => sorted.length ? +sorted[Math.ceil(sorted.length * p) - 1].toFixed(1) : null;
    phases.push({ name, concurrency: actors.length, errors: failures.length, p50ms: percentile(.5),
      p95ms: percentile(.95), p99ms: percentile(.99),
      jsonRequestBytes: valid.reduce((n, s) => n + s.bytesOut, 0),
      jsonResponseBytes: valid.reduce((n, s) => n + s.bytesIn, 0), ...(failures.length ? { failures: failures.slice(0, 3) } : {}) });
    assert.equal(failures.length, 0, JSON.stringify(phases.at(-1)));
  }

  try {
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { db, run, passwordHash } from './server/db.mjs';
      const password = await passwordHash(process.env.TEST_PASSWORD);
      db.exec('BEGIN');
      run('INSERT INTO users(id,name,password,role) VALUES(?,?,?,?)', 'load-teacher', 'Load Teacher', password, 'teacher');
      for (let i = 0; i < Number(process.env.COUNT); i++) {
        run('INSERT INTO users(id,name,password,role,class) VALUES(?,?,?,?,?)', 'load-'+i, 'Load '+i, password, 'student', process.env.TEST_CLASS);
      }
      db.exec('COMMIT');
    `], { env: { ...env, TEST_PASSWORD: password, TEST_CLASS: classroom, COUNT: String(count) }, timeout: 5000 });
    server = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
    const startupTimer = setTimeout(() => server.kill(), 5000);
    try {
      for await (const row of createInterface({ input: server.stdout })) {
        base = row.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (base) break;
      }
    } finally { clearTimeout(startupTimer); }
    assert.ok(base, 'test server did not start');
    server.stdout.resume();
    const idleRssKiB = rss();
    peakRssKiB = idleRssKiB;
    timer = setInterval(() => { peakRssKiB = Math.max(peakRssKiB, rss()); }, 75);
    const login = (actors, name) => batch(name, actors, 'POST', 'login', (a) => ({ id: a.id, password }), (_body, a, r) => {
      a.cookie = r.headers.get('set-cookie')?.split(';')[0];
      assert.ok(a.cookie);
    });
    const teacher = { id: 'load-teacher', cookie: '' };
    await login([teacher], 'teacher login');
    await batch('enable class', [teacher], 'POST', 'codeworld/teacher/classes', () => ({ class: classroom, enabled: true }), (v) => assert.equal(v.enabled, 1));
    await login(sessions, 'student login');
    const cw = (name, method, path, makeBody, inspect) => batch(name, sessions, method, `codeworld/${path}`, makeBody, inspect);
    await cw('config', 'GET', 'config', null, (v) => assert.equal(v.enabled, true));
    await cw('pick egg', 'POST', 'save/egg', () => ({ species: 'huoli' }), (v) => assert.equal(v.save.species, 'huoli'));
    await cw('hatch', 'POST', 'save/hatch', (a) => ({ name: a.id }), (v, a) => assert.equal(v.save.petName, a.id));
    await cw('learning path', 'POST', 'pet/learning-path', (_a, i) => ({ path: ['keeper','explorer','strategist'][i % 3] }),
      (v, a) => { assert.equal(v.save.petName, a.id); assert.ok(v.save.learning.path); assert.equal(v.save.learning.skills.length, 5); });
    await cw('tasks', 'GET', 'tasks', null, (v) => assert.equal(v.tasks.length, TASKS.length));
    const submit = () => ({ taskId: 'cw-if-01', code: 'if (food < 3) feed();' });
    await cw('grade', 'POST', 'tasks/submit', submit, (v) => { assert.equal(v.result.passed, true); assert.equal(v.rewarded, true); });
    await cw('grade replay', 'POST', 'tasks/submit', submit, (v) => { assert.equal(v.result.passed, true); assert.equal(v.rewarded, false); });
    await cw('restore', 'GET', 'save', null, (v, a) => { assert.equal(v.save.petName, a.id); assert.equal(v.save.learning.passedTasks, 1); });
    // Elevate only the load fixture, not real accounts, then simulate the
    // bounded raster upload with nearly incompressible synthetic test pixels.
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import {run} from './server/db.mjs';
      run("UPDATE codeworld_saves SET level=?,xp=? WHERE user_id LIKE 'load-%'", ${SKIN_UNLOCK_LEVEL}, ${xpForLevel(SKIN_UNLOCK_LEVEL)});
    `], { env, timeout:5000 });
    const skin=normalizeSkin(makeSkin({noise:true}));
    await cw('skin upload','POST','pet/skin',()=>({png:skin}), (v,a)=>{
      assert.equal(v.save.petName,a.id); assert.ok(v.save.skin.updated); assert.equal(v.png,skin);
    });
    await cw('skin read','GET','pet/skin',null,v=>assert.equal(v.png,skin));
    await cw('skin restore','POST','pet/skin/remove',()=>({}),v=>assert.equal(v.save.skin.updated,null));
    const endRssKiB = rss();
    console.log(JSON.stringify({ concurrentStudents: count, idleRssKiB, peakSampledRssKiB: Math.max(peakRssKiB, endRssKiB), endRssKiB, rssSampleIntervalMs: 75, phases }, null, 2));
  } finally {
    clearInterval(timer);
    if (server?.exitCode === null && server.signalCode === null) {
      const done = once(server, 'exit');
      server.kill();
      await done;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const count of scenarios) await scenario(count);

