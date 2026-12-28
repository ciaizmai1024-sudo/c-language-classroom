// DB 迁移与事务边界：版本化、幂等、只做加法；备份用 VACUUM INTO 快照；
// down 只删 CodeWorld 专用表；事务里出错整段回滚（不留半套写入）。
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = mkdtempSync(join(tmpdir(), "codeworld-db-"));
const file = join(dir, "db.sqlite");
process.env.DB_PATH = file;
const { db, all, get, run } = await import("../server/db.mjs");
const { MIGRATIONS, applyMigrations, migrationStatus, rollBackMigration } = await import(
  "../server/migrations.mjs"
);

const cwTables = () =>
  all("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'codeworld_%' ORDER BY name").map(
    (r) => r.name,
  );

test("迁移版本化并记录在 schema_migrations，CodeWorld 表都在", () => {
  const rows = all("SELECT version,name,applied FROM schema_migrations ORDER BY version");
  assert.deepEqual(rows.map((r) => r.version), MIGRATIONS.map((m) => m.version));
  assert.ok(rows[0].applied > 0);
  for (const t of [
    "codeworld_class_access",
    "codeworld_saves",
    "codeworld_items",
    "codeworld_task_progress",
    "codeworld_submissions",
    "codeworld_reward_log",
    "codeworld_action_log",
    "codeworld_skins",
  ])
    assert.ok(cwTables().includes(t), `缺少表 ${t}`);
  assert.equal(get("PRAGMA integrity_check").integrity_check, "ok");
});

test("重复启动幂等：再跑一次不重复建表、不报错、不重复记账", () => {
  const before = cwTables().join(",");
  assert.deepEqual(applyMigrations(db), []); // 已是最新
  assert.equal(cwTables().join(","), before);
  assert.equal(get("SELECT COUNT(*) n FROM schema_migrations").n, MIGRATIONS.length);
  // 手工把版本行删掉再跑：靠 IF NOT EXISTS 也能补回，不会炸
  run("DELETE FROM schema_migrations");
  const applied = applyMigrations(db);
  assert.deepEqual(applied.map((s) => s.version), MIGRATIONS.map((m) => m.version));
  assert.equal(get("PRAGMA integrity_check").integrity_check, "ok");
  assert.deepEqual(migrationStatus(db).filter((m) => !m.applied), []);
});

test("迁移只做加法：老表和老数据都还在", () => {
  run(
    "INSERT INTO users(id,name,password,role,class) VALUES('m1','小明','x','student','测试班')",
  );
  run(
    "INSERT INTO attempts(user_id,question_id,topic,level,correct,answer,created) VALUES('m1',1,'if语句',1,1,'A',1)",
  );
  for (const t of ["users", "sessions", "attempts", "mistakes", "submissions", "arena_matches", "exams"])
    assert.ok(
      get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", t),
      `老表 ${t} 不该被动过`,
    );
  assert.equal(get("SELECT COUNT(*) n FROM attempts WHERE user_id='m1'").n, 1);
});

test("外键与 CHECK 挡住脏写入：没有账号的存档、超范围属性、乱班级开关", () => {
  assert.throws(() =>
    run(
      "INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,created,updated) VALUES('ghost','huoli',50,50,50,1,1)",
    ),
  );
  run("INSERT INTO users(id,name,password,role,class) VALUES('m2','小红','x','student','测试班')");
  assert.throws(
    () =>
      run(
        "INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,created,updated) VALUES('m2','huoli',500,50,50,1,1)",
      ),
    /CHECK/,
  );
  assert.throws(
    () =>
      run(
        "INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,created,updated) VALUES('m2','pikachu',50,50,50,1,1)",
      ),
    /CHECK/,
  );
  assert.throws(
    () => run("INSERT INTO codeworld_class_access(class,enabled,classroom_mode,max_order,updated) VALUES('测试班',7,0,0,1)"),
    /CHECK/,
  );
  // 默认没有开关行 = 全班关闭
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_class_access").n, 0);
});

test("事务里出错整段回滚：不会留下半套存档/流水", () => {
  db.exec("BEGIN IMMEDIATE");
  run(
    "INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,hatched,pet_name,created,updated) VALUES('m2','leki',40,60,85,1,'雷雷',1,1)",
  );
  run("INSERT INTO codeworld_reward_log(key,user_id,kind,ref,coins,xp,created) VALUES('task:cw-if-01','m2','task','cw-if-01',20,25,1)");
  assert.throws(
    () => run("INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,created,updated) VALUES('m2','leki',1,1,1,1,1)"),
    /UNIQUE/,
  ); // 主键冲突 → 整段该回滚
  db.exec("ROLLBACK");
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_saves WHERE user_id='m2'").n, 0);
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_reward_log WHERE user_id='m2'").n, 0);
});

test("奖励流水 key 唯一：同一次判题重放不会多一行，且支持体力与排位来源", () => {
  run(
    "INSERT INTO codeworld_saves(user_id,species,hunger,mood,energy,hatched,pet_name,created,updated) VALUES('m2','leki',40,60,85,1,'雷雷',1,1)",
  );
  const insert =
    "INSERT INTO codeworld_reward_log(key,user_id,kind,ref,coins,xp,energy,created) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING";
  assert.equal(run(insert, "practice:t1", "m2", "practice", "t1", 4, 6, 4, 1).changes, 1);
  assert.equal(run(insert, "practice:t1", "m2", "practice", "t1", 4, 6, 4, 2).changes, 0);
  assert.equal(run(insert, "arena:101", "m2", "arena", "101", 12, 12, 15, 3).changes, 1);
  assert.equal(run(insert, "promotion:7", "m2", "promotion", "7", 20, 20, 25, 4).changes, 1);
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_reward_log WHERE ref='t1'").n, 1);
  assert.equal(get("SELECT energy FROM codeworld_reward_log WHERE key='arena:101'").energy, 15);
  assert.throws(
    () => run(insert, "bad:1", "m2", "unknown", "1", 1, 1, 1, 5),
    /CHECK/,
  );
  // 重删 schema_migrations 后重跑 applyMigrations：已存在的 energy 数值不能被清零
  run("DELETE FROM schema_migrations");
  applyMigrations(db);
  assert.equal(get("SELECT energy FROM codeworld_reward_log WHERE key='practice:t1'").energy, 4);
  assert.equal(get("SELECT energy FROM codeworld_reward_log WHERE key='arena:101'").energy, 15);
  // 单独回滚 v2 再升回 v2：v1 行保留，arena/promotion 约束随之切换
  rollBackMigration(db, 2);
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_reward_log WHERE key='practice:t1'").n, 1);
  assert.throws(
    () => run("INSERT INTO codeworld_reward_log(key,user_id,kind,ref,coins,xp,created) VALUES('arena:9','m2','arena','9',12,12,6)"),
    /CHECK/,
  );
  assert.deepEqual(applyMigrations(db).map((s) => s.version), [2, 3]);
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_reward_log WHERE key='practice:t1'").n, 1);
  // 按 (user,kind,ref) 建了索引，幂等检查不用扫全表
  assert.ok(
    all("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='codeworld_reward_log'").some(
      (r) => r.name === "codeworld_reward_log_user",
    ),
  );
});

test("v3 皮肤表为加法迁移：旧存档、道具和奖励流水不变", () => {
  const oldSave = get("SELECT * FROM codeworld_saves WHERE user_id='m2'");
  const oldRewards = all("SELECT * FROM codeworld_reward_log ORDER BY key");
  run("INSERT INTO codeworld_skins(user_id,png,updated) VALUES('m2','fixture',1)");
  assert.deepEqual(applyMigrations(db),[]);
  assert.equal(get("SELECT png FROM codeworld_skins WHERE user_id='m2'").png,"fixture");
  assert.throws(()=>run("INSERT INTO codeworld_skins(user_id,png,updated) VALUES('ghost','x',1)"));
  assert.throws(()=>run("INSERT INTO codeworld_skins(user_id,png,updated) VALUES('m1',?,1)","a".repeat(109229)),/CHECK/);
  assert.deepEqual(get("SELECT * FROM codeworld_saves WHERE user_id='m2'"),oldSave);
  assert.deepEqual(all("SELECT * FROM codeworld_reward_log ORDER BY key"),oldRewards);
});

test("备份用 VACUUM INTO 出一致性快照（含 WAL 内容），不是复制主文件", () => {
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const out = join(dir, "backup.sqlite");
  db.prepare("VACUUM INTO ?").run(out);
  assert.ok(existsSync(out) && statSync(out).size > 0);
  const copy = new DatabaseSync(out, { readOnly: true });
  assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.equal(copy.prepare("SELECT COUNT(*) n FROM codeworld_saves").get().n, 1);
  assert.equal(copy.prepare("SELECT COUNT(*) n FROM codeworld_reward_log").get().n, 1);
  assert.equal(copy.prepare("SELECT COUNT(*) n FROM codeworld_skins").get().n, 1);
  copy.close();
});

test("down 只删 CodeWorld 专用表，老业务表和数据留着；再 up 会重建", () => {
  const step = rollBackMigration(db, 1);
  assert.equal(step.version, 1);
  assert.deepEqual(cwTables(), []);
  assert.equal(get("SELECT COUNT(*) n FROM schema_migrations").n, 0);
  assert.equal(get("SELECT COUNT(*) n FROM attempts WHERE user_id='m1'").n, 1);
  assert.ok(get("SELECT name FROM sqlite_master WHERE type='table' AND name='users'"));
  assert.equal(get("PRAGMA integrity_check").integrity_check, "ok");
  assert.equal(applyMigrations(db).length, MIGRATIONS.length); // 重新启动就补回来
  assert.ok(cwTables().includes("codeworld_saves"));
  assert.equal(get("SELECT COUNT(*) n FROM codeworld_saves").n, 0); // 表是新的，旧游戏数据已按预期清掉
});

after(() => rmSync(dir, { recursive: true, force: true }));
