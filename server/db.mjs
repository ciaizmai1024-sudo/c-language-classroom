import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
process.umask(0o077);
const file = resolve(process.env.DB_PATH || 'data/classroom.sqlite');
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
CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), question_id TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS model_configs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL, api_key TEXT NOT NULL DEFAULT '', model TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS submissions (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', code TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS submissions_user_created ON submissions(user_id, created);
CREATE TABLE IF NOT EXISTS run_logs (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, stage TEXT NOT NULL, ok INTEGER NOT NULL, code TEXT NOT NULL, stdin TEXT NOT NULL DEFAULT '', stderr TEXT NOT NULL DEFAULT '', hints TEXT NOT NULL DEFAULT '', topics TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS run_logs_user_created ON run_logs(user_id, created);
CREATE TABLE IF NOT EXISTS knowledge (class TEXT NOT NULL, course TEXT NOT NULL, topic TEXT NOT NULL, learned INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, PRIMARY KEY (class, course, topic));
CREATE TABLE IF NOT EXISTS workbench (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, content TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS workbench_user_created ON workbench(user_id, created);
`);
// 迁移：学生账号补充班级字段，并把在校学生统一归入默认班级。
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'class'))
  db.exec("ALTER TABLE users ADD COLUMN class TEXT NOT NULL DEFAULT ''");
db.exec(
  "UPDATE users SET class='26计算机职教高考班' WHERE role='student' AND class=''",
);
export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export const hash = (s) => createHash('sha256').update(s).digest('hex');
export async function passwordHash(
  password,
  salt = randomBytes(16).toString('hex'),
) {
  return `${salt}:${Buffer.from(await promisify(scrypt)(password, salt, 64)).toString('hex')}`;
}
export async function passwordMatches(password, stored) {
  const actual = await passwordHash(password, stored.split(':')[0]);
  return (
    actual.length === stored.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(stored))
  );
}
