// CodeWorld 后端集成测试：班级开关、教师权限、存档与宠物动作、正式任务判题与奖励、
// 练习票联动（原子消费 + 同事务发奖 + 幂等）、跨学生隔离、重判、离线不衰减。
// 用临时 SQLite + 随机端口，不连生产库。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { TASKS } from "../lib/codeworld/tasks.mjs";
import {
  SPECIES,
  SKIN_UNLOCK_LEVEL,
  TASK_CARE_SUPPLY,
  xpForLevel,
  ITEMS,
  PRACTICE_REWARDS,
  ARENA_WIN_REWARD,
  PROMOTION_WIN_REWARD,
} from "../lib/codeworld/game.mjs";
import { questions } from "../server/questions.mjs";
import { makeSkin } from "./skin-fixture.mjs";

const dir = mkdtempSync(join(tmpdir(), "codeworld-api-"));
const password = "Codeworld-Password-123!";
const CLASS = "26计算机职教高考班";
const bank = new Map(questions.map((q) => [q.id, q]));
let backend, base;
const cookie = {};

const env = {
  ...process.env,
  DB_PATH: join(dir, "db.sqlite"),
  HOST: "127.0.0.1",
  ARENA_WAIT_MS: "80",
  OMLX_BASE_URL: "http://127.0.0.1:9/v1",
  OMLX_MODEL: "TEST-QWEN",
  OMLX_API_KEY: "TEST-KEY",
};

async function account(id, role) {
  const child = spawn(
    process.execPath,
    ["server/manage.mjs", "create", id, `学生${id}`, role],
    { env: { ...env, ACCOUNT_PASSWORD: password }, stdio: "pipe" },
  );
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
}
async function call(path, method = "GET", data, who) {
  return fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Classroom-Request": "1",
      ...(who ? { Cookie: cookie[who] } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}
async function api(path, method = "GET", data, who) {
  const r = await call(path, method, data, who);
  return [r.status, await r.json()];
}
// 只有断言「这次调用必须成功」时使用：失败就把服务端给的原因抛出来，便于定位。
async function ok(path, method = "GET", data, who) {
  const [status, body] = await api(path, method, data, who);
  if (status >= 400) throw new Error(`${method} ${path} -> ${status} ${body.error ?? ""}`);
  return body;
}

function sql(statement, ...args) {
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { run } = await import('./server/db.mjs'); run(process.env.STMT, ...JSON.parse(process.env.ARGS));`,
    ],
    { env: { ...env, STMT: statement, ARGS: JSON.stringify(args) }, stdio: "pipe" },
  );
}
function rows(statement) {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { all } from './server/db.mjs'; process.stdout.write(JSON.stringify(all(process.env.STMT)));`,
      ],
      { env: { ...env, STMT: statement }, stdio: "pipe" },
    ).toString(),
  );
}

const task = (id) => TASKS.find((t) => t.id === id);

before(async () => {
  for (const [id, role] of [
    ["cw_teacher", "teacher"],
    ["cw_a", "student"],
    ["cw_b", "student"],
  ])
    await account(id, role);
  backend = spawn(process.execPath, ["server/index.mjs"], {
    env: { ...env, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const startup = await new Promise((resolve, reject) => {
    backend.stdout.once("data", (c) => resolve(c.toString()));
    backend.once("error", reject);
    setTimeout(() => reject(Error("startup timeout")), 10000).unref();
  });
  base = startup.trim().split(" ").pop();
  for (const id of ["cw_teacher", "cw_a", "cw_b"]) {
    const r = await fetch(`${base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Classroom-Request": "1" },
      body: JSON.stringify({ id, password }),
    });
    assert.equal(r.status, 200, `登录 ${id} 失败：${await r.text()}`);
    cookie[id] = r.headers.get("set-cookie").split(";")[0];
  }
});
after(async () => {
  backend?.kill("SIGTERM");
  await once(backend, "exit");
  rmSync(dir, { recursive: true, force: true });
});

test("默认全班关闭：学生连任务列表都进不来", async () => {
  const cfg = await ok("/api/codeworld/config", "GET", undefined, "cw_a");
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.classroomMode, false);
  assert.equal(cfg.taskCount, TASKS.length);
  assert.equal(cfg.language, "codeworld-c-subset/1");
  const [status, body] = await api("/api/codeworld/tasks", "GET", undefined, "cw_a");
  assert.equal(status, 403);
  assert.match(body.error, /还没有开放/);
  const [s2] = await api(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-01", code: task("cw-if-01").solution },
    "cw_a",
  );
  assert.equal(s2, 403);
});

test("教师按班开关，学生不能自己开", async () => {
  const { classes } = await ok("/api/codeworld/teacher/classes", "GET", undefined, "cw_teacher");
  const row = classes.find((c) => c.class === CLASS);
  assert.ok(row, "教师看不到自己班");
  assert.equal(row.enabled, 0);
  assert.equal(row.saves, 0);
  const [selfServe] = await api(
    "/api/codeworld/teacher/classes",
    "POST",
    { class: CLASS, enabled: true },
    "cw_a",
  );
  assert.equal(selfServe, 403);
  const opened = await ok(
    "/api/codeworld/teacher/classes",
    "POST",
    { class: CLASS, enabled: true },
    "cw_teacher",
  );
  assert.equal(opened.enabled, 1);
  const cfg = await ok("/api/codeworld/config", "GET", undefined, "cw_a");
  assert.equal(cfg.enabled, true);
});

test("孵化/起名领取：三种宠物差异明显，未孵化不能做动作", async () => {
  const [bad] = await api("/api/codeworld/save/egg", "POST", { species: "pikachu" }, "cw_a");
  assert.equal(bad, 400);
  const egg = await ok("/api/codeworld/save/egg", "POST", { species: "huoli" }, "cw_a");
  assert.equal(egg.save.hatched, false);
  assert.equal(egg.save.stage, 1);
  assert.equal(egg.save.petName, "");
  assert.equal(egg.save.hunger, SPECIES.huoli.base.hunger);
  const [actTooEarly, early] = await api("/api/codeworld/pet/act", "POST", { action: "feed" }, "cw_a");
  assert.equal(actTooEarly, 409);
  assert.match(early.error, /还没孵化/);
  const [eggAgain] = await api("/api/codeworld/save/egg", "POST", { species: "tanko" }, "cw_a");
  assert.equal(eggAgain, 409);
  const [noName] = await api("/api/codeworld/save/hatch", "POST", { name: "  " }, "cw_a");
  assert.equal(noName, 400);
  const named = await ok("/api/codeworld/save/hatch", "POST", { name: "小炭" }, "cw_a");
  assert.equal(named.save.petName, "小炭");
  assert.equal(named.save.hatched, true);
  assert.equal(named.save.coins, SPECIES.huoli.starter.coins);
  assert.equal(named.save.inventory.food, SPECIES.huoli.starter.items.food);
  const [again] = await api("/api/codeworld/save/hatch", "POST", { name: "换个名" }, "cw_a");
  assert.equal(again, 409);
  // 差异明显：基础属性不同、阶段名不同、道具与经验系数不同
  assert.notEqual(SPECIES.huoli.base.hunger, SPECIES.tanko.base.hunger);
  assert.notEqual(SPECIES.tanko.base.energy, SPECIES.leki.base.energy);
  assert.ok(
    new Set([SPECIES.huoli.stages.join(), SPECIES.tanko.stages.join(), SPECIES.leki.stages.join()])
      .size === 3,
  );
  for (const s of Object.values(SPECIES)) assert.equal(s.stages.length, 3);
  const b = await ok("/api/codeworld/save/egg", "POST", { species: "tanko" }, "cw_b");
  assert.equal(b.save.hunger, SPECIES.tanko.base.hunger);
  await ok("/api/codeworld/save/hatch", "POST", { name: "苔苔" }, "cw_b");
  assert.equal(rows(`SELECT COUNT(*) n FROM codeworld_saves`)[0].n, 2);
});

test("动作是服务端算的：喂食消耗库存、睡觉挡住别的动作、离线不衰减", async () => {
  const before = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const fed = await ok("/api/codeworld/pet/act", "POST", { action: "feed" }, "cw_a");
  assert.ok(fed.save.hunger > before.hunger || fed.save.hunger === 100);
  assert.equal(fed.save.inventory.food, before.inventory.food - 1);
  const played = await ok("/api/codeworld/pet/act", "POST", { action: "play" }, "cw_a");
  assert.ok(played.save.energy < fed.save.energy);
  assert.ok(played.save.xp > played.save.xp - played.xpGained);
  const sleepResults = await Promise.all(Array.from({ length: 3 }, () =>
    api("/api/codeworld/pet/act", "POST", { action: "sleep" }, "cw_a"),
  ));
  const successes = sleepResults.filter(([status]) => status === 200);
  assert.equal(successes.length, 1);
  assert.equal(sleepResults.filter(([status]) => status === 409).length, 2);
  const slept = successes[0][1];
  assert.equal(slept.save.state, "sleeping");
  const [entry] = rows("SELECT created FROM codeworld_action_log WHERE user_id='cw_a' AND action='sleep'");
  assert.equal(slept.save.sleepAvailableAt, entry.created + 86_400_000);
  const [blocked] = await api("/api/codeworld/pet/act", "POST", { action: "train" }, "cw_a");
  assert.equal(blocked, 400);
  const awake = await ok("/api/codeworld/pet/act", "POST", { action: "wake" }, "cw_a");
  assert.equal(awake.save.state, "awake");
  assert.equal(awake.save.sleepAvailableAt, slept.save.sleepAvailableAt);
  const [cooldown, rejected] = await api("/api/codeworld/pet/act", "POST", { action: "sleep" }, "cw_a");
  assert.equal(cooldown, 409);
  assert.match(rejected.error, /每 24 小时只能睡一次.*下次可睡/);
  const fresh = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(fresh.sleepAvailableAt, slept.save.sleepAvailableAt);
  assert.equal(fresh.energy, awake.save.energy);
  assert.equal(rows("SELECT count(*) n FROM codeworld_action_log WHERE user_id='cw_a' AND action='sleep'")[0].n, 1);
  const [badAction] = await api("/api/codeworld/pet/act", "POST", { action: "dance" }, "cw_a");
  assert.equal(badAction, 400);
  // 把库存清零后再喂 → 应该被挡住（去商店买）
  sql("UPDATE codeworld_items SET qty=0 WHERE user_id='cw_a'");
  const [noFood] = await api("/api/codeworld/pet/act", "POST", { action: "feed" }, "cw_a");
  assert.equal(noFood, 400);
  // 离线：last_seen 放到很久以前，再读存档也不能改属性
  sql("UPDATE codeworld_saves SET last_seen=? WHERE user_id='cw_a'", Date.now() - 30 * 86400000);
  const then = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const now = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.deepEqual(
    [now.hunger, now.mood, now.energy, now.coins, now.xp, now.stage],
    [then.hunger, then.mood, then.energy, then.coins, then.xp, then.stage],
  );
  assert.ok(now.lastSeen > then.lastSeen || now.lastSeen >= then.lastSeen);
});

test("睡觉按学生独立计时，24 小时到期才能重新入睡", async () => {
  const actionPath = "/api/codeworld/pet/act";
  const sleep = { action: "sleep" };
  const b = await ok(actionPath, "POST", sleep, "cw_b");
  assert.equal(b.save.state, "sleeping");
  await ok(actionPath, "POST", { action: "wake" }, "cw_b");

  const now = Date.now();
  const update = "UPDATE codeworld_action_log SET created=? WHERE user_id='cw_a' AND action='sleep'";
  sql(update, now - 86_400_000 + 60_000);
  const [stillCooling] = await api(actionPath, "POST", sleep, "cw_a");
  assert.equal(stillCooling, 409);
  sql(update, now - 86_400_000);
  const expired = await ok("/api/codeworld/save", "GET", undefined, "cw_a");
  assert.equal(expired.save.sleepAvailableAt, null);
  const a = await ok(actionPath, "POST", sleep, "cw_a");
  assert.ok(a.save.sleepAvailableAt > now);
  await ok(actionPath, "POST", { action: "wake" }, "cw_a");
});

test("商店与房屋：金币只在服务端扣，金币不足直接挡", async () => {
  sql("UPDATE codeworld_saves SET coins=coins+400 WHERE user_id='cw_a'");
  const save = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const item = Object.values(ITEMS)[0];
  const bought = await ok("/api/codeworld/shop/buy", "POST", { item: item.id, qty: 2 }, "cw_a");
  assert.equal(bought.save.coins, save.coins - item.price * 2);
  assert.equal(bought.save.inventory[item.id], save.inventory[item.id] + 2);
  const [poor] = await api("/api/codeworld/shop/buy", "POST", { item: "blanket", qty: 20 }, "cw_a");
  assert.equal(poor, 400);
  const [badItem] = await api("/api/codeworld/shop/buy", "POST", { item: "sword", qty: 1 }, "cw_a");
  assert.equal(badItem, 400);
  const house = await ok("/api/codeworld/house/buy", "POST", { house: "cabin" }, "cw_a");
  assert.equal(house.save.house, "cabin");
  const [same] = await api("/api/codeworld/house/buy", "POST", { house: "cabin" }, "cw_a");
  assert.equal(same, 409);
});

test("正式任务：服务端重跑，客户端不传测试输入；奖励只发一次", async () => {
  const list = await ok("/api/codeworld/tasks", "GET", undefined, "cw_a");
  assert.equal(list.tasks.length, TASKS.length);
  const one = list.tasks.find((t) => t.id === "cw-if-04");
  assert.equal(one.solution, undefined);
  assert.equal(one.anti, undefined);
  assert.ok(one.cases.every((c) => c.expect), "公开用例要能看到期望");
  assert.equal(one.cases.length < task("cw-if-04").cases.length, true, "有用例没公开（防背答案）");
  assert.equal(one.progress, null);

  const careBefore = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const first = await ok(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-04", code: task("cw-if-04").solution },
    "cw_a",
  );
  assert.equal(first.result.passed, true);
  assert.equal(first.result.judgedBy, "server");
  assert.equal(first.result.totalCases, task("cw-if-04").cases.length);
  // 小木屋：任务金币按房屋加成放大（学生传的数字不算数）
  assert.equal(first.reward.coins, Math.round(task("cw-if-04").reward.coins * 1.15));
  assert.equal(first.reward.xp, task("cw-if-04").reward.xp);
  assert.equal(first.rewarded, true);
  assert.equal(first.reward.items.food,TASK_CARE_SUPPLY.food);
  const careAfter = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(careAfter.inventory.food,careBefore.inventory.food+TASK_CARE_SUPPLY.food);
  assert.equal(careAfter.energy,Math.min(100,careBefore.energy+TASK_CARE_SUPPLY.energy));

  const again = await ok(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-04", code: task("cw-if-04").solution },
    "cw_a",
  );
  assert.equal(again.result.passed, true);
  assert.equal(again.rewarded, false);
  assert.equal(again.reward, null);
  assert.equal(again.progress.attempts, 2);
  const careReplay = (await ok("/api/codeworld/save","GET",undefined,"cw_a")).save;
  assert.equal(careReplay.inventory.food,careAfter.inventory.food);
  assert.equal(careReplay.energy,careAfter.energy);

  const wrong = await ok(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-04", code: task("cw-if-04").anti },
    "cw_a",
  );
  assert.equal(wrong.result.passed, false);
  assert.ok(wrong.result.cases.some((c) => !c.passed));
  assert.equal(wrong.rewarded, false);

  const [unknown] = await api(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-99", code: "int a = 1;" },
    "cw_a",
  );
  assert.equal(unknown, 404);
  const [tooLong] = await api(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-01", code: "// " + "x".repeat(5000) },
    "cw_a",
  );
  assert.equal(tooLong, 400);
});

test("拼接类任务：少一块就不判过", async () => {
  const t = task("cw-if-17");
  const [status, body] = await api(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: t.id, code: "int need = 3;\nfeed();" },
    "cw_a",
  );
  assert.equal(status, 200);
  assert.equal(body.result.passed, false);
  assert.equal(body.result.reason, "missing-pieces");
  assert.deepEqual(body.result.missingPieces, ["if (food < need) {", "}"]);
});

test("并发重复提交只发一份奖，跨学生互不串档", async () => {
  const t = task("cw-if-02");
  const before = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const hits = await Promise.all(
    Array.from({ length: 3 }, () => call("/api/codeworld/tasks/submit", "POST", { taskId: t.id, code: t.solution }, "cw_a")),
  );
  const bodies = await Promise.all(hits.map((h) => h.json()));
  const rewarded = bodies.filter((b, i) => hits[i].status === 200 && b.rewarded).length;
  assert.equal(rewarded, 1, "同一次任务只该发一次奖");
  const after = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(after.coins, before.coins + Math.round(t.reward.coins * 1.15));
  const audit = await ok(`/api/codeworld/teacher/audit?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_teacher");
  assert.equal(audit.filter((r) => r.kind === "task" && r.ref === t.id).length, 1);
  // 另一个学生做同一题，不该看到别人的进度
  const b = await ok(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: t.id, code: task(t.id).anti },
    "cw_b",
  );
  assert.equal(b.result.passed, false);
  const bList = await ok("/api/codeworld/tasks", "GET", undefined, "cw_b");
  assert.equal(bList.tasks.find((x) => x.id === t.id).progress.attempts, 1);
  const aList = await ok("/api/codeworld/tasks", "GET", undefined, "cw_a");
  assert.equal(aList.tasks.find((x) => x.id === t.id).progress.passed, true);
  const otherSave = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  assert.notEqual(otherSave.petName, before.petName);
  // 模拟升级前已经给 A 发过这题：A 的旧流水不重发，不能挡住 B 首次领同一题。
  sql("UPDATE codeworld_reward_log SET key=? WHERE user_id=? AND kind='task' AND ref=?", `task:${t.id}`, "cw_a", t.id);
  const data = { taskId: t.id, code: t.solution };
  const [retry, other] = await Promise.all([
    ok("/api/codeworld/tasks/submit", "POST", data, "cw_a"),
    ok("/api/codeworld/tasks/submit", "POST", data, "cw_b"),
  ]);
  assert.equal(retry.rewarded, false);
  assert.equal(other.rewarded, true);
  assert.equal(other.reward.coins, t.reward.coins);
  assert.equal((await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save.coins, otherSave.coins + other.reward.coins);
});

test("课堂模式：只开放到教师指定的课，越过的课提交被挡", async () => {
  await ok(
    "/api/codeworld/teacher/classes",
    "POST",
    { class: CLASS, enabled: true, classroomMode: true, maxOrder: 3 },
    "cw_teacher",
  );
  const list = await ok("/api/codeworld/tasks", "GET", undefined, "cw_b");
  assert.equal(list.tasks.filter((t) => !t.locked).length, 3);
  const [locked] = await api(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-09", code: task("cw-if-09").solution },
    "cw_b",
  );
  assert.equal(locked, 403);
  await ok(
    "/api/codeworld/teacher/classes",
    "POST",
    { class: CLASS, enabled: true, classroomMode: false, maxOrder: 0 },
    "cw_teacher",
  );
  const done = await ok(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-09", code: task("cw-if-09").solution },
    "cw_b",
  );
  assert.equal(done.result.passed, true);
  const [badRange] = await api(
    "/api/codeworld/teacher/classes",
    "POST",
    { class: CLASS, enabled: true, classroomMode: true, maxOrder: 999 },
    "cw_teacher",
  );
  assert.equal(badRange, 400);
});

test("教师重判不发奖；学生不能调教师接口", async () => {
  const auditBefore = await ok(`/api/codeworld/teacher/audit?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_teacher");
  const view = await ok(
    "/api/codeworld/teacher/rejudge",
    "POST",
    { userId: "cw_a", taskId: "cw-if-02" },
    "cw_teacher",
  );
  assert.equal(view.result.passed, true);
  assert.equal(view.result.judgedBy, "server-rejudge");
  assert.equal(view.submission.taskRev, view.result.taskRev);
  const auditAfter = await ok(`/api/codeworld/teacher/audit?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_teacher");
  assert.equal(auditAfter.length, auditBefore.length, "重判不该新增奖励流水");
  const [studentRejudge] = await api(
    "/api/codeworld/teacher/rejudge",
    "POST",
    { userId: "cw_a", taskId: "cw-if-02" },
    "cw_b",
  );
  assert.equal(studentRejudge, 403);
  const [studentSummary] = await api(`/api/codeworld/teacher/summary?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_a");
  assert.equal(studentSummary, 403);
  const subs = await ok(
    `/api/codeworld/teacher/submissions?class=${encodeURIComponent(CLASS)}&taskId=cw-if-02`,
    "GET",
    undefined,
    "cw_teacher",
  );
  assert.ok(subs.length >= 2);
  assert.ok(subs.every((s) => s.code));
});

test("分层练习联动：票一次性、按层级提升体力与金币、重放不重复发、体力封顶100", async () => {
  // 先把 cw_a 体力调低到 30，清晰观察 1/2/3 级练习对体力与金币的递增提升
  sql("UPDATE codeworld_saves SET energy=30 WHERE user_id='cw_a'");
  const topicName = "运算与表达式";
  const solveOnce = async (who) => {
    const q = await ok(`/api/practice?topic=${encodeURIComponent(topicName)}`, "GET", undefined, who);
    const b = bank.get(q.id);
    assert.ok(b, "服务端发了一张不在题库里的题");
    const res = await ok("/api/practice", "POST", { ticket: q.ticket, answer: b.answer }, who);
    return { q, b, res };
  };

  // 第 1 题（1 级基础巩固）：小木屋 1.15 倍率
  const save0 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const attemptsBefore = rows("SELECT COUNT(*) n FROM attempts WHERE user_id='cw_a'")[0].n;
  const l1 = await solveOnce("cw_a");
  assert.equal(l1.q.level, 1);
  assert.equal(l1.res.correct, true);
  const l1Coins = Math.round(PRACTICE_REWARDS[1].coins * 1.15);
  assert.equal(l1.res.reward.level, 1);
  assert.equal(l1.res.reward.coins, l1Coins);
  assert.equal(l1.res.reward.energy, PRACTICE_REWARDS[1].energy);
  assert.equal(l1.res.reward.xp, PRACTICE_REWARDS[1].xp);
  assert.match(l1.res.reward.key, /^practice:/);
  const save1 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(save1.coins, save0.coins + l1Coins);
  assert.equal(save1.energy, save0.energy + PRACTICE_REWARDS[1].energy);
  assert.equal(rows("SELECT COUNT(*) n FROM attempts WHERE user_id='cw_a'")[0].n, attemptsBefore + 1);

  // 重放同一张票：既不能再写 attempts，也不能再发奖（金币与体力都不变）
  const [replay] = await api(
    "/api/practice",
    "POST",
    { ticket: l1.q.ticket, answer: l1.b.answer },
    "cw_a",
  );
  assert.equal(replay, 409);
  assert.equal(rows("SELECT COUNT(*) n FROM attempts WHERE user_id='cw_a'")[0].n, attemptsBefore + 1);
  const afterReplay = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(afterReplay.coins, save1.coins);
  assert.equal(afterReplay.energy, save1.energy);

  // 再连续答对 2 道 1 级题，触发升到 2 级（进阶练习）
  await solveOnce("cw_a");
  await solveOnce("cw_a");
  const beforeL2 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const l2 = await solveOnce("cw_a");
  assert.equal(l2.q.level, 2, "连对 3 题后应升至 2 级进阶练习");
  const l2Coins = Math.round(PRACTICE_REWARDS[2].coins * 1.15);
  assert.equal(l2.res.reward.level, 2);
  assert.equal(l2.res.reward.coins, l2Coins);
  assert.equal(l2.res.reward.energy, PRACTICE_REWARDS[2].energy);
  assert.equal(l2.res.reward.xp, PRACTICE_REWARDS[2].xp);
  const afterL2 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(afterL2.coins, beforeL2.coins + l2Coins);
  assert.equal(afterL2.energy, beforeL2.energy + PRACTICE_REWARDS[2].energy);

  // 再连对 2 道 2 级题，升至 3 级（综合应用）
  await solveOnce("cw_a");
  await solveOnce("cw_a");
  const beforeL3 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const l3 = await solveOnce("cw_a");
  assert.equal(l3.q.level, 3, "连对 3 道 2 级题后应升至 3 级综合应用");
  const l3Coins = Math.round(PRACTICE_REWARDS[3].coins * 1.15);
  assert.equal(l3.res.reward.level, 3);
  assert.equal(l3.res.reward.coins, l3Coins);
  assert.equal(l3.res.reward.energy, PRACTICE_REWARDS[3].energy);
  assert.equal(l3.res.reward.xp, PRACTICE_REWARDS[3].xp);
  const afterL3 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(afterL3.coins, beforeL3.coins + l3Coins);
  assert.equal(afterL3.energy, beforeL3.energy + PRACTICE_REWARDS[3].energy);

  // 体力接近上限（98）时，答对 3 级题体力封顶 100，金币仍正常发放
  sql("UPDATE codeworld_saves SET energy=98 WHERE user_id='cw_a'");
  const beforeCap = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const capped = await solveOnce("cw_a");
  assert.equal(capped.res.reward.energy, 2);
  assert.equal(capped.res.reward.energyCapped, true);
  assert.equal(capped.res.reward.coins, l3Coins);
  const afterCap = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(afterCap.energy, 100);
  assert.equal(afterCap.coins, beforeCap.coins + l3Coins);

  // 答错不发奖（金币、体力、流水均不增）
  const auditBeforeWrong = (
    await ok(`/api/codeworld/teacher/audit?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_teacher")
  ).filter((r) => r.kind === "practice");
  let wrongQ = null;
  for (let i = 0; i < 12 && !wrongQ; i++) {
    const q = await ok(`/api/practice?topic=${encodeURIComponent("if语句")}`, "GET", undefined, "cw_a");
    const b = bank.get(q.id);
    if (b.options.length) wrongQ = { q, b };
    else await api("/api/practice", "POST", { ticket: q.ticket, answer: "0" }, "cw_a");
  }
  const wrongAnswer = wrongQ.b.options.find((o) => o !== wrongQ.b.answer);
  const bad = await ok("/api/practice", "POST", { ticket: wrongQ.q.ticket, answer: wrongAnswer }, "cw_a");
  assert.equal(bad.correct, false);
  assert.equal(bad.reward, undefined);
  const auditAfterWrong = (
    await ok(`/api/codeworld/teacher/audit?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_teacher")
  ).filter((r) => r.kind === "practice");
  assert.equal(auditAfterWrong.length, auditBeforeWrong.length);
  assert.ok(auditAfterWrong.every((r) => typeof r.energy === "number"));
});

test("排位赛与晋级赛胜出联动：胜者增加体力与金币，败者不加，重查不重复发", async () => {
  // 1) 真人对局：cw_a 与 cw_b 匹配，cw_a 全对获胜，cw_b 全错落败
  sql("UPDATE codeworld_saves SET energy=40 WHERE user_id='cw_a'");
  sql("UPDATE codeworld_saves SET energy=40 WHERE user_id='cw_b'");
  const a0 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const b0 = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;

  const joinA = await ok("/api/arena/join", "POST", {}, "cw_a");
  const joinB = await ok("/api/arena/join", "POST", {}, "cw_b");
  assert.equal(joinA.match.id, joinB.match.id, "同班两名学生应匹配到同一局");
  const matchId = joinA.match.id;
  const qRow = rows(
    `SELECT q.kind, q.answer, q.items FROM arena_matches m JOIN arena_questions q ON q.id=m.question_id WHERE m.id=${matchId}`,
  )[0];
  assert.ok(qRow);
  const winBody =
    qRow.kind && qRow.kind !== "code"
      ? { matchId, answers: JSON.parse(qRow.answer) }
      : { matchId, code: qRow.answer };
  const loseBody =
    qRow.kind && qRow.kind !== "code"
      ? { matchId, answers: JSON.parse(qRow.answer).map(() => "__WRONG__") }
      : { matchId, code: "int main(void){return 0;}" };

  // cw_a 先交，cw_b 后交触发定局
  const ansA = await ok("/api/arena/answer", "POST", winBody, "cw_a");
  assert.equal(ansA.match.result.pending, true);
  const ansB = await ok("/api/arena/answer", "POST", loseBody, "cw_b");
  assert.equal(ansB.match.status, "over");
  assert.equal(ansB.match.result.win, false);
  assert.equal(ansB.match.result.codeworldReward, null);

  const expectedArenaCoins = Math.round(ARENA_WIN_REWARD.coins * 1.15); // cw_a 住小木屋
  const a1 = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  const b1 = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  assert.equal(a1.coins, a0.coins + expectedArenaCoins);
  assert.equal(a1.energy, a0.energy + ARENA_WIN_REWARD.energy);
  assert.equal(a1.xp, a0.xp + ARENA_WIN_REWARD.xp);
  assert.equal(b1.coins, b0.coins, "败者不应增加金币");
  assert.equal(b1.energy, b0.energy, "败者不应增加体力");
  // cw_a 轮询刚结束的对局状态时，也能看到自己的 CodeWorld 奖励
  const pollA = await ok(`/api/arena/status?matchId=${matchId}`, "GET", undefined, "cw_a");
  assert.equal(pollA.match.result.win, true);
  assert.equal(pollA.match.result.codeworldReward.coins, expectedArenaCoins);
  assert.equal(pollA.match.result.codeworldReward.energy, ARENA_WIN_REWARD.energy);

  // 2) 人机对局胜出：cw_b 单独匹配，等 AI 加入后战胜 AI，拿到排位奖励（cw_b 住纸盒窝 1.0 倍率）
  await ok("/api/arena/join", "POST", {}, "cw_b");
  await new Promise((r) => setTimeout(r, 120));
  const statusAi = await ok("/api/arena/status", "GET", undefined, "cw_b");
  assert.equal(statusAi.match.ai, true);
  assert.equal(statusAi.match.status, "play");
  const aiMatchId = statusAi.match.id;
  const aiQ = rows(
    `SELECT q.kind, q.answer FROM arena_matches m JOIN arena_questions q ON q.id=m.question_id WHERE m.id=${aiMatchId}`,
  )[0];
  const aiWinBody =
    aiQ.kind && aiQ.kind !== "code"
      ? { matchId: aiMatchId, answers: JSON.parse(aiQ.answer) }
      : { matchId: aiMatchId, code: aiQ.answer };
  const aiRes = await ok("/api/arena/answer", "POST", aiWinBody, "cw_b");
  assert.equal(aiRes.match.status, "over");
  assert.equal(aiRes.match.result.win, true);
  assert.equal(aiRes.match.result.codeworldReward.coins, ARENA_WIN_REWARD.coins);
  assert.equal(aiRes.match.result.codeworldReward.energy, ARENA_WIN_REWARD.energy);
  assert.equal(aiRes.match.result.codeworldReward.key, `arena:${aiMatchId}`);
  const b2 = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  assert.equal(b2.coins, b1.coins + ARENA_WIN_REWARD.coins);
  assert.equal(b2.energy, b1.energy + ARENA_WIN_REWARD.energy);

  // 重复轮询状态不会再次发奖
  await ok("/api/arena/status", "GET", undefined, "cw_b");
  const b2Again = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  assert.equal(b2Again.coins, b2.coins);
  assert.equal(b2Again.energy, b2.energy);

  // 3) 晋级赛胜出：给 cw_b 满 10 星开晋级赛，通过要求题数后获得晋级体力与金币奖励
  sql("UPDATE arena_ranks SET stars=10, tier=0 WHERE user_id='cw_b'");
  sql("UPDATE codeworld_saves SET energy=50 WHERE user_id='cw_b'");
  const bPrePromo = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  const promoStart = await ok("/api/arena/promotion/start", "POST", {}, "cw_b");
  const promoId = promoStart.promotion.id;
  const promoQs = JSON.parse(rows(`SELECT questions FROM promotions WHERE id=${promoId}`)[0].questions);
  let promoOut = null;
  for (let i = 0; i < promoStart.promotion.need; i++) {
    promoOut = await ok(
      "/api/arena/promotion/answer",
      "POST",
      { promotionId: promoId, code: promoQs[i].answer },
      "cw_b",
    );
  }
  assert.equal(promoOut.promotion.status, "over");
  assert.equal(promoOut.promotion.promoted, true);
  assert.equal(promoOut.promotion.codeworldReward.coins, PROMOTION_WIN_REWARD.coins);
  assert.equal(promoOut.promotion.codeworldReward.energy, PROMOTION_WIN_REWARD.energy);
  assert.equal(promoOut.promotion.codeworldReward.key, `promotion:${promoId}`);
  const bPostPromo = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  assert.equal(bPostPromo.coins, bPrePromo.coins + PROMOTION_WIN_REWARD.coins);
  assert.equal(bPostPromo.energy, bPrePromo.energy + PROMOTION_WIN_REWARD.energy);

  // 教师审计流水能看到 arena 与 promotion 的金币与体力记录
  const audit = await ok(
    `/api/codeworld/teacher/audit?class=${encodeURIComponent(CLASS)}`,
    "GET",
    undefined,
    "cw_teacher",
  );
  const arenaRow = audit.find((r) => r.key === `arena:${matchId}`);
  const promoRow = audit.find((r) => r.key === `promotion:${promoId}`);
  assert.ok(arenaRow && arenaRow.kind === "arena" && arenaRow.energy === ARENA_WIN_REWARD.energy);
  assert.ok(promoRow && promoRow.kind === "promotion" && promoRow.energy === PROMOTION_WIN_REWARD.energy);
});

test("班级关掉后学生进不来，但存档和数据都不丢", async () => {
  await ok("/api/codeworld/teacher/classes", "POST", { class: CLASS, enabled: false }, "cw_teacher");
  const [closed] = await api("/api/codeworld/save", "GET", undefined, "cw_a");
  assert.equal(closed, 403);
  const [closedSubmit] = await api(
    "/api/codeworld/tasks/submit",
    "POST",
    { taskId: "cw-if-01", code: task("cw-if-01").solution },
    "cw_a",
  );
  assert.equal(closedSubmit, 403);
  // 关掉班级不删存档；重新打开后原样还在
  await ok("/api/codeworld/teacher/classes", "POST", { class: CLASS, enabled: true }, "cw_teacher");
  const save = (await ok("/api/codeworld/save", "GET", undefined, "cw_a")).save;
  assert.equal(save.petName, "小炭");
  const t = await ok(`/api/codeworld/teacher/summary?class=${encodeURIComponent(CLASS)}`, "GET", undefined, "cw_teacher");
  assert.equal(t.students.length, 2);
  assert.ok(t.students.every((s) => s.has_save === 1));
});

test("学习技能树：选择路线、真实任务解锁、课堂目标、换路线不损失存档", async () => {
  const before = (await ok("/api/codeworld/save", "GET", undefined, "cw_b")).save;
  const [invalid] = await api("/api/codeworld/pet/learning-path","POST",{path:"invalid"},"cw_b");
  assert.equal(invalid,400);
  const [teacher] = await api("/api/codeworld/pet/learning-path","POST",{path:"keeper"},"cw_teacher");
  assert.equal(teacher,403);
  const chosen = (await ok("/api/codeworld/pet/learning-path","POST",{path:"keeper",userId:"cw_a"},"cw_b")).save;
  assert.equal(chosen.learning.path,"keeper");
  for (const field of ["xp","coins","stage","energy","hunger","mood","petName"]) assert.equal(chosen[field],before[field], field);
  assert.notEqual((await ok("/api/codeworld/save","GET",undefined,"cw_a")).save.learning.path, "keeper");
  await ok("/api/codeworld/teacher/classes","POST",{class:CLASS,enabled:true,classroomMode:true,maxOrder:9},"cw_teacher");
  const goal = (await ok("/api/codeworld/save","GET",undefined,"cw_b")).save.learning;
  assert.equal(goal.goal.taskId,"cw-if-09");
  assert.equal(goal.skills.find(s=>s.id==="switch").nextTask,null);
  assert.ok(!goal.skills.find(s=>s.id==="if").unlocked);
  for (const id of ["cw-if-01","cw-if-02","cw-if-03","cw-if-04","cw-if-09"]) {
    const result=await ok("/api/codeworld/tasks/submit","POST",{taskId:id,code:task(id).solution},"cw_b");
    assert.equal(result.result.passed,true,id);
  }
  const passed=(await ok("/api/codeworld/save","GET",undefined,"cw_b")).save;
  assert.equal(passed.learning.skills.find(s=>s.id==="if").unlocked,true);
  assert.equal(passed.learning.goal.completed,true);
  const switched=(await ok("/api/codeworld/pet/learning-path","POST",{path:"strategist"},"cw_b")).save;
  assert.equal(switched.learning.path,"strategist");
  assert.equal(switched.learning.skills.find(s=>s.id==="if").unlocked,true);
  assert.equal(switched.coins,passed.coins);
  assert.equal(switched.xp,passed.xp);
  await ok("/api/codeworld/teacher/classes","POST",{class:CLASS,enabled:true,classroomMode:false,maxOrder:0},"cw_teacher");
});

test("学习奖励：不同票据的同题不刷奖、错题首次纠正、七天间隔复习", async () => {
  const question = bank.get("cw-data-01");
  const other = bank.get("cw-data-02");
  // 每张票均由真实 GET 接口发放；临时测试库固定题号，验证独立票据不等于不同题目。
  const submit = async (q, answer) => {
    const ticket = await ok("/api/practice?topic="+encodeURIComponent(q.topic),"GET",undefined,"cw_b");
    sql("UPDATE tickets SET question_id=? WHERE id=? AND user_id=?",q.id,ticket.ticket,"cw_b");
    return ok("/api/practice","POST",{ticket:ticket.ticket,answer},"cw_b");
  };
  const first = await submit(question, question.answer);
  assert.equal(first.reward.reason,"first");
  const firstSave = (await ok("/api/codeworld/save","GET",undefined,"cw_b")).save;
  const duplicate=await submit(question,question.answer);
  assert.equal(duplicate.correct,true); assert.equal(duplicate.reward,undefined); assert.equal(duplicate.practiceReview,true);
  const repeatSave = (await ok("/api/codeworld/save","GET",undefined,"cw_b")).save;
  assert.equal(repeatSave.coins, firstSave.coins); assert.equal(repeatSave.xp,firstSave.xp);
  assert.equal(repeatSave.learning.uniqueCorrect,firstSave.learning.uniqueCorrect);
  const wrong=await submit(other,other.options.find(a=>a!==other.answer));
  assert.equal(wrong.correct,false); assert.equal(wrong.reward,undefined);
  const corrected=await submit(other,other.answer);
  assert.equal(corrected.reward.reason,"corrected");
  assert.equal(corrected.reward.xp,PRACTICE_REWARDS[other.level].xp);
  const now=Date.now();
  sql("UPDATE attempts SET created=? WHERE user_id=? AND question_id=? AND correct=1", now-8*86400000,"cw_b",question.id);
  const review=await submit(question,question.answer);
  assert.equal(review.reward.reason,"review");
  assert.equal(review.reward.coins,2);
  assert.equal(review.reward.xp,3);
  const again=await submit(question,question.answer);
  assert.equal(again.reward,undefined);
  const current=(await ok("/api/codeworld/save","GET",undefined,"cw_b")).save;
  assert.equal(current.learning.corrected,firstSave.learning.corrected+1);
});

test("私有皮肤：等级门槛、本人上传/替换/恢复、跨学生隔离、拒绝异常图、存档不变", async () => {
  sql("UPDATE codeworld_saves SET level=?,xp=? WHERE user_id='cw_a'",SKIN_UNLOCK_LEVEL-1,xpForLevel(SKIN_UNLOCK_LEVEL-1));
  const png=makeSkin({metadata:true});
  const [locked]=await api("/api/codeworld/pet/skin","POST",{png},"cw_a");
  assert.equal(locked,403);
  const [anonymous]=await api("/api/codeworld/pet/skin","GET",undefined,undefined);
  assert.equal(anonymous,401);
  const [teacher]=await api("/api/codeworld/pet/skin","GET",undefined,"cw_teacher");
  assert.equal(teacher,403);
  sql("UPDATE codeworld_saves SET level=?,xp=? WHERE user_id IN ('cw_a','cw_b')",SKIN_UNLOCK_LEVEL,xpForLevel(SKIN_UNLOCK_LEVEL));
  const before=(await ok("/api/codeworld/save","GET",undefined,"cw_a")).save;
  assert.equal(before.skin.unlocked,true);
  assert.equal(before.skin.updated,null);
  const uploaded=await ok("/api/codeworld/pet/skin","POST",{png,userId:"cw_b"},"cw_a");
  assert.ok(uploaded.save.skin.updated);
  assert.notEqual(uploaded.png,png);
  const loaded=await call("/api/codeworld/pet/skin","GET",undefined,"cw_a");
  assert.equal(loaded.status,200);
  assert.match(loaded.headers.get("cache-control"),/no-store/);
  assert.equal((await loaded.json()).png,uploaded.png);
  const other=await ok("/api/codeworld/pet/skin?userId=cw_a","GET",undefined,"cw_b");
  assert.equal(other.png,null);
  assert.equal(uploaded.save.png,undefined);
  const [bad]=await api("/api/codeworld/pet/skin","POST",{png:"data:image/svg+xml,invalid"},"cw_a");
  assert.equal(bad,400);
  assert.equal((await ok("/api/codeworld/pet/skin","GET",undefined,"cw_a")).png,uploaded.png);
  const replaced=await ok("/api/codeworld/pet/skin","POST",{png:makeSkin({pixel:60})},"cw_a");
  assert.notEqual(replaced.png,uploaded.png);
  assert.equal(rows("SELECT COUNT(*) n FROM codeworld_skins")[0].n,1);
  const removed=await ok("/api/codeworld/pet/skin/remove","POST",{},"cw_a");
  assert.equal(removed.png,null);
  assert.equal(removed.save.skin.updated,null);
  for (const key of ["petName","stage","level","xp","coins","hunger","mood","energy","house"]) assert.equal(removed.save[key],before[key],key);
  assert.deepEqual(removed.save.inventory,before.inventory);
  assert.equal(rows("SELECT COUNT(*) n FROM codeworld_skins")[0].n,0);
});
