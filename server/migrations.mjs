// 版本化迁移：只做加法（新表、新列），不改历史账号与成绩表。
// 每一步在单事务里执行，并写入 schema_migrations；重复启动是幂等的。
// 备份与回滚见 docs/codeworld-backend.md §6（CLI：npm run cw:admin）。

export const MIGRATIONS = [
  {
    version: 1,
    name: 'codeworld-core',
    title: 'CodeWorld 课程 MVP：班级开关、玩家存档、背包、任务进度、提交、奖励流水、动作日志',
    up: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied INTEGER NOT NULL
      )`,
      // 班级开关：库里没有行 = 关闭（默认全班不开放），教师逐班打开。
      `CREATE TABLE IF NOT EXISTS codeworld_class_access (
        class TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
        classroom_mode INTEGER NOT NULL DEFAULT 0 CHECK(classroom_mode IN (0,1)),
        max_order INTEGER NOT NULL DEFAULT 0,
        updated INTEGER NOT NULL,
        updated_by TEXT NOT NULL DEFAULT ''
      )`,
      `CREATE TABLE IF NOT EXISTS codeworld_saves (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        species TEXT NOT NULL CHECK(species IN ('huoli','tanko','leki')),
        stage INTEGER NOT NULL DEFAULT 1 CHECK(stage BETWEEN 1 AND 3),
        state TEXT NOT NULL DEFAULT 'awake' CHECK(state IN ('awake','sleeping')),
        pet_name TEXT NOT NULL DEFAULT '',
        hunger INTEGER NOT NULL CHECK(hunger BETWEEN 0 AND 100),
        mood INTEGER NOT NULL CHECK(mood BETWEEN 0 AND 100),
        energy INTEGER NOT NULL CHECK(energy BETWEEN 0 AND 100),
        level INTEGER NOT NULL DEFAULT 1 CHECK(level BETWEEN 1 AND 20),
        xp INTEGER NOT NULL DEFAULT 0 CHECK(xp >= 0),
        coins INTEGER NOT NULL DEFAULT 0 CHECK(coins >= 0),
        house TEXT NOT NULL DEFAULT 'nest',
        hatched INTEGER NOT NULL DEFAULT 0 CHECK(hatched IN (0,1)),
        created INTEGER NOT NULL,
        updated INTEGER NOT NULL,
        last_seen INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS codeworld_items (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item TEXT NOT NULL,
        qty INTEGER NOT NULL DEFAULT 0 CHECK(qty >= 0),
        updated INTEGER NOT NULL,
        PRIMARY KEY (user_id, item)
      )`,
      `CREATE TABLE IF NOT EXISTS codeworld_task_progress (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_id TEXT NOT NULL,
        task_rev TEXT NOT NULL DEFAULT '',
        attempts INTEGER NOT NULL DEFAULT 0,
        passed_cases INTEGER NOT NULL DEFAULT 0,
        total_cases INTEGER NOT NULL DEFAULT 0,
        passed INTEGER NOT NULL DEFAULT 0 CHECK(passed IN (0,1)),
        first_passed INTEGER NOT NULL DEFAULT 0,
        last_attempt INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, task_id)
      )`,
      `CREATE TABLE IF NOT EXISTS codeworld_submissions (
        id INTEGER PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_id TEXT NOT NULL,
        task_rev TEXT NOT NULL DEFAULT '',
        code TEXT NOT NULL,
        passed INTEGER NOT NULL CHECK(passed IN (0,1)),
        passed_cases INTEGER NOT NULL,
        total_cases INTEGER NOT NULL,
        status TEXT NOT NULL,
        elapsed_ms INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS codeworld_submissions_user_task ON codeworld_submissions(user_id, task_id, created)`,
      // 奖励流水：key 唯一 = 同一次判题/同一张票只发一次，重复提交不会重复发奖。
      `CREATE TABLE IF NOT EXISTS codeworld_reward_log (
        key TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('task','practice','hatch')),
        ref TEXT NOT NULL,
        coins INTEGER NOT NULL DEFAULT 0,
        xp INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS codeworld_reward_log_user ON codeworld_reward_log(user_id, created)`,
      `CREATE TABLE IF NOT EXISTS codeworld_action_log (
        id INTEGER PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        item TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        coins_delta INTEGER NOT NULL DEFAULT 0,
        xp_delta INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS codeworld_action_log_user ON codeworld_action_log(user_id, created)`,
    ],
    down: [
      'DROP TABLE IF EXISTS codeworld_action_log',
      'DROP TABLE IF EXISTS codeworld_reward_log',
      'DROP TABLE IF EXISTS codeworld_submissions',
      'DROP TABLE IF EXISTS codeworld_task_progress',
      'DROP TABLE IF EXISTS codeworld_items',
      'DROP TABLE IF EXISTS codeworld_saves',
      'DROP TABLE IF EXISTS codeworld_class_access',
    ],
  },
  {
    version: 2,
    name: 'codeworld-reward-energy-arena',
    title: '奖励流水新增体力列，并扩展来源支持排位赛与晋级赛胜出',
    up(db) {
      const table = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='codeworld_reward_log'")
        .get();
      if (!table) return;
      const cols = new Set(
        db
          .prepare('PRAGMA table_info(codeworld_reward_log)')
          .all()
          .map((c) => c.name),
      );
      const hasEnergy = cols.has('energy');
      const hasArena = table.sql.includes("'arena'") && table.sql.includes("'promotion'");
      if (hasEnergy && hasArena) return;
      db.exec('DROP TABLE IF EXISTS codeworld_reward_log_v2');
      db.exec(`CREATE TABLE codeworld_reward_log_v2 (
        key TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('task','practice','hatch','arena','promotion')),
        ref TEXT NOT NULL,
        coins INTEGER NOT NULL DEFAULT 0,
        xp INTEGER NOT NULL DEFAULT 0,
        energy INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL
      )`);
      db.exec(`INSERT INTO codeworld_reward_log_v2(key,user_id,kind,ref,coins,xp,energy,created)
        SELECT key,user_id,kind,ref,coins,xp,${hasEnergy ? 'energy' : '0'},created
        FROM codeworld_reward_log`);
      db.exec('DROP TABLE codeworld_reward_log');
      db.exec('ALTER TABLE codeworld_reward_log_v2 RENAME TO codeworld_reward_log');
      db.exec(
        'CREATE INDEX IF NOT EXISTS codeworld_reward_log_user ON codeworld_reward_log(user_id, created)',
      );
    },
    down(db) {
      const table = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='codeworld_reward_log'")
        .get();
      if (!table) return;
      db.exec('DROP TABLE IF EXISTS codeworld_reward_log_v1');
      db.exec(`CREATE TABLE codeworld_reward_log_v1 (
        key TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('task','practice','hatch')),
        ref TEXT NOT NULL,
        coins INTEGER NOT NULL DEFAULT 0,
        xp INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL
      )`);
      db.exec(`INSERT INTO codeworld_reward_log_v1(key,user_id,kind,ref,coins,xp,created)
        SELECT key,user_id,kind,ref,coins,xp,created
        FROM codeworld_reward_log
        WHERE kind IN ('task','practice','hatch')`);
      db.exec('DROP TABLE codeworld_reward_log');
      db.exec('ALTER TABLE codeworld_reward_log_v1 RENAME TO codeworld_reward_log');
      db.exec(
        'CREATE INDEX IF NOT EXISTS codeworld_reward_log_user ON codeworld_reward_log(user_id, created)',
      );
    },
  },
  {
    version: 3,
    name: 'codeworld-private-skin',
    title: '学生私有宠物皮肤：单账号一张规范化小图，不修改原存档',
    up: [
      `CREATE TABLE IF NOT EXISTS codeworld_skins (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        png TEXT NOT NULL CHECK(length(png) BETWEEN 1 AND 109228),
        updated INTEGER NOT NULL
      )`,
    ],
    down: ['DROP TABLE IF EXISTS codeworld_skins'],
  },
];

function runMigrationAction(db, action) {
  if (typeof action === 'function') {
    action(db);
    return;
  }
  for (const sql of action) db.exec(sql);
}

export function ensureVersionTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied INTEGER NOT NULL
  )`);
}

/** 返回本次真正应用的迁移（已经是最新时返回空数组）。 */
export function applyMigrations(db) {
  ensureVersionTable(db);
  const done = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version),
  );
  const applied = [];
  for (const step of MIGRATIONS) {
    if (done.has(step.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      runMigrationAction(db, step.up);
      db.prepare('INSERT INTO schema_migrations(version,name,applied) VALUES(?,?,?)').run(
        step.version,
        step.name,
        Date.now(),
      );
      db.exec('COMMIT');
      applied.push(step);
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {}
      throw new Error(`迁移 ${step.version} ${step.name} 失败：${e.message}`);
    }
  }
  return applied;
}

export function migrationStatus(db) {
  ensureVersionTable(db);
  const rows = new Map(
    db
      .prepare('SELECT version,name,applied FROM schema_migrations')
      .all()
      .map((r) => [r.version, r]),
  );
  return MIGRATIONS.map((s) => ({
    version: s.version,
    name: s.name,
    title: s.title,
    applied: rows.get(s.version)?.applied ?? 0,
    appliedAt: rows.get(s.version)?.applied ? new Date(rows.get(s.version).applied).toISOString() : '',
  }));
}

/** 只回滚 CodeWorld 专用迁移（按版本降序回滚到目标版本；调用方必须先备份）。 */
export function rollBackMigration(db, version) {
  const step = MIGRATIONS.find((s) => s.version === version);
  if (!step) throw new Error(`没有版本 ${version}`);
  const targets = MIGRATIONS.filter((s) => s.version >= version).sort((a, b) => b.version - a.version);
  // down 里先删子表再删父表，外键约束下也是安全的
  // （PRAGMA foreign_keys 在事务里是 no-op，所以不用它绕约束）。
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const s of targets) runMigrationAction(db, s.down);
    db.prepare('DELETE FROM schema_migrations WHERE version>=?').run(version);
    db.exec('COMMIT');
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw new Error(`回滚版本 ${version} 失败：${e.message}`);
  }
  return step;
}
