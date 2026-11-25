import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const dir = mkdtempSync(join(tmpdir(), 'classroom-submit-'));
const password = 'Submit-Password-123!';
let backend, base;
const sessions = {};

const env = {
  ...process.env,
  DB_PATH: join(dir, 'db.sqlite'),
  HOST: '127.0.0.1',
  OMLX_BASE_URL: 'http://127.0.0.1:9/v1',
  OMLX_MODEL: 'TEST-QWEN',
  OMLX_API_KEY: 'TEST-KEY',
};

async function account(id, name, role) {
  const child = spawn(
    process.execPath,
    ['server/manage.mjs', 'create', id, name, role],
    { env: { ...env, ACCOUNT_PASSWORD: password }, stdio: 'pipe' },
  );
  const [code] = await once(child, 'exit');
  assert.equal(code, 0);
}

async function call(path, method = 'GET', data, cookie) {
  return fetch(base + '/api' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Classroom-Request': '1',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}

async function login(id) {
  const r = await fetch(base + '/api/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Classroom-Request': '1',
    },
    body: JSON.stringify({ id, password }),
  });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}

before(async () => {
  for (const [id, name, role] of [
    ['t_teacher', '王老师', 'teacher'],
    ['90000001', '测试学生甲', 'student'],
    ['90000002', '测试学生乙', 'student'],
  ])
    await account(id, name, role);
  backend = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = await new Promise((resolve, reject) => {
    backend.stdout.once('data', (c) => resolve(c.toString()));
    backend.once('error', reject);
    setTimeout(() => reject(Error('startup timeout')), 10000).unref();
  });
  base = output.trim().split(' ').pop();
  sessions.teacher = await login('t_teacher');
  sessions.a = await login('90000001');
  sessions.b = await login('90000002');
});

after(async () => {
  if (backend) {
    backend.kill();
    await once(backend, 'exit');
  }
  rmSync(dir, { recursive: true, force: true });
});

test('提交代码会记录日期、学号、姓名和代码', async () => {
  const code = '#include <stdio.h>\nint main(void) { return 0; }\n';
  const r = await call(
    '/submissions',
    'POST',
    { code, title: '第一次作业' },
    sessions.a,
  );
  assert.equal(r.status, 201);
  const saved = await r.json();
  assert.equal(saved.user_id, '90000001');
  assert.equal(saved.name, '测试学生甲');
  assert.equal(saved.title, '第一次作业');
  assert.equal(saved.code, code.trim());
  assert.ok(saved.id > 0);
  // 日期：服务器时间戳，落在合理区间。
  assert.ok(Math.abs(Date.now() - saved.created) < 60000);

  const mine = await (
    await call('/submissions', 'GET', undefined, sessions.a)
  ).json();
  assert.equal(mine.length, 1);
  assert.deepEqual(
    { id: mine[0].id, user_id: mine[0].user_id, name: mine[0].name },
    { id: saved.id, user_id: '90000001', name: '测试学生甲' },
  );
});

test('学生之间互相隔离，教师可以看到全部提交', async () => {
  const r = await call(
    '/submissions',
    'POST',
    { code: 'int x = 1;' },
    sessions.b,
  );
  assert.equal(r.status, 201);

  const onlyB = await (
    await call('/submissions', 'GET', undefined, sessions.b)
  ).json();
  assert.equal(onlyB.length, 1);
  assert.equal(onlyB[0].user_id, '90000002');
  assert.equal(onlyB[0].title, '');

  const all = await (
    await call('/submissions', 'GET', undefined, sessions.teacher)
  ).json();
  assert.equal(all.length, 2);
  assert.deepEqual(
    all.map((s) => s.user_id),
    ['90000002', '90000001'],
  );
  assert.deepEqual(
    all.map((s) => s.name),
    ['测试学生乙', '测试学生甲'],
  );

  const records = await (
    await call('/teacher/records', 'GET', undefined, sessions.teacher)
  ).json();
  const counts = Object.fromEntries(
    records.students.map((s) => [s.id, s.submissions]),
  );
  assert.deepEqual(counts, { 90000001: 1, 90000002: 1 });
});

test('空代码、超长代码会被拒绝', async () => {
  for (const code of ['', '   ', 42, undefined]) {
    const r = await call('/submissions', 'POST', { code }, sessions.a);
    assert.equal(r.status, 400);
  }
  const long = await call(
    '/submissions',
    'POST',
    { code: 'x'.repeat(20001) },
    sessions.a,
  );
  assert.equal(long.status, 400);
  assert.match((await long.json()).error, /长度/);
  const noAuth = await call('/submissions', 'POST', { code: 'int main(){}' });
  assert.equal(noAuth.status, 401);
});

test('学生只能删自己的提交，教师可以删任意提交', async () => {
  const mine = await (
    await call('/submissions', 'GET', undefined, sessions.a)
  ).json();
  const theirs = await (
    await call('/submissions', 'GET', undefined, sessions.b)
  ).json();

  const forbidden = await call(
    `/submissions/${theirs[0].id}`,
    'DELETE',
    undefined,
    sessions.a,
  );
  assert.equal(forbidden.status, 403);

  const ok = await call(
    `/submissions/${mine[0].id}`,
    'DELETE',
    undefined,
    sessions.a,
  );
  assert.equal(ok.status, 200);

  const byTeacher = await call(
    `/submissions/${theirs[0].id}`,
    'DELETE',
    undefined,
    sessions.teacher,
  );
  assert.equal(byTeacher.status, 200);
  const after = await (
    await call('/submissions', 'GET', undefined, sessions.teacher)
  ).json();
  assert.equal(after.length, 0);

  const missing = await call(
    '/submissions/99999',
    'DELETE',
    undefined,
    sessions.teacher,
  );
  assert.equal(missing.status, 404);
});

test('在线编译运行：成功程序带输入运行并返回输出', async () => {
  const r = await call(
    '/run',
    'POST',
    {
      code: '#include <stdio.h>\nint main(void){int a,b,c,m;scanf("%d,%d,%d",&a,&b,&c);m=a;if(b>m)m=b;if(c>m)m=c;printf("max=%d\\n",m);return 0;}',
      stdin: '3,2,9',
    },
    sessions.a,
  );
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.ok, true);
  assert.equal(out.stage, '运行');
  assert.equal(out.exit, 0);
  assert.equal(out.stdout.trim(), 'max=9');
  assert.deepEqual(out.hints, []);
});

test('在线编译运行：中文提示覆盖课上常见错误', async () => {
  const cases = [
    // 漏 #include <stdio.h>
    ['int main(void){printf("hi");return 0;}', /#include <stdio\.h>/],
    // 姓名粘进代码（王轶可/陈尚恩的真实提交）
    [
      '#include <stdio.h>\nint main(void){printf("hi");return 0;}\n王轶可，陈尚恩',
      /中文/,
    ],
    // scanf 漏逗号
    [
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d,%d"&a&b);printf("%d",a+b);return 0;}',
      /漏逗号/,
    ],
    // printf 把 %d 写成 d
    ['#include <stdio.h>\nint main(void){printf("max:d",5);return 0;}', /%d/],
    // 头文件名拼错（钟雨晨：#include<stdion.h>）
    ['#include <stdion.h>\nint main(void){return 0;}', /头文件名拼错/],
    // main 拼错（王思彤：int mian）
    ['#include <stdio.h>\nint mian(void){return 0;}', /main 拼错/],
    // 变量未初始化就使用（陆思琪类问题）
    [
      '#include <stdio.h>\nint main(void){int max;printf("%d",max);return 0;}',
      /没有赋值就被使用/,
    ],
    // if 后紧跟分号，控制体为空（陆思琪：if(c>max);）
    [
      '#include <stdio.h>\nint main(void){int a,b,c,m;scanf("%d,%d,%d",&a,&b,&c);m=a;if(b>m)m=b;if(c>m);printf("%d",m);return 0;}',
      /控制体是空的/,
    ],
    // 运行输入用了中文逗号（“2，2，2，10”）：scanf("%d,%d,%d,%d") 只读到第 1 个值
    [
      '#include <stdio.h>\nint main(void){int a,b,c,d;scanf("%d,%d,%d,%d",&a,&b,&c,&d);printf("%d",a+b+c+d);return 0;}',
      /中文逗号|对不上/,
      '2，2，2，10',
    ],
    // 格式串用空格分隔，输入却用了英文逗号
    [
      '#include <stdio.h>\nint main(void){int a,b,c;scanf("%d %d %d",&a,&b,&c);printf("%d",a+b+c);return 0;}',
      /对不上/,
      '3,2,9',
    ],
    // 程序有 scanf 但运行输入为空
    [
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d,%d",&a,&b);printf("%d",a+b);return 0;}',
      /运行输入.*是空的/,
      '',
    ],
    // 运行输入正确时不应报 scanf 对不上
    [
      '#include <stdio.h>\nint main(void){int a,b,c,d;scanf("%d,%d,%d,%d",&a,&b,&c,&d);printf("%d",a+b+c+d);return 0;}',
      null,
      '2,2,2,10',
      /(对不上|是空的|中文标点)/,
    ],
  ];
  let i = 0;
  for (const entry of cases) {
    const [code, tipPattern, stdin, forbidPattern] = entry;
    const who = i++ % 2 ? sessions.b : sessions.a;
    const r = await call('/run', 'POST', { code, stdin }, who);
    assert.equal(r.status, 200);
    const out = await r.json();
    if (tipPattern)
      assert.ok(
        (out.hints || []).some((h) => tipPattern.test(h)),
        `缺少中文提示：${code}\n${JSON.stringify(out, null, 2)}`,
      );
    if (forbidPattern)
      assert.ok(
        (out.hints || []).every((h) => forbidPattern.test(h)),
        `不该出现的提示：${code}\n${JSON.stringify(out.hints, null, 2)}`,
      );
  }
});

test('在线编译运行：编译错误返回阶段与错误信息，不入库', async () => {
  const r = await call(
    '/run',
    'POST',
    {
      code: '#include <stdio.h>\nint main(void){printf("hi");return 0;}\n王轶可，陈尚恩',
    },
    sessions.a,
  );
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.ok, false);
  assert.equal(out.stage, '编译');
  assert.match(out.stderr, /error/);

  const mine = await (
    await call('/submissions', 'GET', undefined, sessions.a)
  ).json();
  assert.equal(mine.length, 0);
});

test('在线编译运行：死循环会被超时保护；空代码与未登录被拒绝', async () => {
  const loop = await call(
    '/run',
    'POST',
    { code: 'int main(void){while(1){}return 0;}' },
    sessions.a,
  );
  assert.equal(loop.status, 200);
  const out = await loop.json();
  assert.equal(out.ok, false);
  assert.equal(out.stage, '运行');
  assert.match(out.stderr, /超过/);

  assert.equal(
    (await call('/run', 'POST', { code: '  ' }, sessions.a)).status,
    400,
  );
  assert.equal(
    (await call('/run', 'POST', { code: 'int main(){}' })).status,
    401,
  );
});

test('在线编译运行按学号入库：教师可查知识点统计与明细', async () => {
  const records = await (
    await call('/teacher/records', 'GET', undefined, sessions.teacher)
  ).json();
  const a = records.students.find((s) => s.id === '90000001');
  assert.ok(a.runs >= 5, `runs=${a.runs}`);
  assert.ok(a.run_errors >= 3, `run_errors=${a.run_errors}`);
  assert.ok(records.runTopics.length >= 1);
  assert.ok(
    records.runTopics.every((t) =>
      [
        '数据表示与处理',
        '选择结构和条件判断',
        'while和do-while',
        '一维数组',
        '函数定义',
      ].includes(t.topic),
    ),
  );

  const logs = await (
    await call(
      '/teacher/run-logs?user=90000001',
      'GET',
      undefined,
      sessions.teacher,
    )
  ).json();
  assert.ok(logs.length >= 5);
  const errLog = logs.find((l) => !l.ok);
  assert.ok(errLog, '应有失败记录');
  assert.ok(errLog.code.includes('int'));
  assert.ok(errLog.topics.split(',').length >= 1);
  assert.ok(errLog.stage === '编译' || errLog.stage === '运行');

  const badInput = logs.find((l) => l.stdin.includes('，'));
  assert.ok(badInput, '中文逗号的错误输入也应入库');
  assert.match(badInput.hints, /中文逗号|对不上/);

  const notTeacher = await call(
    '/teacher/run-logs',
    'GET',
    undefined,
    sessions.a,
  );
  assert.equal(notTeacher.status, 403);
});
