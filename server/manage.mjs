import { all, run, passwordHash } from './db.mjs';
import { readFileSync } from 'node:fs';
const [command, id, name, role = 'student'] = process.argv.slice(2);
if (command === 'list') console.table(all('SELECT id,name,role,class FROM users'));
else if (command === 'create') {
  if (
    !id ||
    !/^[A-Za-z0-9_-]{2,32}$/.test(id) ||
    !name ||
    !['student', 'teacher'].includes(role)
  )
    throw Error('用法: npm run account -- create 学号 姓名 student|teacher');
  const password = process.env.ACCOUNT_PASSWORD;
  if (!password || password.length < 10)
    throw Error('请通过 ACCOUNT_PASSWORD 设置至少 10 位密码');
  run(
    "INSERT INTO users(id,name,password,role,class) VALUES(?,?,?,?,?)",
    id,
    name,
    await passwordHash(password),
    role,
    role === 'student' ? '26计算机职教高考班' : '',
  );
  console.log(`已创建 ${id} (${role})`);
} else if (command === 'reset') {
  const password = process.env.ACCOUNT_PASSWORD;
  if (!id || !password || password.length < 10)
    throw Error('设置 ACCOUNT_PASSWORD 后执行 reset 学号');
  const result = run(
    'UPDATE users SET password=? WHERE id=?',
    await passwordHash(password),
    id,
  );
  run('DELETE FROM sessions WHERE user_id=?', id);
  console.log(`已更新 ${result.changes} 个账号`);
} else if (command === 'import') {
  // TSV 是账号导入接口；不引入电子表格依赖。
  const lines = readFileSync(id, 'utf8').trim().split(/\r?\n/).slice(1);
  const rows = lines.map((l) => l.split('\t'));
  const ids = new Set();
  for (const [sid, n, p] of rows) {
    if (
      !/^[A-Za-z0-9_-]{2,32}$/.test(sid) ||
      !n ||
      !p ||
      p.length < 10 ||
      ids.has(sid)
    )
      throw Error('导入校验失败：学号、姓名、密码或重复学号');
    ids.add(sid);
  }
  const ready = [];
  for (const [sid, n, p] of rows) ready.push([sid, n, await passwordHash(p)]);
  const { db } = await import('./db.mjs');
  db.exec('BEGIN');
  try {
    for (const row of ready)
      run(
        "INSERT INTO users(id,name,password,role,class) VALUES(?,?,?,'student','26计算机职教高考班')",
        ...row,
      );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  console.log(
    `已导入 ${ready.length} 个账号。请妥善处理含初始密码的原始文件。`,
  );
} else
  console.log(
    '命令: create 学号 姓名 [student|teacher] | reset 学号 | import roster.tsv | list',
  );
