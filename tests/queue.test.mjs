import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const dir = mkdtempSync(join(tmpdir(), 'classroom-queue-'));
const password = 'Queue-Password-123!';
let backend, mock, base;
const sessions = {};

const env = {
  ...process.env,
  DB_PATH: join(dir, 'db.sqlite'),
  HOST: '127.0.0.1',
  OMLX_MODEL: 'TEST-QWEN',
  OMLX_API_KEY: 'TEST-KEY',
  MODEL_TIMEOUT_MS: '5000',
  MAX_CONCURRENT: '1',
  QUEUE_WAIT_MS: '5000',
  QUEUE_MAX: '2',
};

async function account(id) {
  const child = spawn(
    process.execPath,
    ['server/manage.mjs', 'create', id, id, 'student'],
    { env: { ...env, ACCOUNT_PASSWORD: password }, stdio: 'pipe' },
  );
  const [code] = await once(child, 'exit');
  assert.equal(code, 0);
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

async function call(path, data, cookie) {
  return fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Classroom-Request': '1',
      Cookie: cookie,
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}

async function conversation(cookie) {
  const r = await call(
    '/api/conversations',
    { topic: 'for语句', mode: '启发式答疑' },
    cookie,
  );
  return (await r.json()).id;
}

before(async () => {
  mock = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ data: [{ id: 'TEST-QWEN' }] }));
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const slow = JSON.parse(body).messages.at(-1).content === '慢';
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (slow) await new Promise((r) => setTimeout(r, 600));
    res.write(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: '看这里。' } }] }) +
        '\n\n',
    );
    res.write('data: [DONE]\n\n');
    res.end();
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  env.OMLX_BASE_URL = `http://127.0.0.1:${mock.address().port}/v1`;
  for (const id of ['stu_a', 'stu_b', 'stu_c', 'stu_d']) await account(id);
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
  // 登录限流按学号计数（每分钟 3 次），所以整个测试文件里每个账号只登录一次。
  for (const id of ['stu_a', 'stu_b', 'stu_c', 'stu_d'])
    sessions[id] = await login(id);
});

after(async () => {
  if (backend) {
    backend.kill();
    await once(backend, 'exit');
  }
  if (mock) {
    mock.closeAllConnections();
    await new Promise((r) => mock.close(r));
  }
  rmSync(dir, { recursive: true, force: true });
});

test('模型满员时按序排队，学生不用反复重试', async () => {
  const who = ['stu_a', 'stu_b', 'stu_c'];
  const cookies = who.map((id) => sessions[id]);
  const ids = [];
  for (const cookie of cookies) ids.push(await conversation(cookie));

  // 第一个请求占满唯一的模型槽位，后两个进入队列。
  const first = call(
    '/api/chat',
    { conversationId: ids[0], content: '慢' },
    cookies[0],
  );
  await new Promise((r) => setTimeout(r, 150));
  const queued = await Promise.all([
    call(
      '/api/chat',
      { conversationId: ids[1], content: '排队一' },
      cookies[1],
    ),
    call(
      '/api/chat',
      { conversationId: ids[2], content: '排队二' },
      cookies[2],
    ),
  ]);
  assert.equal((await first).status, 200);
  for (const r of queued) assert.equal(r.status, 200);

  const streams = await Promise.all(queued.map((r) => r.text()));
  assert.match(streams[0], /"type":"queue","position":1/);
  assert.match(streams[1], /"type":"queue","position":/);
  const firstText = await (await first).text();
  for (const stream of [firstText, ...streams])
    assert.match(stream, /"type":"done"/);
});

test('队列已满时仍然直接拒绝，不无限堆积', async () => {
  const who = ['stu_a', 'stu_b', 'stu_c', 'stu_d'];
  const cookies = who.map((id) => sessions[id]);
  const ids = [];
  for (const cookie of cookies) ids.push(await conversation(cookie));

  const first = call(
    '/api/chat',
    { conversationId: ids[0], content: '慢' },
    cookies[0],
  );
  await new Promise((r) => setTimeout(r, 150));
  const inQueue = [
    await call(
      '/api/chat',
      { conversationId: ids[1], content: '排队一' },
      cookies[1],
    ),
    await call(
      '/api/chat',
      { conversationId: ids[2], content: '排队二' },
      cookies[2],
    ),
  ];
  const overflow = await call(
    '/api/chat',
    { conversationId: ids[3], content: '排队三' },
    cookies[3],
  );
  assert.equal((await first).status, 200);
  for (const r of inQueue) assert.equal(r.status, 200);
  assert.equal(overflow.status, 429);
  assert.match((await overflow.json()).error, /排队人数已满/);
  await Promise.all([
    first.then((r) => r.text()),
    ...inQueue.map((r) => r.text()),
  ]);
});

test('排队中离开的学生不会卡住队列', async () => {
  const who = ['stu_a', 'stu_b', 'stu_c', 'stu_d'];
  const cookies = who.map((id) => sessions[id]);
  const ids = [];
  for (const cookie of cookies) ids.push(await conversation(cookie));

  const first = call(
    '/api/chat',
    { conversationId: ids[0], content: '慢' },
    cookies[0],
  );
  await new Promise((r) => setTimeout(r, 150));
  const holder = call(
    '/api/chat',
    { conversationId: ids[1], content: '排队后离开' },
    cookies[1],
  );
  const waiting = await call(
    '/api/chat',
    { conversationId: ids[2], content: '排队二' },
    cookies[2],
  );
  assert.equal(
    (
      await call(
        '/api/chat',
        { conversationId: ids[3], content: '溢出' },
        cookies[3],
      )
    ).status,
    429,
  );

  const reader = (await holder).body.getReader();
  assert.match(
    new TextDecoder().decode((await reader.read()).value),
    /"type":"queue"/,
  );
  await reader.cancel();

  // 离开的人应该被从队列里移除，后来者就能排上。
  let accepted = null;
  for (let i = 0; i < 20 && !accepted; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const again = await call(
      '/api/chat',
      { conversationId: ids[3], content: '后来者' },
      cookies[3],
    );
    if (again.status === 200) accepted = again;
    else if (again.status !== 429) assert.fail('意外状态 ' + again.status);
  }
  assert.ok(accepted, '离开者未在预期时间内出队列');

  const texts = await Promise.all([
    first.then((r) => r.text()),
    waiting.text(),
    accepted.text(),
  ]);
  for (const t of texts) assert.match(t, /"type":"done"/);
});
