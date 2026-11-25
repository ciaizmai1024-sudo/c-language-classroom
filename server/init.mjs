import { existsSync, copyFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { get, run, passwordHash } from './db.mjs';
if (!existsSync('.env')) {
  if (existsSync('.env.example')) {
    copyFileSync('.env.example', '.env');
    chmodSync('.env', 0o600);
  } else {
    console.log('未找到 .env，也未找到 .env.example：本次使用进程环境变量与默认值。');
  }
}
if (get("SELECT id FROM users WHERE role='teacher'")) {
  console.log('已存在教师账号，保留现有账号。');
  process.exit(0);
}
const password = randomBytes(15).toString('base64url');
run(
  'INSERT INTO users(id,name,password,role) VALUES(?,?,?,?)',
  'teacher',
  '任课教师',
  await passwordHash(password),
  'teacher',
);
writeFileSync(
  'data/首次登录.txt',
  `C 语言学习室\n\n教师账号：teacher\n初始密码：${password}\n\n服务监听：${process.env.HOST || '0.0.0.0'}:${process.env.PORT || 3000}\n本机访问：http://127.0.0.1:${process.env.PORT || 3000}\n局域网访问：http://Mac的局域网IP:${process.env.PORT || 3000}\n首次登录后，请在“账号设置”中修改密码，再删除本文件。\n学生账号通过 README 中的命令创建或批量导入。\n`,
  { mode: 0o600 },
);
console.log(
  '已创建教师账号。初始密码保存在 data/首次登录.txt（仅当前 Mac 用户可读）。',
);
