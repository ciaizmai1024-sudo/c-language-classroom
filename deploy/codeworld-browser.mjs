// Local smoke only. Run after npm run build, with Playwright Core and Chromium installed.
// PLAYWRIGHT_CORE=/path/to/playwright-core CHROMIUM=/path/to/chrome node deploy/codeworld-browser.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { SKIN_UNLOCK_LEVEL, xpForLevel } from '../lib/codeworld/game.mjs';
import { makeSkin } from '../tests/skin-fixture.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'cw-browser-'));
const password = 'Codeworld-Smoke-2026!';
const env = {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: '0', HOST: '127.0.0.1',
  DB_PATH: join(dir, 'suite.sqlite'), ACCOUNT_PASSWORD: password,
  OMLX_BASE_URL: 'http://127.0.0.1:9/v1', OMLX_MODEL: 'local-test',
};
let server, browser;
try {
  for (const [id, role] of [['smoke-teacher', 'teacher'], ['smoke-student', 'student']]) {
    execFileSync(process.execPath, ['server/manage.mjs', 'create', id, id, role], { env, timeout: 5000 });
  }
  server = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: server.stdout });
  const timer = setTimeout(() => server.kill(), 5000);
  let base;
  try {
    for await (const line of lines) {
      base = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (base) break;
    }
  } finally { clearTimeout(timer); }
  assert.ok(base, 'test server did not start');
  server.stdout.resume();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true, timeout: 8000 });
  const errors = [];
  async function login(id) {
    const page = await browser.newPage();
    page.setDefaultTimeout(4500);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(base);
    await page.locator('#student-id').fill(id);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: '登录学习室' }).click();
    await page.getByRole('tab', { name: 'CodeWorld', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some((e) => /\/assets\/(CodeWorldApp|preview\.worker)-/.test(e.name))), false);
    await page.getByRole('tab', { name: 'CodeWorld', exact: true }).click();
    return page;
  }
  const teacher = await login('smoke-teacher');
  await teacher.getByRole('button', { name: '已关闭，点击开放' }).click();
  await teacher.getByRole('button', { name: '开放中，点击关闭' }).waitFor();
  const classes = await (await teacher.context().request.get(`${base}/api/codeworld/teacher/classes`)).json();
  const className = classes.classes[0].class;
  const goal = await teacher.context().request.post(`${base}/api/codeworld/teacher/classes`, {
    headers: { 'X-Classroom-Request': '1' }, data: { class: className, enabled: true, classroomMode: true, maxOrder: 9 },
  });
  assert.equal(goal.status(), 200);
  const student = await login('smoke-student');
  await student.getByRole('button', { name: '领这颗蛋' }).first().click();
  await student.getByPlaceholder('宠物名字').fill('火花');
  await student.getByRole('button', { name: '孵化并起名' }).click();
  await student.getByText(/火花 出壳了/).waitFor();
  await student.getByRole('heading', { name: '📖 新手养成指南' }).waitFor();
  await student.getByText(/等级 5 解锁/).waitFor();
  assert.equal(await student.getByLabel('选择皮肤图片').count(), 0);

  const route = student.getByRole('button', { name: /策略伙伴/ });
  await route.click();
  await student.getByText('成长方向已保存，已有技能和金币都保留。').waitFor();
  assert.equal(await route.getAttribute('aria-pressed'), 'true');
  await student.getByRole('button', { name: '开始课堂任务' }).click();
  await student.getByRole('heading', { name: /09 · 改一个符号/ }).waitFor();
  await student.getByRole('tab', { name: '萌宠', exact: true }).click();
  await student.getByRole('button', { name: /去练习 数据表示与处理/ }).click();
  await student.getByRole('heading', { name: '按知识点练习' }).waitFor();
  await student.getByText('数据表示与处理', { exact: true }).first().waitFor();
  await student.getByRole('tab', { name: 'CodeWorld', exact: true }).click();
  await route.waitFor();
  assert.equal(await route.getAttribute('aria-pressed'), 'true');
  await student.getByRole('button', { name: '进入排位赛' }).click();
  await student.getByRole('tab', { name: '排位赛' }).waitFor();
  assert.equal(await student.getByRole('tab', { name: '排位赛' }).getAttribute('aria-selected'), 'true');
  await student.getByRole('tab', { name: 'CodeWorld', exact: true }).click();
  await route.waitFor();

  await student.getByRole('button', { name: /^睡觉/ }).click();
  const sleepCooling = student.getByRole('button', { name: /睡觉（冷却中）/ });
  await sleepCooling.waitFor();
  assert.equal(await sleepCooling.isDisabled(), true);
  await student.getByText(/下次可睡：/).waitFor();
  const woke = student.waitForResponse((r) => r.url().endsWith('/api/codeworld/pet/act'));
  await student.getByRole('button', { name: /^唤醒/ }).click();
  assert.equal((await (await woke).json()).save.state, 'awake');
  assert.equal(await sleepCooling.isDisabled(), true);
  await student.getByRole('tab', { name: '任务', exact: true }).click();
  await student.getByRole('textbox', { name: '教学代码' }).fill('if (food < 3) feed();');
  const requests = [];
  student.on('request', (req) => { if (new URL(req.url()).pathname.startsWith('/api/codeworld/')) requests.push(req.url()); });
  await student.getByRole('button', { name: '用 Worker 预览' }).click();
  await student.getByText(/预览载入完成/).waitFor();
  await student.getByRole('button', { name: '单步', exact: true }).click();
  await student.getByRole('button', { name: '跑完', exact: true }).click();
  await student.getByText(/最后动作 feed\(\)/).waitFor();
  assert.deepEqual(requests, [], 'preview unexpectedly called a game API');
  const official = student.getByRole('button', { name: '提交（服务端判题）' });
  for (let attempt = 0; attempt < 2; attempt++) {
    const pending = student.waitForResponse((r) => r.url().endsWith('/api/codeworld/tasks/submit'));
    await official.click();
    const response = await pending;
    assert.equal(response.status(), 200);
    const result = await response.json();
    assert.equal(result.result.passed, true);
    assert.equal(result.rewarded, attempt === 0);
    assert.equal(Boolean(result.reward?.coins), attempt === 0);
  }
  const chunks = await student.evaluate(() => performance.getEntriesByType('resource')
    .filter((e) => /\/assets\/(CodeWorldApp|preview\.worker)-/.test(e.name))
    .map((e) => ({ asset: e.name.split('/').pop(), bytes: e.transferSize })));
  await student.reload();
  await student.getByRole('tab', { name: 'CodeWorld', exact: true }).click();
  await student.getByRole('heading', { name: /火花/ }).waitFor();
  assert.equal(await sleepCooling.isDisabled(), true);
  assert.equal(await route.getAttribute('aria-pressed'), 'true');
  const drawing = await student.evaluate(async () => {
    const ctx = document.querySelector('.cw-canvas').getContext('2d');
    const original = ctx.clearRect;
    const frames = [];
    ctx.clearRect = function (...args) {
      frames.push(performance.now());
      original.apply(this, args);
    };
    const started = performance.now();
    try {
      await new Promise((resolve) => setTimeout(resolve, 2500));
    } finally {
      ctx.clearRect = original;
    }
    const ms = performance.now() - started;
    const gaps = frames.slice(1).map((at, i) => at - frames[i]).sort((a, b) => a - b);
    return { ms, frames: frames.length, drawsPerSecond: frames.length * 1000 / ms, p95DrawGapMs: gaps[Math.floor(gaps.length * .95)] };
  });
  assert.ok(drawing.frames > 0, 'no real canvas draws recorded');
  const cdp = await student.context().newCDPSession(student);
  async function heap() {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  }
  const heapBefore = await heap();
  const warmEntries = [];
  for (let i = 0; i < 6; i++) {
    await student.getByRole('tab', { name: '任务', exact: true }).click();
    await student.getByRole('button', { name: '用 Worker 预览' }).click();
    await student.getByText(/预览载入完成/).waitFor();
    assert.equal(student.workers().length, 1);
    warmEntries.push(await student.evaluate(() => performance.getEntriesByType('resource')
      .filter((e) => /\/assets\/preview\.worker-/.test(e.name)).at(-1)?.transferSize));
    const terminated = student.workers()[0].waitForEvent('close', { timeout: 4500 });
    await student.getByRole('tab', { name: '萌宠', exact: true }).click();
    await terminated;
    assert.equal(student.workers().length, 0);
    assert.equal(await student.locator('.cw-canvas').count(), 1);
  }
  const heapAfter = await heap();
  // Only this script's disposable SQLite fixture is changed to exercise the unlock.
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import {run} from './server/db.mjs';
    run("UPDATE codeworld_saves SET level=?,xp=? WHERE user_id='smoke-student'", ${SKIN_UNLOCK_LEVEL}, ${xpForLevel(SKIN_UNLOCK_LEVEL)});
  `], {env,timeout:5000});
  await student.reload();
  await student.getByRole('tab', {name:'CodeWorld',exact:true}).click();
  const file=student.getByLabel('选择皮肤图片');
  await file.waitFor();
  await student.evaluate(() => {
    window.__cwTestSkinDraws = 0;
    const original=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(...args) {
      if(args[0] instanceof HTMLImageElement && args[0].src.startsWith('data:image/png;base64,')) { window.__cwTestSkinDraws++; this.canvas.dataset.testSkinDrawn='yes'; }
      return original.apply(this,args);
    };
  });
  let skinPosts=0;
  student.on('request',req=>{
    if(req.method()==='POST' && new URL(req.url()).pathname==='/api/codeworld/pet/skin') skinPosts++;
  });
  await file.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(makeSkin({metadata:true}),"base64")});
  await student.getByAltText('待保存皮肤预览').waitFor();
  assert.equal(skinPosts,0);
  const uploaded=student.waitForResponse(r=>r.url().endsWith('/api/codeworld/pet/skin') && r.request().method()==='POST');
  await student.getByRole('button',{name:'确认保存皮肤'}).click();
  assert.equal((await uploaded).status(),200);
  await student.getByAltText('已保存的私有皮肤').waitFor();
  assert.equal(skinPosts,1);
  await student.waitForFunction(()=>window.__cwTestSkinDraws>0);
  const drawsBefore=await student.evaluate(()=>window.__cwTestSkinDraws);
  await student.getByRole('tab',{name:'任务',exact:true}).click();
  await student.getByRole('textbox',{name:'教学代码'}).waitFor();
  await student.waitForFunction(n=>window.__cwTestSkinDraws>n && !!document.querySelector('.cw-canvas[data-test-skin-drawn=yes]'),drawsBefore);
  await student.getByRole('tab',{name:'萌宠',exact:true}).click();

  await student.reload();
  await student.getByRole('tab',{name:'CodeWorld',exact:true}).click();
  await student.getByAltText('已保存的私有皮肤').waitFor();
  // The browser, not the server, converts JPEG/WebP to the bounded PNG.
  for (const mimeType of ['image/jpeg','image/webp']) {
    const encoded=await student.evaluate(mime=>{
      const c=document.createElement('canvas');c.width=80;c.height=100;
      const ctx=c.getContext('2d');ctx.fillStyle='#36a973';ctx.fillRect(0,0,80,100);
      const url=c.toDataURL(mime);if(!url.startsWith('data:'+mime+';base64,'))throw new Error('fixture conversion failed');
      return url.split(',')[1];
    },mimeType);
    await student.getByLabel('选择皮肤图片').setInputFiles({name:mimeType==='image/jpeg'?'synthetic.jpg':'synthetic.webp',mimeType,buffer:Buffer.from(encoded,'base64')});
    await student.getByAltText('待保存皮肤预览').waitFor();
    const res=student.waitForResponse(r=>r.url().endsWith('/api/codeworld/pet/skin') && r.request().method()==='POST');
    await student.getByRole('button',{name:'确认保存皮肤'}).click();
    assert.equal((await res).status(),200);
    await student.getByAltText('已保存的私有皮肤').waitFor();
  }
  await student.getByRole('button',{name:'恢复原版皮肤'}).click();
  const deleted=student.waitForResponse(r=>r.url().endsWith('/api/codeworld/pet/skin/remove'));
  await student.getByRole('button',{name:'确认恢复'}).click();
  assert.equal((await deleted).status(),200);
  await student.getByText('已恢复原版外观，养成进度保留。').waitFor();
  assert.equal(await student.getByAltText('已保存的私有皮肤').count(),0);

  await teacher.getByRole('button', { name: '开放中，点击关闭' }).click();
  await teacher.getByRole('button', { name: '已关闭，点击开放' }).waitFor();
  const blocked = await student.context().request.get(`${base}/api/codeworld/save`);
  assert.equal(blocked.status(), 403);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    passed: true, privateSkin: 'level gate, preview without upload, PNG/JPEG/WebP upload, canvas in preview, reload, restore', chromium: browser.version(), coldPageResourceTiming: chunks, drawing,
    taskExitCycles: 6, rendererJsHeapAfterGcBytes: { before: heapBefore, after: heapAfter },
    workerResourceTimingLastEntryPerVisit: warmEntries,
  }, null, 2));
} finally {
  await browser?.close();
  if (server?.exitCode === null && server.signalCode === null) {
    const closed = once(server, 'exit');
    server.kill();
    await closed;
  }
  rmSync(dir, { recursive: true, force: true });
}

