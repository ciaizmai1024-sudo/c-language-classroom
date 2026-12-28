import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { applyMigrations } from "./migrations.mjs";
import { resolve, dirname } from "node:path";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
process.umask(0o077);
const file = resolve(process.env.DB_PATH || "data/classroom.sqlite");
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(file);
chmodSync(file, 0o600);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','teacher')), class TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), topic TEXT NOT NULL, mode TEXT NOT NULL, title TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, role TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mistakes (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), topic TEXT NOT NULL, note TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), question_id TEXT NOT NULL, topic TEXT NOT NULL, level INTEGER NOT NULL, correct INTEGER NOT NULL, answer TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_user_question ON attempts(user_id, question_id, correct, created);
CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), question_id TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS model_configs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL, api_key TEXT NOT NULL DEFAULT '', model TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS submissions (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', code TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS submissions_user_created ON submissions(user_id, created);
CREATE TABLE IF NOT EXISTS run_logs (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, stage TEXT NOT NULL, ok INTEGER NOT NULL, code TEXT NOT NULL, stdin TEXT NOT NULL DEFAULT '', stderr TEXT NOT NULL DEFAULT '', hints TEXT NOT NULL DEFAULT '', topics TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS run_logs_user_created ON run_logs(user_id, created);
CREATE TABLE IF NOT EXISTS knowledge (class TEXT NOT NULL, course TEXT NOT NULL, topic TEXT NOT NULL, learned INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, PRIMARY KEY (class, course, topic));
CREATE TABLE IF NOT EXISTS workbench (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, content TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS workbench_user_created ON workbench(user_id, created);
CREATE TABLE IF NOT EXISTS arena_ranks (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, stars INTEGER NOT NULL DEFAULT 1, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, tier INTEGER NOT NULL DEFAULT 0, penalty INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS promotions (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, tier INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'play' CHECK(status IN ('play','over')), correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0, questions TEXT NOT NULL, result TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, ended INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS arena_questions (id INTEGER PRIMARY KEY, class TEXT NOT NULL DEFAULT '', course TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL, level INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, stdin_example TEXT NOT NULL DEFAULT '', expected TEXT NOT NULL DEFAULT '', tests TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', source TEXT NOT NULL CHECK(source IN ('ai','bank')), created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS arena_matches (id INTEGER PRIMARY KEY, class TEXT NOT NULL DEFAULT '', user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, user_b TEXT NOT NULL DEFAULT '', ai INTEGER NOT NULL DEFAULT 0, question_id INTEGER NOT NULL REFERENCES arena_questions(id), status TEXT NOT NULL DEFAULT 'wait' CHECK(status IN ('wait','play','over')), winner TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, ended INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS arena_answers (id INTEGER PRIMARY KEY, match_id INTEGER NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, code TEXT NOT NULL, passed INTEGER NOT NULL, total INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE (match_id, user_id));
CREATE INDEX IF NOT EXISTS arena_matches_status_created ON arena_matches(status, created);
CREATE TABLE IF NOT EXISTS exams (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, class TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL DEFAULT 0, avg REAL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS exam_scores (exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, score REAL NOT NULL, PRIMARY KEY (exam_id, user_id));
CREATE INDEX IF NOT EXISTS exam_scores_user ON exam_scores(user_id, exam_id);
CREATE TABLE IF NOT EXISTS exam_ai (user_id TEXT PRIMARY KEY, analysis TEXT NOT NULL, stats TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
`);
// 迁移：学生账号补充班级字段，并把在校学生统一归入默认班级。
if (
  !db
    .prepare("PRAGMA table_info(users)")
    .all()
    .some((c) => c.name === "class")
)
  db.exec("ALTER TABLE users ADD COLUMN class TEXT NOT NULL DEFAULT ''");
db.exec(
  "UPDATE users SET class='26计算机职教高考班' WHERE role='student' AND class=''",
);
// 迁移：段位改为“全员青铜起步 + 晋级赛升段”。老库补 tier/penalty 列并清空旧星位：
// 所有学生重新从青铜开始（初始星位按学习行为重新折算，不再有 25 星上限），
// 升段只能通过晋级赛（满 10 星可打，3 题对 2 题升段、星数重置 1 星，失败扣 1 星）。
if (
  !db
    .prepare("PRAGMA table_info(arena_ranks)")
    .all()
    .some((c) => c.name === "tier")
) {
  db.exec("ALTER TABLE arena_ranks ADD COLUMN tier INTEGER NOT NULL DEFAULT 0");
  db.exec(
    "ALTER TABLE arena_ranks ADD COLUMN penalty INTEGER NOT NULL DEFAULT 0",
  );
  db.exec("DELETE FROM arena_ranks");
}
// 迁移：晋级赛记录最近一次作答时间，用于“长时间不作答自动按放弃处理”的超时判定。
if (
  !db
    .prepare("PRAGMA table_info(promotions)")
    .all()
    .some((c) => c.name === "last")
) {
  db.exec("ALTER TABLE promotions ADD COLUMN last INTEGER NOT NULL DEFAULT 0");
  db.exec("UPDATE promotions SET last=created WHERE last=0");
}
// 迁移：答题局（青铜低星对局：3 道选择题或 2 道填空题）——题目表补 kind/items 列。
if (
  !db
    .prepare("PRAGMA table_info(arena_questions)")
    .all()
    .some((c) => c.name === "kind")
) {
  db.exec(
    "ALTER TABLE arena_questions ADD COLUMN kind TEXT NOT NULL DEFAULT 'code'",
  );
  db.exec(
    "ALTER TABLE arena_questions ADD COLUMN items TEXT NOT NULL DEFAULT '[]'",
  );
}
// 迁移：source 允许“AI生题”（段位题库入库的 AI 生成题），重建表放开 CHECK。
{
  const sql = db
    .prepare("SELECT sql FROM sqlite_master WHERE name='arena_questions'")
    .get()?.sql || "";
  if (sql.includes("CHECK") && !sql.includes("AI生题")) {
    db.exec("PRAGMA foreign_keys=off");
    db.exec(`CREATE TABLE arena_questions_new (id INTEGER PRIMARY KEY, class TEXT NOT NULL DEFAULT '', course TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL, level INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, stdin_example TEXT NOT NULL DEFAULT '', expected TEXT NOT NULL DEFAULT '', tests TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', source TEXT NOT NULL CHECK(source IN ('ai','bank','AI生题')), created INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'code', items TEXT NOT NULL DEFAULT '[]')`);
    db.exec(
      `INSERT INTO arena_questions_new SELECT ${[
        "id",
        "class",
        "course",
        "topic",
        "level",
        "title",
        "description",
        "stdin_example",
        "expected",
        "tests",
        "answer",
        "source",
        "created",
        "kind",
        "items",
      ].join(", ")} FROM arena_questions`,
    );
    db.exec("DROP TABLE arena_questions");
    db.exec("ALTER TABLE arena_questions_new RENAME TO arena_questions");
    db.exec("PRAGMA foreign_keys=on");
  }
}
// 迁移：知识点体系换为考纲 22 个知识点（按教材章节顺序）。
// 旧的六分大类名称在历史记录里改写到最接近的新知识点，保证学习统计不断档。
for (const [from, to] of [
  ["输入输出与运算符", "运算与表达式"],
  ["选择结构", "if语句"],
  ["循环结构", "for语句"],
  ["数组", "一维数组"],
  ["函数", "函数定义"],
]) {
  for (const t of ["attempts", "mistakes", "conversations"])
    db.prepare(`UPDATE ${t} SET topic=? WHERE topic=?`).run(to, from);
  db.prepare("DELETE FROM knowledge WHERE topic=?").run(from);
}
// 班级第一次建档时，按当前教学进度（考纲 1–4）播上“已学”；
// 教师手动改过的知识点（包括改回未学）不会被覆盖。
for (const { class: cls } of db
  .prepare(
    "SELECT DISTINCT class FROM users WHERE role='student' AND class<>''",
  )
  .all())
  for (const t of [
    "数据表示与处理",
    "运算与表达式",
    "赋值语句与赋值表达式",
    "数据输入输出",
  ])
    db.prepare(
      `INSERT INTO knowledge(class,course,topic,learned,updated)
       SELECT ?,?,?,1,? WHERE NOT EXISTS(
         SELECT 1 FROM knowledge WHERE class=? AND course=? AND topic=?)`,
    ).run(cls, "C语言程序设计", t, Date.now(), cls, "C语言程序设计", t);
// 版本化迁移（CodeWorld 等命名空间表）：只加表/加列，重复启动幂等。
applyMigrations(db);
export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export async function passwordHash(
  password,
  salt = randomBytes(16).toString("hex"),
) {
  return `${salt}:${Buffer.from(await promisify(scrypt)(password, salt, 64)).toString("hex")}`;
}
export async function passwordMatches(password, stored) {
  const actual = await passwordHash(password, stored.split(":")[0]);
  return (
    actual.length === stored.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(stored))
  );
}
