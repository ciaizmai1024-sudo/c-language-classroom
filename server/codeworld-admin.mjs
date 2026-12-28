#!/usr/bin/env node
// CodeWorld 迁移/备份命令行工具（只连本地 DB_PATH 指向的库，不碰生产）。
//   npm run cw:admin -- status
//   npm run cw:admin -- backup --out data/backup/before-codeworld.sqlite
//   npm run cw:admin -- export --out data/backup/codeworld-rows.json
//   npm run cw:admin -- down --version 1     # 只删 CodeWorld 专用表（先备份！）
//   npm run cw:admin -- up                   # 补做迁移（默认启动时已自动做）
import { statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { db, get, all } from "./db.mjs";
import { MIGRATIONS, applyMigrations, migrationStatus, rollBackMigration } from "./migrations.mjs";

const CODEWORLD_TABLES = [
  "codeworld_class_access",
  "codeworld_saves",
  "codeworld_items",
  "codeworld_task_progress",
  "codeworld_submissions",
  "codeworld_reward_log",
  "codeworld_action_log",
  "codeworld_skins",
];

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const command = process.argv[2] ?? "status";

function tableCounts() {
  return CODEWORLD_TABLES.map((t) => {
    const exists = get(
      "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      t,
    );
    return { table: t, rows: exists ? get(`SELECT COUNT(*) n FROM ${t}`).n : null };
  });
}

function status() {
  const applied = applyMigrations(db);
  console.log(
    `DB: ${db.location()} 完整性检查=${get("PRAGMA integrity_check").integrity_check}`,
  );
  if (applied.length)
    console.log(`本次补做迁移：${applied.map((s) => `${s.version} ${s.name}`).join(", ")}`);
  for (const m of migrationStatus(db))
    console.log(
      `  迁移 ${m.version} ${m.name}${m.applied ? ` 已应用（${m.appliedAt}）` : " 未应用"}`,
    );
  for (const r of tableCounts()) console.log(`  ${r.table}: ${r.rows ?? "（表不存在）"}`);
  const classes = all(
    "SELECT class,enabled,classroom_mode,max_order,updated_by FROM codeworld_class_access ORDER BY class",
  );
  console.log(`  班级开关：${classes.length ? "" : "（库里没有开关行 = 全班关闭）"}`);
  for (const c of classes)
    console.log(
      `    ${c.class} 开放=${c.enabled ? "是" : "否"} 课堂模式=${c.classroom_mode ? "是" : "否"} 开放到第 ${c.max_order || "—"} 课`,
    );
}

function backup() {
  applyMigrations(db);
  const out = resolve(arg("out") || `data/backup/codeworld-${Date.now()}.sqlite`);
  // VACUUM INTO 直接产出一致性快照（含 WAL 里的内容），不需要复制活跃主文件。
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.prepare("VACUUM INTO ?").run(out);
  const copy = new DatabaseSync(out, { readOnly: true });
  const check = copy.prepare("PRAGMA integrity_check").get().integrity_check;
  const counts = copy
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'codeworld_%' ORDER BY name")
    .all()
    .map((r) => `${r.name}=${copy.prepare(`SELECT COUNT(*) n FROM ${r.name}`).get().n}`)
    .join(" ");
  copy.close();
  if (check !== "ok") {
    console.error(`备份完整性检查失败：${check}`);
    process.exitCode = 1;
    return;
  }
  console.log(`备份完成：${out}（${Math.round(statSync(out).size / 1024)}KB，integrity_check=${check}）`);
  console.log(`  ${counts}`);
  console.log("恢复方式：停写后把该文件放到 DB_PATH 位置（会丢失备份之后的课堂写入），或用 SQL 只回补 CodeWorld 表。");
}

// 只导出 CodeWorld 表，供 down migration 之前留一份可读数据。
function exportRows() {
  applyMigrations(db);
  const out = resolve(arg("out") || `data/backup/codeworld-rows-${Date.now()}.json`);
  const dump = { exportedAt: new Date().toISOString(), tables: {} };
  for (const t of CODEWORLD_TABLES)
    if (get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", t))
      dump.tables[t] = all(`SELECT * FROM ${t}`);
  writeFileSync(out, JSON.stringify(dump, null, 1));
  console.log(
    `导出完成：${out} ${Object.entries(dump.tables).map(([t, r]) => `${t}=${r.length}`).join(" ")}`,
  );
}

function down() {
  const version = Number(arg("version") ?? 1);
  if (!MIGRATIONS.some((s) => s.version === version))
    throw new Error(`没有版本 ${version}（可做：${MIGRATIONS.map((s) => s.version).join(", ")}）`);
  const step = rollBackMigration(db, version);
  const detail = Array.isArray(step.down)
    ? `删掉 ${step.down.length} 张 CodeWorld 专用表`
    : step.title;
  console.log(`已回滚版本 ${version} ${step.name}：${detail}`);
  console.log("其它表（users/sessions/attempts/arena_*/exam*）没有动。重新启动应用会再次自动建表。");
}

function up() {
  // 说明：正常启动时 db.mjs 已经自动补做迁移，这里只做确认与打印状态。
  const applied = applyMigrations(db);
  if (applied.length) console.log(`本次补做：${applied.map((s) => `${s.version} ${s.name}`).join(", ")}`);
  else console.log("没有待补的迁移（启动时已自动应用）。");
  for (const m of migrationStatus(db))
    console.log(`  迁移 ${m.version} ${m.name}${m.applied ? ` 已应用（${m.appliedAt}）` : " 未应用"}`);
}

try {
  if (command === "status") status();
  else if (command === "backup") backup();
  else if (command === "export") exportRows();
  else if (command === "down") down();
  else if (command === "up") up();
  else {
    console.error("用法：npm run cw:admin -- status | backup | export | down | up [--out 路径] [--version 1]");
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
