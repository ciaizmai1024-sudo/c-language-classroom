// CodeWorld 服务端：班级开关、玩家存档、宠物状态、商店/房屋、任务判题与奖励。
// 约定（详见 docs/codeworld-backend.md）：
//  - 状态与奖励只在这里算，客户端只发「做什么」，从不发「得多少」。
//  - 所有写操作走 tx()：node:sqlite 同步执行，事务里只做 SQL，不做文件/网络 I/O。
//  - 奖励靠 codeworld_reward_log.key 唯一约束去重，重复提交不会重复发。
import { db, all, get, run } from "./db.mjs";
import {
  ARENA_WIN_REWARD,
  HOUSES,
  ITEMS,
  MAX_STAGE,
  SKIN_UNLOCK_LEVEL,
  TASK_CARE_SUPPLY,
  NAME_MAX,
  NAME_MIN,
  PET_ACTIONS,
  PRACTICE_REWARDS,
  PROMOTION_WIN_REWARD,
  SPECIES,
  actionBlocked,
  actionDelta,
  clampStat,
  levelForXp,
  practiceRewardForLevel,
  rewardCoins,
  stageRequirement,
  xpForLevel,
} from "../lib/codeworld/game.mjs";
import { GRADE_LIMITS, TASKS, TASK_SET_VERSION, publicTask } from "../lib/codeworld/tasks.mjs";
import { LANGUAGE_TAG, gradeSubmission } from "../lib/codeworld/grader.mjs";
import { PATHS, REVIEW_REWARD, learningView, practiceRewardKind } from "../lib/codeworld/learning.mjs";
import { normalizeSkin } from "../lib/codeworld/skin.mjs";

export { TASK_SET_VERSION as taskRev, LANGUAGE_TAG };

const fail = (status, message) => {
  const e = new Error(message);
  e.status = status;
  throw e;
};

/** 同步短事务：里面只有 SQL，出错整体回滚（嵌套时复用外层事务）。 */
let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec("BEGIN IMMEDIATE");
  depth++;
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw e;
  } finally {
    depth--;
  }
}

// ---------------------------------------------------------------- 班级开关

export function classOf(userId) {
  return get("SELECT class FROM users WHERE id=?", userId)?.class ?? "";
}

export function classAccess(cls) {
  const row = get(
    "SELECT class,enabled,classroom_mode,max_order,updated,updated_by FROM codeworld_class_access WHERE class=?",
    cls || "",
  );
  return {
    class: cls || "",
    enabled: row?.enabled ? 1 : 0,
    classroomMode: row?.classroom_mode ? 1 : 0,
    maxOrder: row?.max_order ?? 0,
    updated: row?.updated ?? 0,
    updatedBy: row?.updated_by ?? "",
  };
}

export function setClassAccess({ cls, enabled, classroomMode, maxOrder, by }) {
  if (!cls) fail(400, "请填写班级名称。");
  const order = Math.max(0, Math.trunc(Number(maxOrder) || 0));
  if (order > TASKS.length) fail(400, `课堂进度最大 ${TASKS.length} 课。`);
  if (enabled && classroomMode && !order) fail(400, "课堂模式要先指定开放到第几课。");
  const now = Date.now();
  run(
    `INSERT INTO codeworld_class_access(class,enabled,classroom_mode,max_order,updated,updated_by)
     VALUES(?,?,?,?,?,?)
     ON CONFLICT(class) DO UPDATE SET
       enabled=excluded.enabled, classroom_mode=excluded.classroom_mode,
       max_order=excluded.max_order, updated=excluded.updated, updated_by=excluded.updated_by`,
    cls,
    enabled ? 1 : 0,
    classroomMode ? 1 : 0,
    classroomMode ? order : 0,
    now,
    by ?? "",
  );
  return classAccess(cls);
}

export function listClasses() {
  const rows = all(
    `SELECT u.class, COUNT(*) students,
       (SELECT COUNT(*) FROM codeworld_saves s JOIN users su ON su.id=s.user_id WHERE su.class=u.class) saves
     FROM users u WHERE u.role='student' AND u.class<>'' GROUP BY u.class ORDER BY u.class`,
  );
  return rows.map((r) => ({
    ...r,
    ...classAccess(r.class),
    taskCount: TASKS.length,
    maxOrder: Math.min(classAccess(r.class).maxOrder, TASKS.length),
  }));
}

function requireStudent(user) {
  if (user.role !== "student") fail(403, "CodeWorld 的萌宠与任务面向学生账号。");
  return user;
}

function requireOpen(user) {
  requireStudent(user);
  const access = classAccess(classOf(user.id));
  if (!access.enabled) fail(403, "这个班级还没有开放 CodeWorld，请联系教师。");
  return access;
}

// ---------------------------------------------------------------- 存档与宠物

export function saveRow(userId) {
  return get("SELECT * FROM codeworld_saves WHERE user_id=?", userId);
}

function inventoryRow(userId) {
  const out = {};
  for (const r of all("SELECT item,qty FROM codeworld_items WHERE user_id=?", userId))
    out[r.item] = r.qty;
  return out;
}

function grantItems(userId, items, now) {
  for (const [item, qty] of Object.entries(items ?? {})) {
    if (!ITEMS[item]) fail(500, `商店目录里有未知道具 ${item}`);
    run(
      `INSERT INTO codeworld_items(user_id,item,qty,updated) VALUES(?,?,?,?)
       ON CONFLICT(user_id,item) DO UPDATE SET qty=qty+excluded.qty, updated=excluded.updated`,
      userId,
      item,
      qty,
      now,
    );
  }
}

/** 视图：把库存行变成对外稳定的 {itemId: qty}（含 0，方便界面渲染）。 */
function inventory(userId) {
  const have = inventoryRow(userId);
  const out = {};
  for (const id of Object.keys(ITEMS)) out[id] = have[id] ?? 0;
  return out;
}

const SLEEP_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const sleepTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "medium",
});

function sleepAvailableAt(userId, now) {
  const last = get(
    `SELECT created FROM codeworld_action_log
     WHERE user_id=? AND action='sleep' AND created>? ORDER BY created DESC LIMIT 1`,
    userId, now - SLEEP_COOLDOWN_MS,
  );
  return last ? last.created + SLEEP_COOLDOWN_MS : null;
}

function learningFor(userId) {
  const counts = Object.fromEntries(all(
    "SELECT topic, COUNT(DISTINCT question_id) n FROM attempts WHERE user_id=? AND correct=1 GROUP BY topic", userId,
  ).map(r => [r.topic, r.n]));
  // Current-revision successful formal submissions, not a sticky passed flag.
  const passed = new Set(all(
    "SELECT DISTINCT task_id FROM codeworld_submissions WHERE user_id=? AND passed=1 AND task_rev=?",
    userId, TASK_SET_VERSION,
  ).map(r => r.task_id));
  const path = get(
    "SELECT detail FROM codeworld_action_log WHERE user_id=? AND action='learning-path' ORDER BY id DESC LIMIT 1",
    userId,
  )?.detail ?? null;
  const corrected = get(
    `SELECT COUNT(*) n FROM (
       SELECT question_id FROM attempts WHERE user_id=? GROUP BY question_id
       HAVING MIN(CASE WHEN correct=0 THEN id END) < MIN(CASE WHEN correct=1 THEN id END)
     )`, userId,
  ).n;
  return learningView({ path, counts, passed, taskList: TASKS, access: classAccess(classOf(userId)),
    evidenceTotals: { uniqueCorrect: Object.values(counts).reduce((a,b)=>a+b,0), corrected, passedTasks: passed.size } });
}

export function selectLearningPath(user, path) {
  requireOpen(user);
  if (!PATHS.some(p => p.id === path)) fail(400, "请选择已有的成长方向。");
  return tx(() => {
    const s = saveRow(user.id);
    if (!s?.hatched) fail(409, "先孵化宠物。");
    const last = get("SELECT detail FROM codeworld_action_log WHERE user_id=? AND action='learning-path' ORDER BY id DESC LIMIT 1", user.id);
    if (last?.detail !== path) run(
      "INSERT INTO codeworld_action_log(user_id,action,item,detail,coins_delta,xp_delta,created) VALUES(?,?,?,?,?,?,?)",
      user.id, "learning-path", "", path, 0, 0, Date.now(),
    );
    return publicSave(user.id);
  });
}

function skinState(s) {
  const row = get("SELECT updated FROM codeworld_skins WHERE user_id=?", s.user_id);
  return { unlockLevel: SKIN_UNLOCK_LEVEL, unlocked: !!s.hatched && s.level >= SKIN_UNLOCK_LEVEL, updated: row?.updated ?? null };
}
function requireSkinAccess(user) {
  requireOpen(user);
  const s = saveRow(user.id);
  if (!s?.hatched) fail(409, "请先孵化宠物。");
  if (s.level < SKIN_UNLOCK_LEVEL) fail(403, `宠物达到 ${SKIN_UNLOCK_LEVEL} 级后才能自定义皮肤。`);
  return s;
}
export function getSkin(user) {
  requireSkinAccess(user);
  return { png: get("SELECT png FROM codeworld_skins WHERE user_id=?", user.id)?.png ?? null };
}
export function setSkin(user, encoded) {
  requireSkinAccess(user);
  const png = normalizeSkin(encoded); // bounded decode outside the write transaction
  return tx(() => {
    requireSkinAccess(user);
    const now = Date.now();
    run(`INSERT INTO codeworld_skins(user_id,png,updated) VALUES(?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET png=excluded.png,updated=MAX(codeworld_skins.updated+1,excluded.updated)`, user.id,png,now);
    return { save: publicSave(user.id), png };
  });
}
export function removeSkin(user) {
  // The student must be able to remove their own optional skin even if a later
  // level correction puts them below the unlock threshold.
  requireOpen(user);
  return tx(() => {
    if (!saveRow(user.id)?.hatched) fail(409, "请先孵化宠物。");
    run("DELETE FROM codeworld_skins WHERE user_id=?",user.id);
    return { save: publicSave(user.id), png: null };
  });
}

function carePreview(s, have) {
  return Object.fromEntries(Object.keys(PET_ACTIONS).map(action => {
    const d = actionDelta(s.species, action, have);
    const blocked = actionBlocked(s, action, have);
    return [action, {
      blocked,
      effects: Object.fromEntries(Object.entries(d.delta).map(([key, amount]) => [key, clampStat(s[key] + amount) - s[key]])),
      xp: d.xp,
      usedItem: d.usedItem ?? d.rule.item ?? null,
    }];
  }));
}

export function publicSave(userId) {
  const s = saveRow(userId);
  if (!s) return null;
  const species = SPECIES[s.species];
  const nextStage = stageRequirement(s.species, s.stage + 1);
  const have = inventory(s.user_id);
  return {
    species: s.species,
    speciesName: species.name,
    element: species.element,
    stage: s.stage,
    stageName: species.stages[s.stage - 1],
    stageNames: species.stages,
    hatched: !!s.hatched,
    petName: s.pet_name,
    state: s.state,
    sleepAvailableAt: sleepAvailableAt(userId, Date.now()),
    hunger: s.hunger,
    mood: s.mood,
    energy: s.energy,
    level: s.level,
    xp: s.xp,
    xpToNext: s.level >= 20 ? null : xpForLevel(s.level + 1) - s.xp,
    coins: s.coins,
    house: s.house,
    houseName: HOUSES[s.house]?.name ?? s.house,
    nextStage,
    canEvolve:
      s.stage < MAX_STAGE && !!nextStage && s.level >= nextStage.level && s.coins >= nextStage.coins,
    inventory: have,
    skin: skinState(s),
    care: s.hatched ? carePreview(s, have) : null,
    learning: s.hatched ? learningFor(userId) : null,
    created: s.created,
    updated: s.updated,
    lastSeen: s.last_seen,
  };
}

export function configFor(user) {
  const access = classAccess(classOf(user.id));
  return {
    language: LANGUAGE_TAG,
    taskRev: TASK_SET_VERSION,
    enabled: !!access.enabled,
    classroomMode: !!access.classroomMode,
    maxOrder: access.maxOrder,
    taskCount: TASKS.length,
    limits: GRADE_LIMITS,
    hasSave: !!saveRow(user.id),
    role: user.role,
    species: Object.values(SPECIES).map((s) => ({
      id: s.id,
      name: s.name,
      element: s.element,
      tagline: s.tagline,
      base: s.base,
      stages: s.stages,
      evolve: s.evolve,
      starter: s.starter,
    })),
    shop: Object.values(ITEMS).map((i) => ({ ...i })),
    houses: Object.values(HOUSES).map((h) => ({ ...h })),
    actions: Object.entries(PET_ACTIONS).map(([id, a]) => ({
      id,
      name: a.name,
      item: a.item,
      needs: a.needs,
    })),
    rewards: {
      practice: Object.values(PRACTICE_REWARDS).map((r) => ({ ...r })),
      arena: { ...ARENA_WIN_REWARD },
      promotion: { ...PROMOTION_WIN_REWARD },
      taskCare: { ...TASK_CARE_SUPPLY },
    },
  };
}

/** 领蛋：选一种宠物，先拿到蛋（还没名字，不能做动作）。 */
export function startEgg(user, speciesId) {
  requireOpen(user);
  const species = SPECIES[speciesId];
  if (!species) fail(400, "没有这种宠物，请从三种里选一种。");
  return tx(() => {
    if (saveRow(user.id)) fail(409, "你已经领过宠物了，一只账号只能养一只。");
    const now = Date.now();
    run(
      `INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,state,created,updated,last_seen)
       VALUES(?,?,?,?,?,'awake',?,?,0)`,
      user.id,
      speciesId,
      species.base.hunger,
      species.base.mood,
      species.base.energy,
      now,
      now,
    );
    return publicSave(user.id);
  });
}

/** 孵化并起名：一次性发新手包（金币 + 道具），靠 hatch:<userId> 保证只发一次。 */
export function hatch(user, petName) {
  requireOpen(user);
  const name = String(petName ?? "").trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX)
    fail(400, `名字要 ${NAME_MIN}~${NAME_MAX} 个字。`);
  if (!/^[\p{L}\p{N}_\- ]+$/u.test(name))
    fail(400, "名字只能用汉字、字母、数字和少量符号。");
  return tx(() => {
    const s = saveRow(user.id);
    if (!s) fail(409, "先去领一颗蛋。");
    if (s.hatched) fail(409, "它已经孵化并起好名字了。");
    const now = Date.now();
    run(
      "UPDATE codeworld_saves SET pet_name=?, hatched=1, updated=? WHERE user_id=?",
      name,
      now,
      user.id,
    );
    const starter = SPECIES[s.species].starter;
    const reward = grantReward({
      userId: user.id,
      kind: "hatch",
      ref: user.id,
      coins: starter.coins,
      xp: 0,
      now,
    });
    grantItems(user.id, starter.items, now);
    run(
      "INSERT INTO codeworld_action_log(user_id,action,item,detail,coins_delta,xp_delta,created) VALUES(?,?,?,?,?,?,?)",
      user.id,
      "hatch",
      "",
      name,
      reward?.coins ?? 0,
      0,
      now,
    );
    return publicSave(user.id);
  });
}

/** 打开存档时只刷新 last_seen：不做离线衰减、不掉血、不死亡、不抽奖。 */
export function readSave(user) {
  requireOpen(user);
  const s = saveRow(user.id);
  if (!s) return null;
  run("UPDATE codeworld_saves SET last_seen=? WHERE user_id=?", Date.now(), user.id);
  return publicSave(user.id);
}

/** 发奖：key 已存在就返回 null（不发第二份），否则同事务改余额、经验与体力。 */
function grantReward({ userId, kind, ref, coins = 0, xp = 0, energy = 0, now, house }) {
  const s = get("SELECT xp,energy,house FROM codeworld_saves WHERE user_id=?", userId);
  if (!s) return null; // 没有存档就不发奖，不留下空头流水
  // 旧版任务 key 只含任务 ID。保留已发流水，同时让同一任务可分别奖励不同学生。
  if (kind === "task" && get("SELECT 1 FROM codeworld_reward_log WHERE key=? AND user_id=?", `task:${ref}`, userId)) return null;
  const key = kind === "task" ? `task:${JSON.stringify([userId, ref])}` : `${kind}:${ref}`;
  const real = coins ? rewardCoins(coins, house ?? s.house ?? "nest") : 0;
  const xpGain = Math.max(0, Math.trunc(Number(xp) || 0));
  const wantEnergy = Math.max(0, Math.trunc(Number(energy) || 0));
  const nextEnergy = clampStat(s.energy + wantEnergy);
  const realEnergy = nextEnergy - s.energy;
  const r = run(
    `INSERT INTO codeworld_reward_log(key,user_id,kind,ref,coins,xp,energy,created)
     VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING`,
    key,
    userId,
    kind,
    ref,
    real,
    xpGain,
    realEnergy,
    now,
  );
  if (!r.changes) return null;
  const xpTotal = s.xp + xpGain;
  run(
    "UPDATE codeworld_saves SET coins=coins+?, xp=?, level=?, energy=?, updated=? WHERE user_id=?",
    real,
    xpTotal,
    levelForXp(xpTotal),
    nextEnergy,
    now,
    userId,
  );
  return {
    coins: real,
    xp: xpGain,
    energy: realEnergy,
    energyCapped: wantEnergy > 0 && realEnergy < wantEnergy,
    energyAfter: nextEnergy,
    key,
  };
}

export function petAct(user, action) {
  requireOpen(user);
  if (!Object.hasOwn(PET_ACTIONS, action)) fail(400, "没有这个动作。");
  return tx(() => {
    const s = saveRow(user.id);
    if (!s) fail(409, "先去领一颗蛋。");
    if (!s.hatched) fail(409, "蛋还没孵化，先给它起名字。");
    const now = Date.now();
    if (action === "sleep") {
      const next = sleepAvailableAt(user.id, now);
      if (next !== null) fail(409, `每 24 小时只能睡一次，下次可睡：${sleepTime.format(next)}（北京时间）。`);
    }
    const items = inventoryRow(user.id);
    const blocked = actionBlocked(s, action, items);
    if (blocked) fail(400, blocked);
    const { delta, xp, usedItem } = actionDelta(s.species, action, items);
    const next = {
      hunger: clampStat(s.hunger + delta.hunger),
      mood: clampStat(s.mood + delta.mood),
      energy: clampStat(s.energy + delta.energy),
    };
    const xpTotal = s.xp + xp;
    const state = PET_ACTIONS[action].sleepToggle
      ? action === "sleep"
        ? "sleeping"
        : "awake"
      : s.state;
    run(
      `UPDATE codeworld_saves SET hunger=?,mood=?,energy=?,xp=?,level=?,state=?,updated=?,last_seen=?
       WHERE user_id=?`,
      next.hunger,
      next.mood,
      next.energy,
      xpTotal,
      levelForXp(xpTotal),
      state,
      now,
      now,
      user.id,
    );
    if (usedItem)
      run(
        "UPDATE codeworld_items SET qty=qty-1, updated=? WHERE user_id=? AND item=? AND qty>0",
        now,
        user.id,
        usedItem,
      );
    if (PET_ACTIONS[action].item)
      run(
        "UPDATE codeworld_items SET qty=qty-1, updated=? WHERE user_id=? AND item=? AND qty>0",
        now,
        user.id,
        PET_ACTIONS[action].item,
      );
    run(
      "INSERT INTO codeworld_action_log(user_id,action,item,detail,coins_delta,xp_delta,created) VALUES(?,?,?,?,?,?,?)",
      user.id,
      action,
      usedItem ?? PET_ACTIONS[action].item ?? "",
      `${next.hunger}/${next.mood}/${next.energy}`,
      0,
      xp,
      now,
    );
    return { save: publicSave(user.id), delta: next, xpGained: xp };
  });
}

export function evolve(user) {
  requireOpen(user);
  return tx(() => {
    const s = saveRow(user.id);
    if (!s) fail(409, "先去领一颗蛋。");
    if (!s.hatched) fail(409, "蛋还没孵化。");
    if (s.stage >= MAX_STAGE) fail(400, "已经是最终形态了。");
    const need = stageRequirement(s.species, s.stage + 1);
    if (!need) fail(500, "阶段配置不完整。");
    if (s.level < need.level) fail(400, `要到 ${need.level} 级才能进化（现在 ${s.level} 级）。`);
    if (s.coins < need.coins) fail(400, `进化要 ${need.coins} 金币（现在 ${s.coins} 金币）。`);
    const now = Date.now();
    run(
      "UPDATE codeworld_saves SET stage=?, coins=coins-?, updated=? WHERE user_id=?",
      s.stage + 1,
      need.coins,
      now,
      user.id,
    );
    run(
      "INSERT INTO codeworld_action_log(user_id,action,item,detail,coins_delta,xp_delta,created) VALUES(?,?,?,?,?,?,?)",
      user.id,
      "evolve",
      "",
      `${s.stage}→${s.stage + 1}`,
      -need.coins,
      0,
      now,
    );
    return publicSave(user.id);
  });
}

export function buyItem(user, itemId, qty = 1) {
  requireOpen(user);
  const item = ITEMS[itemId];
  if (!item) fail(400, "商店里没有这个道具。");
  const n = Math.trunc(Number(qty) || 0);
  if (n < 1 || n > 20) fail(400, "一次买 1~20 个。");
  return tx(() => {
    const s = saveRow(user.id);
    if (!s) fail(409, "先去领一颗蛋。");
    if (!s.hatched) fail(409, "蛋还没孵化，先起名字。");
    const price = item.price * n;
    if (s.coins < price) fail(400, `金币不够（要 ${price}，现在 ${s.coins}）。`);
    const now = Date.now();
    run("UPDATE codeworld_saves SET coins=coins-?, updated=? WHERE user_id=?", price, now, user.id);
    grantItems(user.id, { [itemId]: n }, now);
    run(
      "INSERT INTO codeworld_action_log(user_id,action,item,detail,coins_delta,xp_delta,created) VALUES(?,?,?,?,?,?,?)",
      user.id,
      "buy",
      itemId,
      `x${n}`,
      -price,
      0,
      now,
    );
    return publicSave(user.id);
  });
}

export function buyHouse(user, houseId) {
  requireOpen(user);
  const house = HOUSES[houseId];
  if (!house) fail(400, "没有这个房屋。");
  return tx(() => {
    const s = saveRow(user.id);
    if (!s) fail(409, "先去领一颗蛋。");
    if (s.house === houseId) fail(409, "已经住在这里了。");
    if (s.coins < house.price) fail(400, `金币不够（要 ${house.price}，现在 ${s.coins}）。`);
    const now = Date.now();
    run(
      "UPDATE codeworld_saves SET house=?, coins=coins-?, updated=? WHERE user_id=?",
      houseId,
      house.price,
      now,
      user.id,
    );
    run(
      "INSERT INTO codeworld_action_log(user_id,action,item,detail,coins_delta,xp_delta,created) VALUES(?,?,?,?,?,?,?)",
      user.id,
      "house",
      houseId,
      house.name,
      -house.price,
      0,
      now,
    );
    return publicSave(user.id);
  });
}

// ---------------------------------------------------------------- 任务与判题

export function listTasks(user) {
  requireOpen(user);
  const access = classAccess(classOf(user.id));
  const progress = new Map(
    all("SELECT * FROM codeworld_task_progress WHERE user_id=?", user.id).map((r) => [
      r.task_id,
      r,
    ]),
  );
  return TASKS.map((t) => {
    const p = progress.get(t.id);
    return {
      ...publicTask(t, { classroomMode: !!access.classroomMode, maxOrder: access.maxOrder }),
      progress: p
        ? {
            attempts: p.attempts,
            passed: !!p.passed,
            passedCases: p.passed_cases,
            totalCases: p.total_cases,
            taskRev: p.task_rev,
            firstPassed: p.first_passed,
            lastAttempt: p.last_attempt,
            stale: p.task_rev !== TASK_SET_VERSION,
          }
        : null,
    };
  });
}

export function getTask(user, taskId) {
  requireOpen(user);
  const task = TASKS.find((t) => t.id === taskId);
  if (!task) fail(404, "没有这个任务。");
  const access = classAccess(classOf(user.id));
  const p = get("SELECT * FROM codeworld_task_progress WHERE user_id=? AND task_id=?", user.id, taskId);
  return {
    ...publicTask(task, { classroomMode: !!access.classroomMode, maxOrder: access.maxOrder }),
    progress: p ? { attempts: p.attempts, passed: !!p.passed, passedCases: p.passed_cases } : null,
  };
}

/** 正式提交：服务端重跑，客户端结果不参与判题。 */
export function submitTask(user, taskId, code, { log = true } = {}) {
  requireOpen(user);
  const task = TASKS.find((t) => t.id === taskId);
  if (!task) fail(404, "没有这个任务。");
  const access = classAccess(classOf(user.id));
  if (access.classroomMode && access.maxOrder > 0 && task.order > access.maxOrder)
    fail(403, "课堂模式只开放到当前进度，先把前面的课练完。");
  if (typeof code !== "string" || !code.trim()) fail(400, "代码是空的。");
  if (code.length > GRADE_LIMITS.maxSourceChars)
    fail(400, `代码太长了（最多 ${GRADE_LIMITS.maxSourceChars} 字）。`);
  const graded = gradeSubmission(taskId, code); // 判题在事务外，事务里只写库
  if (!graded.ok && graded.reason === "unknown-task") fail(404, "没有这个任务。");
  return tx(() => {
    const now = Date.now();
    const s = saveRow(user.id);
    if (!s) fail(409, "先去领一颗蛋。");
    if (!s.hatched) fail(409, "蛋还没孵化，先给它起名字。");
    run(
      `INSERT INTO codeworld_task_progress(user_id,task_id,task_rev,attempts,passed_cases,total_cases,passed,first_passed,last_attempt)
       VALUES(?,?,?,1,?,?,0,0,?)
       ON CONFLICT(user_id,task_id) DO UPDATE SET
         task_rev=excluded.task_rev, attempts=codeworld_task_progress.attempts+1,
         passed_cases=CASE WHEN excluded.passed_cases>=codeworld_task_progress.passed_cases THEN excluded.passed_cases ELSE codeworld_task_progress.passed_cases END,
         total_cases=excluded.total_cases,
         passed=CASE WHEN codeworld_task_progress.passed=1 OR excluded.passed_cases=excluded.total_cases THEN 1 ELSE codeworld_task_progress.passed END,
         last_attempt=excluded.last_attempt`,
      user.id,
      taskId,
      TASK_SET_VERSION,
      graded.passedCases,
      graded.totalCases,
      now,
    );
    if (log)
      run(
        `INSERT INTO codeworld_submissions(user_id,task_id,task_rev,code,passed,passed_cases,total_cases,status,elapsed_ms,created)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
        user.id,
        taskId,
        TASK_SET_VERSION,
        code,
        graded.passed ? 1 : 0,
        graded.passedCases,
        graded.totalCases,
        graded.reason ?? "ok",
        graded.maxElapsedMs ?? 0,
        now,
      );
    let reward = null;
    if (graded.passed) {
      reward = grantReward({
        userId: user.id,
        kind: "task",
        ref: taskId,
        coins: task.reward.coins,
        xp: task.reward.xp,
        energy: TASK_CARE_SUPPLY.energy,
        now,
        house: s.house,
      });
      if (reward) {
        grantItems(user.id, { food: TASK_CARE_SUPPLY.food }, now);
        reward.items = { food: TASK_CARE_SUPPLY.food };
      }
      run(
          "UPDATE codeworld_task_progress SET first_passed=? WHERE user_id=? AND task_id=? AND first_passed=0",
          now,
          user.id,
          taskId,
        );
    }
    const progress = get(
      "SELECT attempts,passed,passed_cases,total_cases,task_rev,first_passed,last_attempt FROM codeworld_task_progress WHERE user_id=? AND task_id=?",
      user.id,
      taskId,
    );
    return {
      result: {
        passed: graded.passed,
        passedCases: graded.passedCases,
        totalCases: graded.totalCases,
        taskRev: TASK_SET_VERSION,
        language: LANGUAGE_TAG,
        judgedBy: "server",
        reason: graded.reason,
        missingPieces: graded.missing ?? [],
        cases: graded.cases,
      },
      progress: {
        attempts: progress.attempts,
        passed: !!progress.passed,
        passedCases: progress.passed_cases,
        totalCases: progress.total_cases,
        taskRev: progress.task_rev,
        firstPassed: progress.first_passed,
        lastAttempt: progress.last_attempt,
      },
      rewarded: !!reward,
      reward,
    };
  });
}

/** 分层练习联动：与消费票、写 attempts 同一个事务；按票幂等，按题目层级加金币、体力与经验。 */
export function awardPractice({ userId, ticketId, correct, level = 1, class: cls, priorCorrectAt, hadWrong, now }) {
  if (!correct) return null;
  if (!classAccess(cls ?? classOf(userId)).enabled) return null;
  if (!saveRow(userId)?.hatched) return null;
  const reason = practiceRewardKind(priorCorrectAt, hadWrong, now);
  if (reason === "repeat") return null;
  const tier = practiceRewardForLevel(level);
  const amount = reason === "review" ? REVIEW_REWARD : tier;
  const reward = grantReward({
    userId, kind: "practice", ref: ticketId, coins: amount.coins, xp: amount.xp, energy: amount.energy, now,
    // Spaced review has a fixed reward; legacy house bonuses remain for new questions.
    ...(reason === "review" ? { house: "nest" } : {}),
  });
  return reward ? { ...reward, level: tier.level, reason } : null;
}

/** 排位赛胜出联动：与定局写 arena_matches / arena_ranks 同事务，按对局 ID 幂等。 */
export function awardArenaWin({ userId, matchId, class: cls }) {
  if (!userId || !matchId) return null;
  if (!classAccess(cls ?? classOf(userId)).enabled) return null;
  if (!saveRow(userId)?.hatched) return null;
  return grantReward({
    userId,
    kind: "arena",
    ref: String(matchId),
    coins: ARENA_WIN_REWARD.coins,
    xp: ARENA_WIN_REWARD.xp,
    energy: ARENA_WIN_REWARD.energy,
    now: Date.now(),
  });
}

/** 晋级赛胜出联动：与晋级定局同事务，按晋级赛 ID 幂等。 */
export function awardPromotionWin({ userId, promotionId, class: cls }) {
  if (!userId || !promotionId) return null;
  if (!classAccess(cls ?? classOf(userId)).enabled) return null;
  if (!saveRow(userId)?.hatched) return null;
  return grantReward({
    userId,
    kind: "promotion",
    ref: String(promotionId),
    coins: PROMOTION_WIN_REWARD.coins,
    xp: PROMOTION_WIN_REWARD.xp,
    energy: PROMOTION_WIN_REWARD.energy,
    now: Date.now(),
  });
}

/** 查询已入账的某条奖励（用于对手提交或轮询结算后向胜者展示实际发奖）。 */
export function rewardFor(kind, ref, userId) {
  if (!userId || !ref) return null;
  const row = get(
    "SELECT key,coins,xp,energy FROM codeworld_reward_log WHERE key=? AND user_id=?",
    `${kind}:${ref}`,
    userId,
  );
  return row ? { coins: row.coins, xp: row.xp, energy: row.energy, key: row.key } : null;
}

// ---------------------------------------------------------------- 教师侧

export function teacherSubmissions(cls, { taskId = "", userId = "", limit = 50 } = {}) {
  const where = ["u.class=?", "u.role='student'"];
  const args = [cls];
  if (taskId) {
    where.push("s.task_id=?");
    args.push(taskId);
  }
  if (userId) {
    where.push("s.user_id=?");
    args.push(userId);
  }
  args.push(Math.max(1, Math.min(200, Math.trunc(limit))));
  return all(
    `SELECT s.id,s.user_id,u.name,s.task_id,s.task_rev,s.passed,s.passed_cases,s.total_cases,s.status,s.created,s.code
     FROM codeworld_submissions s JOIN users u ON u.id=s.user_id
     WHERE ${where.join(" AND ")} ORDER BY s.created DESC LIMIT ?`,
    ...args,
  );
}

/** 重判：把库里存的那份代码按当前任务表再跑一遍（不发奖、不改存档）。 */
export function rejudge(user, { userId, taskId }) {
  if (user.role !== "teacher") fail(403, "此操作仅供教师使用。");
  const cls = classOf(user.id);
  const target = get("SELECT id,class,role FROM users WHERE id=?", userId);
  if (!target || target.role !== "student") fail(404, "学生不存在。");
  if (cls && target.class !== cls) fail(403, "只能重判自己班级学生的提交。");
  const sub = get(
    "SELECT * FROM codeworld_submissions WHERE user_id=? AND task_id=? ORDER BY created DESC LIMIT 1",
    userId,
    taskId,
  );
  if (!sub) fail(404, "还没有这份任务的提交记录。");
  const graded = gradeSubmission(taskId, sub.code);
  const progress = get(
    "SELECT attempts,passed,passed_cases,total_cases,task_rev FROM codeworld_task_progress WHERE user_id=? AND task_id=?",
    userId,
    taskId,
  );
  return {
    submission: { id: sub.id, taskRev: sub.task_rev, code: sub.code, created: sub.created },
    result: graded.ok
      ? {
          passed: graded.passed,
          passedCases: graded.passedCases,
          totalCases: graded.totalCases,
          taskRev: TASK_SET_VERSION,
          judgedBy: "server-rejudge",
          cases: graded.cases.map((c) => ({
            name: c.name,
            public: c.public,
            passed: c.passed,
          })),
        }
      : { passed: false, reason: graded.reason, missingPieces: graded.missing ?? [] },
    progress,
    rewardHint: graded.passed && sub.passed ? "已经发过奖，重判不再发。" : "重判不发奖。",
  };
}

export function teacherSummary(cls) {
  const rows = all(
    `SELECT u.id,u.name,
       (SELECT COUNT(*) FROM codeworld_submissions s WHERE s.user_id=u.id) submissions,
       (SELECT COUNT(*) FROM codeworld_task_progress p WHERE p.user_id=u.id AND p.passed=1) passed_tasks,
       (SELECT COUNT(*) FROM codeworld_saves s WHERE s.user_id=u.id) has_save,
       (SELECT stage FROM codeworld_saves s WHERE s.user_id=u.id) stage,
       (SELECT level FROM codeworld_saves s WHERE s.user_id=u.id) level,
       (SELECT coins FROM codeworld_saves s WHERE s.user_id=u.id) coins
     FROM users u WHERE u.role='student' AND u.class=? ORDER BY u.id`,
    cls,
  );
  const access = classAccess(cls);
  return { access, students: rows, taskRev: TASK_SET_VERSION };
}

export function teacherAudit(cls, limit = 50) {
  return all(
    `SELECT l.key,l.kind,l.ref,l.coins,l.xp,l.energy,l.created,u.name
     FROM codeworld_reward_log l JOIN users u ON u.id=l.user_id
     WHERE u.class=? ORDER BY l.created DESC LIMIT ?`,
    cls,
    Math.max(1, Math.min(200, Math.trunc(limit))),
  );
}

export const PRACTICE_REWARD = PRACTICE_REWARDS[1];
export { PRACTICE_REWARDS, ARENA_WIN_REWARD, PROMOTION_WIN_REWARD };
