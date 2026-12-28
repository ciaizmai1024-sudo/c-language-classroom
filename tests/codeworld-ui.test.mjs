// CodeWorld 界面段测试：宠物造型与状态反馈、状态→姿势、预览事件游标与定时器/Worker 清理、
// 前后端接口路径不漂移、界面资源体积与「首屏不下载 CodeWorld」。全部用临时目录与本地文件，不连生产。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  POSES,
  SCENE,
  SPECIES_ART,
  drawPet,
  drawRoom,
} from '../app/codeworld/petSprite.mjs';
import {
  fxAfterAction,
  idlePoseForSave,
  poseForSave,
  statHint,
} from '../app/codeworld/petPose.mjs';
import {
  ACTION_FX,
  PreviewSession,
  SPEEDS,
  buildTrace,
} from '../app/codeworld/previewSession.mjs';

const CW_DIR = 'app/codeworld';
const DIST = 'dist-local';

function fakeCtx() {
  return { fillStyle: '#000', ops: [], fillRect(x, y, w, h) { this.ops.push([x, y, w, h, this.fillStyle]); } };
}

function sprite(over = {}) {
  const ctx = fakeCtx();
  const res = drawPet(ctx, { cell: 1, ox: 0, oy: 0, x: 24, y: SCENE.ground, ...over });
  return { ...res, ops: ctx.ops };
}

function keyset(sp) {
  return new Set(sp.cells.keys());
}

function jaccardDistance(a, b) {
  const A = keyset(a);
  const B = keyset(b);
  let inter = 0;
  for (const k of A) if (B.has(k)) inter++;
  return 1 - inter / (A.size + B.size - inter);
}

test('宠物造型：三种宠物同阶段几何明显不同', () => {
  const ids = Object.keys(SPECIES_ART);
  assert.deepEqual(ids.slice().sort(), ['huoli', 'leki', 'tanko']);
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const a = sprite({ species: ids[i], stage: 2, pose: 'idle', frame: 0 });
      const b = sprite({ species: ids[j], stage: 2, pose: 'idle', frame: 0 });
      assert.ok(
        jaccardDistance(a, b) > 0.39,
        `${ids[i]} 与 ${ids[j]} 的造型差异太小`,
      );
    }
  // 三者使用不同肢体构造、外接框和调色板，不能只靠改颜色区分。
  const tanko = sprite({ species: 'tanko', stage: 1, pose: 'idle', frame: 0 });
  const leki = sprite({ species: 'leki', stage: 1, pose: 'idle', frame: 0 });
  const huoli = sprite({ species: 'huoli', stage: 1, pose: 'idle', frame: 0 });
  assert.notEqual(SPECIES_ART.leki.legs, SPECIES_ART.tanko.legs, '雷叽与苔球应使用不同肢体构造');
  assert.notEqual(leki.bounds.w, tanko.bounds.w, '雷叽与苔球应有不同轮廓宽度');
  assert.notEqual(tanko.bounds.w, huoli.bounds.w, '苔球与火狸应有不同轮廓宽度');
  assert.ok(huoli.ops.length > 20 && leki.ops.length > 20 && tanko.ops.length > 20);
  for (const [a, b] of [[huoli, tanko], [huoli, leki], [tanko, leki]]) {
    assert.notDeepEqual([...new Set(a.ops.map((op) => op[4]))], [...new Set(b.ops.map((op) => op[4]))], '物种配色需要不同');
  }
});

test('宠物造型：三个阶段都能看出变化（面积与外接框递增）', () => {
  for (const id of Object.keys(SPECIES_ART)) {
    const a = sprite({ species: id, stage: 1, pose: 'idle', frame: 0 });
    const b = sprite({ species: id, stage: 2, pose: 'idle', frame: 0 });
    const c = sprite({ species: id, stage: 3, pose: 'idle', frame: 0 });
    assert.ok(b.cells.size > a.cells.size, `${id}: 二阶段应比一阶段大`);
    assert.ok(c.cells.size > b.cells.size, `${id}: 三阶段应比二阶段大`);
    assert.ok(c.bounds.w >= b.bounds.w && c.bounds.h >= b.bounds.h);
    assert.ok(jaccardDistance(a, b) > 0.24, `${id}: 阶段之间要能看出差别`);
    assert.ok(jaccardDistance(b, c) > 0.24, `${id}: 后续阶段轮廓也要变化`);
    assert.ok(b.ops.length > a.ops.length && c.ops.length > b.ops.length, `${id}: 阶段装饰/构件数量应增加`);
  }
});

test('九种状态各自画出不同像素，且反馈物确实出现在画面上', () => {
  const base = { species: 'huoli', stage: 2, frame: 6 };
  const seen = new Map();
  for (const pose of POSES) {
    const sp = sprite({ ...base, pose });
    assert.ok(sp.cells.size > 10, `${pose} 要画出东西`);
    seen.set(pose, sp);
  }
  for (let i = 0; i < POSES.length; i++)
    for (let j = i + 1; j < POSES.length; j++)
      assert.notDeepEqual(
        seen.get(POSES[i]).cells,
        seen.get(POSES[j]).cells,
        `${POSES[i]} 与 ${POSES[j]} 画面相同`,
      );
  const idle = seen.get('idle');
  const sleep = seen.get('sleep');
  const eat = seen.get('eat');
  const walk = seen.get('walk');
  const train = seen.get('train');
  const sad = seen.get('sad');
  const happy = seen.get('happy');
  assert.ok(sleep.bounds.y < idle.bounds.y, '睡觉要有 Z 字浮在上方');
  assert.ok(eat.bounds.w + eat.bounds.x > idle.bounds.w + idle.bounds.x, '进食要有食盆在身前');
  assert.ok(walk.bounds.x < idle.bounds.x, '走路要有身后扬起的尘土');
  assert.ok(
    train.bounds.w + train.bounds.x > idle.bounds.w + idle.bounds.x,
    '训练要有器械在身前',
  );
  assert.notDeepEqual(keyset(sad), keyset(idle));
  assert.notDeepEqual(keyset(happy), keyset(idle));
  const evolveFlash = sprite({ ...base, pose: 'evolve', frame: 3 });
  assert.ok(evolveFlash.ops.some((o) => o[4] === '#ffffff'), '进化要有闪光');
  const static0 = sprite({ ...base, pose: 'idle', frame: 0 });
  const static2 = sprite({ ...base, pose: 'idle', frame: 8 });
  assert.notDeepEqual([...static0.cells.keys()], [...static2.cells.keys()], '待机要有呼吸起伏');
});

test('房屋三档背景不同，且不依赖外部素材', () => {
  const cellsOf = (house) => {
    const ctx = fakeCtx();
    const cells = drawRoom(ctx, { house, cell: 1 });
    return { cells, ops: ctx.ops.length };
  };
  const nest = cellsOf('nest');
  const cabin = cellsOf('cabin');
  const tree = cellsOf('treehouse');
  const colors = (room) => new Set(room.cells.values());
  const colorDifference = (a, b) => {
    const keys = new Set([...a.cells.keys(), ...b.cells.keys()]);
    let different = 0;
    for (const key of keys) if (a.cells.get(key) !== b.cells.get(key)) different++;
    return different;
  };
  assert.ok(colorDifference(nest, cabin) > 0, 'nest/cabin 背景颜色像素差异不足');
  assert.ok(colorDifference(cabin, tree) > 0, 'cabin/tree 背景颜色像素差异不足');
  assert.ok(colorDifference(tree, nest) > 0, 'tree/nest 背景颜色像素差异不足');
  assert.ok(colors(nest).size >= 3 && colors(cabin).size >= 3 && colors(tree).size >= 3, '每种房屋应有足够颜色层次');
  assert.ok(nest.ops > 50 && cabin.ops > 50 && tree.ops > 50);
});

test('状态到姿势：只看服务端返回的存档，不做本地猜测', () => {
  const base = { hatched: true, state: 'awake', hunger: 60, mood: 60, energy: 60 };
  assert.equal(idlePoseForSave(null), 'idle');
  assert.equal(idlePoseForSave({ ...base, hatched: false }), 'egg');
  assert.equal(idlePoseForSave({ ...base, state: 'sleeping' }), 'sleep');
  assert.equal(idlePoseForSave({ ...base, mood: 20 }), 'sad');
  assert.equal(idlePoseForSave({ ...base, hunger: 10 }), 'sad');
  assert.equal(idlePoseForSave({ ...base, mood: 90, hunger: 80, energy: 70 }), 'happy');
  assert.equal(poseForSave({ ...base, state: 'sleeping' }, 'eat'), 'eat');
  assert.equal(fxAfterAction('feed'), 'eat');
  assert.equal(fxAfterAction('train'), 'train');
  assert.equal(fxAfterAction('wake'), 'idle');
  assert.equal(statHint(15), '很低');
});

// ------------------------------------------------------------------ 预览游标

class FakeWorker {
  constructor() {
    this.handlers = new Map();
    this.sent = [];
    this.terminated = false;
  }
  addEventListener(type, fn) {
    this.handlers.set(type, fn);
  }
  postMessage(msg) {
    this.sent.push(msg);
  }
  reply(result) {
    this.handlers.get('message')?.({ data: result });
  }
  terminate() {
    this.terminated = true;
  }
}

test('Worker 加载失败会结束等待、回收实例并允许重试', async () => {
  const worker = new FakeWorker();
  const next = new FakeWorker();
  const session = new PreviewSession({ createWorker: () => worker.terminated ? next : worker });
  const pending = session.load('feed();');
  worker.handlers.get('error')();
  assert.equal((await pending).status, 'rejected');
  assert.equal(session.busy, false);
  assert.equal(worker.terminated, true);
  const retry = session.load('feed();');
  assert.equal(next.sent.length, 1);
  session.dispose();
  assert.equal((await retry).status, 'cancelled');
});

const SAMPLE_EVENTS = [
  { seq: 1, type: 'program_start', line: 1, column: 1, offset: 0, end: 5, depth: 0, scenarioVars: { food: 2 } },
  { seq: 2, type: 'declare', line: 2, column: 3, offset: 6, end: 18, depth: 1, var: 'step', value: 1, source: 'int step = 1;', vars: { food: 2, step: 1 } },
  { seq: 3, type: 'condition', line: 3, column: 3, offset: 20, end: 30, depth: 1, source: 'food < 3', value: 1, result: 'true', vars: { food: 2, step: 1 } },
  { seq: 4, type: 'action', line: 3, column: 15, offset: 32, end: 40, depth: 1, action: 'feed', args: [], origin: 'program', source: 'feed();', vars: { food: 2, step: 1 } },
  { seq: 5, type: 'skip', line: 4, column: 3, offset: 44, end: 70, depth: 1, branch: 'else', reason: '条件不成立' },
  { seq: 6, type: 'action', line: 5, column: 3, offset: 72, end: 80, depth: 1, action: 'walk', args: [3], origin: 'scenario' },
  { seq: 7, type: 'output', line: 6, column: 3, offset: 82, end: 96, depth: 1, text: '喂了', vars: { food: 2, step: 1 } },
  { seq: 8, type: 'program_end', line: 7, column: 1, offset: 98, end: 100, depth: 0, vars: { food: 2, step: 1 }, steps: 6 },
];

function makeSession(worker) {
  const states = [];
  const actions = [];
  const session = new PreviewSession({
    createWorker: () => worker,
    onState: (s) => states.push(s),
    onAction: (e) => actions.push(e),
  });
  return { session, states, actions };
}

test('Worker 一次返回全部事件，宿主用游标消费：单步 / 自动 / 暂停 / 继续 / 重置', async () => {
  const worker = new FakeWorker();
  const { session, actions } = makeSession(worker);
  const p = session.load('int main(void){}', { vars: { food: 2 } }, {});
  assert.equal(session.busy, true);
  const msg = worker.sent[0];
  assert.equal(msg.type, 'preview');
  worker.reply({ type: 'previewed', id: msg.id, result: { ok: true, status: 'ok', events: SAMPLE_EVENTS } });
  const result = await p;
  assert.equal(result.status, 'ok');
  assert.equal(session.cursor, 0);
  assert.equal(session.trace().applied, 0);

  session.step();
  session.step();
  assert.equal(session.cursor, 2);
  assert.equal(session.trace().declarations.length, 1);
  session.step();
  assert.equal(session.trace().conditions[0].result, 'true');
  session.step(); // action feed
  assert.deepEqual(actions.map((a) => a.action), ['feed']);
  const afterAction = session.trace().actions;
  assert.equal(afterAction.length, 1, 'scenario 动作不计入程序动作?');
  assert.equal(afterAction[0].fx, 'eat');
  session.step(); // skip
  assert.ok(session.trace().skipRanges.length === 1);
  session.step(); // scenario action 不触发动画
  session.step();
  session.step();
  assert.equal(session.cursor, SAMPLE_EVENTS.length);
  assert.equal(session.running, false);
  assert.deepEqual(actions.map((a) => a.action), ['feed'], '只有程序里的动作驱动动画');
  assert.equal(session.trace().output, '喂了');
  assert.ok(session.trace().doneLines.has(2));

  session.reset();
  assert.equal(session.cursor, 0);
  assert.equal(session.trace().applied, 0);

  session.auto(5);
  assert.equal(session.running, true);
  assert.notEqual(session.timer, null);
  await new Promise((r) => setTimeout(r, 5 * SAMPLE_EVENTS.length + 40));
  assert.equal(session.cursor, SAMPLE_EVENTS.length);
  assert.equal(session.timer, null, '跑完要清掉定时器');
  session.dispose();
  assert.equal(worker.terminated, true);
});

test('暂停后不再消费事件；卸载 terminate 并让在途请求回到 cancelled', async () => {
  const worker = new FakeWorker();
  const { session } = makeSession(worker);
  const pending = session.load('x', {}, {});
  session.auto(30);
  session.pause();
  assert.equal(session.running, false);
  assert.equal(session.timer, null, '暂停要清掉定时器');
  assert.equal(session.cursor, 0, '暂停时还没消费事件');
  session.dispose(); // terminate 后未决请求应完成，避免测试自身挂起
  const cancelled = await pending;
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(worker.terminated, true);
  const after = await session.load('x', {}, {});
  assert.equal(after.status, 'cancelled', '卸载后不再新建 Worker');
});

test('取消执行会 terminate 旧 Worker，下一次预览自动重建', () => {
  const made = [];
  const session = new PreviewSession({ createWorker: () => { const w = new FakeWorker(); made.push(w); return w; } });
  void session.load('x', {}, {});
  session.cancelRun();
  assert.equal(made[0].terminated, true);
  void session.load('x', {}, {});
  assert.equal(made.length, 2);
  assert.equal(made[1].terminated, false);
  session.dispose();
});

test('速度只收紧、消息格式错要报错、事件契约里的动作都能映射到动画状态', async () => {
  const worker = new FakeWorker();
  const { session } = makeSession(worker);
  const errors = [];
  session.onError = (e) => errors.push(e);
  const p = session.load('x', {}, {});
  worker.reply({ type: 'rejected', id: worker.sent[0].id, error: { code: 'static', message: '缺少 source', line: 0, column: 0, offset: null } });
  const out = await p;
  assert.equal(out.status, 'rejected');
  assert.equal(errors[0].message, '缺少 source');
  for (const name of Object.keys(ACTION_FX)) assert.ok(POSES.includes(ACTION_FX[name]));
  assert.ok(SPEEDS.length >= 3 && SPEEDS.every((s) => s.ms > 0));
  const trace = buildTrace(SAMPLE_EVENTS, 3);
  assert.equal(trace.applied, 3);
  assert.equal(trace.total, SAMPLE_EVENTS.length);
  assert.equal(trace.scenarioVars.food, 2);
});

// ------------------------------------------------------------------ 契约与预算

test('前端 api.ts 用到的路径都在服务端路由里（防止接口漂移）', () => {
  const client = readFileSync(join(CW_DIR, 'api.ts'), 'utf8');
  const server = readFileSync('server/index.mjs', 'utf8');
  const paths = new Set();
  for (const m of client.matchAll(/["'`](\/api\/codeworld\/[A-Za-z0-9_/]*)["'`]/g)) paths.add(m[1]);
  assert.ok(paths.size >= 12, `api.ts 里只找到 ${paths.size} 条路径`);
  for (const p of paths) {
    const direct = server.includes(`"${p}"`);
    const byPattern = p === '/api/codeworld/tasks/cw-if-NN' || server.includes(p);
    if (!direct && !byPattern) assert.fail(`服务端没有注册路径 ${p}`);
  }
});

test('界面只用代码作画：app/codeworld 下没有二进制素材、没有第三方渲染库', () => {
  const files = readdirSync(CW_DIR);
  const banned = /\.(png|jpg|jpeg|gif|webp|svg|mp3|wav|ttf|woff2?)$/i;
  assert.deepEqual(files.filter((f) => banned.test(f)), []);
  const all = files.map((f) => readFileSync(join(CW_DIR, f), 'utf8')).join('\n');
  assert.ok(!/from ['"](phaser|pixi|three|lottie)/i.test(all), '没有引入 Phaser 等渲染库');
  assert.ok(!/https?:\/\/(cdn|unpkg|jsdelivr|fonts)/i.test(all), '界面不引用外部 CDN');
});

test('构建产物：CodeWorld 模块远小于 2MB，且不进首屏包', (t) => {
  if (!existsSync(join(DIST, 'assets'))) return t.skip('还没构建');
  const assets = readdirSync(join(DIST, 'assets'));
  const cw = assets.filter((f) => f.startsWith('CodeWorldApp') || f.startsWith('preview.worker'));
  assert.equal(cw.length, 3, `应当有 CodeWorld js/css 与 worker 三个独立文件，实际 ${cw.join(',')}`);
  let total = 0;
  for (const f of cw) total += statSync(join(DIST, 'assets', f)).size;
  assert.ok(total < 2 * 1024 * 1024, `CodeWorld 资源 ${total} 字节，超过 2MB 预算`);
  const entry = assets.find((f) => f.startsWith('index-') && f.endsWith('.js'));
  const css = assets.find((f) => f.startsWith('index-') && f.endsWith('.css'));
  const entryJs = readFileSync(join(DIST, 'assets', entry), 'utf8');
  assert.ok(!entryJs.includes('cw-taskitem'), '首屏 JS 里不该有 CodeWorld 界面代码');
  assert.ok(!entryJs.includes('drawPet'), '首屏 JS 里不该有宠物绘制代码');
  const entryCss = readFileSync(join(DIST, 'assets', css), 'utf8');
  assert.ok(!entryCss.includes('.cw-canvas'), '首屏 CSS 里不该有 CodeWorld 样式');
  const chunk = assets.find((f) => f.startsWith('CodeWorldApp') && f.endsWith('.js'));
  const workspace = assets.find((f) => f.startsWith('workspace-') && f.endsWith('.js'));
  assert.ok(workspace && entryJs.includes(workspace), '登录首屏按需加载工作台');
  assert.ok(!entryJs.includes(chunk), '登录首屏不直连游戏分包');
  const workspaceJs = readFileSync(join(DIST, 'assets', workspace), 'utf8');
  assert.ok(workspaceJs.includes(chunk), '工作台引用独立的游戏分包');
  assert.ok(!workspaceJs.includes('cw-taskitem'), '工作台不内联游戏代码');
});
