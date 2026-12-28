import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  levelFor,
  questions,
  topics,
  answerAccepted,
  normalizeAnswer,
} from "../server/questions.mjs";
const dir = mkdtempSync(join(tmpdir(), "classroom-test-"));
let backend,
  mock,
  base,
  cookieA,
  cookieB,
  teacher,
  slow = false,
  broken = false,
  upstreamError = false;
const seen = [];
const password = "Test-Password-123!";
async function call(path, method = "GET", data, cookie, extra = {}) {
  const r = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Connection": "close",
      "X-Classroom-Request": "1",
      ...(cookie ? { Cookie: cookie } : {}),
      ...extra,
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  return r;
}
async function data(...args) {
  const r = await call(...args);
  return [r.status, await r.json()];
}
const env = {
  ...process.env,
  DB_PATH: join(dir, "db.sqlite"),
  HOST: "127.0.0.1",
  OMLX_MODEL: "TEST-QWEN",
  OMLX_API_KEY: "TEST-KEY",
  MODEL_TIMEOUT_MS: "3000",
  MAX_CONCURRENT: "1",
  ARENA_WAIT_MS: "1200",
};
// 直接写入指定段位/星数：用于构造青铜（答题局）与白银（编程题局）场景。
function seedRank(id, stars, tier) {
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { run } = await import('./server/db.mjs');
       run('INSERT INTO arena_ranks(user_id,stars,wins,losses,tier,penalty,updated) VALUES(?,?,0,0,?,0,?) ON CONFLICT(user_id) DO UPDATE SET stars=excluded.stars, tier=excluded.tier, penalty=0, updated=excluded.updated',
         process.env.SEED_ID, Number(process.env.SEED_STARS), Number(process.env.SEED_TIER), Date.now());`,
    ],
    {
      env: {
        ...env,
        SEED_ID: id,
        SEED_STARS: String(stars),
        SEED_TIER: String(tier),
      },
      stdio: "pipe",
    },
  );
}
async function account(id, role) {
  const child = spawn(
    process.execPath,
    ["server/manage.mjs", "create", id, id, role],
    { env: { ...env, ACCOUNT_PASSWORD: password }, stdio: "pipe" },
  );
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
}
async function login(id) {
  const r = await call("/api/login", "POST", { id, password });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  return r.headers.get("set-cookie").split(";")[0];
}
let modelRequests = 0;
before(async () => {
  mock = http.createServer(async (req, res) => {
    if (req.headers.authorization !== "Bearer TEST-KEY") {
      res.writeHead(401);
      return res.end();
    }
    if (req.url === "/v1/models") {
      modelRequests++;
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ data: [{ id: "TEST-QWEN" }] }));
    }
    if (req.url === "/v1/chat/completions") {
      let body = "";
      for await (const c of req) body += c;
      const payload = JSON.parse(body);
      seen.push(payload);
      if (upstreamError) {
        res.writeHead(500);
        return res.end("private upstream diagnostics");
      }
      if (payload.stream !== true) {
        // 非流式（成绩 AI 分析等工作台类请求）：直接返回一条固定 completion。
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    "## 总体判断\n数据完整。\n## 进步点\n练习正确率上升。\n## 不足\n排位用例通过率低。\n## 建议\n多练基础题。",
                },
              },
            ],
          }),
        );
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        "data: " +
          JSON.stringify({
            choices: [{ delta: { reasoning_content: "not for student" } }],
          }) +
          "\n\n",
      );
      if (slow) await new Promise((r) => setTimeout(r, 250));
      res.write(
        "data: " +
          JSON.stringify({
            choices: [{ delta: { content: "先检查循环条件。" } }],
          }) +
          "\n\n",
      );
      if (!broken) res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  env.OMLX_BASE_URL = `http://127.0.0.1:${mock.address().port}/v1`;
  await account("student_a", "student");
  await account("student_b", "student");
  await account("teacher", "teacher");
  backend = spawn(process.execPath, ["server/index.mjs"], {
    env: { ...env, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = await new Promise((resolve, reject) => {
    backend.stdout.once("data", (c) => resolve(c.toString()));
    backend.once("error", reject);
    setTimeout(() => reject(Error("startup timeout")), 10000).unref();
  });
  base = output.trim().split(" ").pop(); // server logs actual bound port
  cookieA = await login("student_a");
  cookieB = await login("student_b");
  teacher = await login("teacher");
});
after(async () => {
  if (backend) {
    backend.kill();
    await once(backend, "exit");
  }
  if (mock) {
    mock.closeAllConnections();
    await new Promise((r) => mock.close(r));
  }
  rmSync(dir, { recursive: true, force: true });
});
test("并发模型状态检查共用上游探测，模型列表只对教师可见", async () => {
  const status = async (cookie) => {
    const response = await call("/api/status", "GET", undefined, cookie);
    assert.equal(response.status, 200);
    return response.json();
  };
  const before = modelRequests;
  const [a, b, t] = await Promise.all([status(cookieA), status(cookieB), status(teacher)]);
  assert.equal(modelRequests - before, 1);
  assert.equal(a.connected, true);
  assert.equal(b.models, undefined);
  assert.deepEqual(t.models, ["TEST-QWEN"]);
  await status(cookieA);
  assert.equal(modelRequests - before, 1);
});
test("分层规则与知识点题库完整性", () => {
  assert.equal(levelFor([]), 1);
  assert.equal(levelFor([{ correct: 1 }, { correct: 1 }, { correct: 1 }]), 2);
  assert.equal(
    levelFor([
      { correct: 1 },
      { correct: 1 },
      { correct: 1 },
      { correct: 0 },
      { correct: 0 },
    ]),
    1,
  );
  assert.equal(levelFor(Array.from({ length: 20 }, () => ({ correct: 1 }))), 3);
  assert.equal(questions.length, 91);
  assert.equal(new Set(questions.map(q => q.id)).size, questions.length, "题号必须唯一");
  assert.equal(
    topics.length,
    22,
    "知识点体系应按考纲 22 个知识点排序（当前教学进度到第 4 个）",
  );
  const EARLY = topics.slice(0, 9); // 青铜→黄金：考纲 1–9 号知识点必须三级都有题
  for (const t of topics.filter((t) => questions.some((q) => q.topic === t))) {
    const pool = questions.filter((q) => q.topic === t);
    for (const level of [1, 2, 3]) {
      const lv = pool.filter((q) => q.level === level);
      const min = t === "运算与表达式" ? 8 : EARLY.includes(t) ? 1 : 0;
      assert.ok(lv.length >= min, `${String(t)} 层级 ${level} 题量不足`);
      for (const q of lv) {
        if (q.open) {
          assert.ok(q.code, `${String(q.id)} 程序阅读题缺少代码`);
          assert.ok(
            answerAccepted(q, q.answer),
            `${String(q.id)} 自己的标准答案被判错`,
          );
          for (const alt of q.alt)
            assert.ok(
              answerAccepted(q, alt),
              `${String(q.id)} 等价写法 ${String(alt)} 被判错`,
            );
          assert.ok(
            answerAccepted(q, q.answer.replace(/,/g, "，")),
            `${String(q.id)} 全角逗号写法被判错`,
          );
          assert.ok(!answerAccepted(q, " "), `${String(q.id)} 空答案被判对`);
          // 标准答案带英文字母时大小写不能混判（程序输出 K，写 k 不算对）。
          const flipped = q.answer.replace(/[A-Za-z]/g, (c) =>
            c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(),
          );
          if (flipped !== q.answer)
            assert.ok(
              !answerAccepted(q, flipped),
              `${String(q.id)} 大小写不能混判：${q.answer} vs ${flipped}`,
            );
        } else {
          assert.ok(
            q.options.includes(q.answer),
            `${String(q.id)} 答案不在选项里`,
          );
          assert.equal(new Set(q.options).size, q.options.length, String(q.id));
        }
      }
    }
  }
  assert.ok(questions.filter((q) => q.open).length >= 4, "程序阅读题太少");
  assert.equal(normalizeAnswer(" 1，0，3 "), "1,0,3");
  assert.equal(normalizeAnswer("3.250000。"), "3.250000");
  assert.equal(normalizeAnswer(" k ", true), "k");
  assert.ok(!answerAccepted({ options: [], answer: "K", alt: [] }, "k"));
  assert.ok(answerAccepted({ options: [], answer: "K", alt: ["K。"] }, "K。"));
  // alt 里带字母会让整题走大小写敏感路径，但纯数字写法必须照样判对。
  const mixed = {
    options: [],
    answer: "1,0,3",
    alt: ["k=1,a=0,b=3"],
  };
  assert.ok(answerAccepted(mixed, "1,0,3"));
  assert.ok(answerAccepted(mixed, "k=1,a=0,b=3"));
  assert.ok(!answerAccepted(mixed, "K=1,A=0,B=3"));
  // 选择题走选项精确匹配，大小写写错不判对。
  const mcq = {
    options: ['scanf("%d", &n);'],
    answer: 'scanf("%d", &n);',
    alt: [],
  };
  assert.ok(answerAccepted(mcq, 'scanf("%d", &n);'));
  assert.ok(!answerAccepted(mcq, 'SCANF("%D", &N);'));
});
test("程序阅读题逐题编译实测：标准答案必须能在程序真实输出里找到", () => {
  const cc = ["cc", "gcc", "clang"].find((c) => {
    try {
      execFileSync(c, ["--version"], { stdio: "pipe", timeout: 15000 });
      return true;
    } catch {
      return false;
    }
  });
  if (!cc) return;
  const STDIN = { io3: "3 5\n", expr27: "k\n" };
  const built = mkdtempSync(join(tmpdir(), "classroom-bank-"));
  try {
    for (const q of questions.filter(
      (x) => x.open && /printf|puts/.test(x.code),
    )) {
      const src = join(built, `${q.id}.c`);
      writeFileSync(
        src,
        `#include <stdio.h>\nint main(void){\n${q.code}\nreturn 0;}\n`,
      );
      execFileSync(cc, ["-w", src, "-o", join(built, q.id)], { timeout: 30000 });
      const out = execFileSync(join(built, q.id), [], {
        input: STDIN[q.id] ?? "",
        timeout: 15000,
      }).toString();
      const lines = out
        .replace(/\r/g, "")
        .split("\n")
        .filter((l) => l.trim());
      const candidates = [
        out.trim(),
        ...lines,
        ...lines.flatMap((l) => l.split(/\s+/)),
        ...lines.flatMap((l) => l.match(/-?\d[\d.]*|[@A-Za-z]/g) ?? []),
      ];
      assert.ok(
        candidates.some((c) => answerAccepted(q, c)),
        `${q.id} 标准答案 ${JSON.stringify(q.answer)} 在程序输出 ${JSON.stringify(out)} 里找不到`,
      );
    }
  } finally {
    rmSync(built, { recursive: true, force: true });
  }
});
test("未登录拦截、错误密码、CSRF 与角色保护", async () => {
  assert.equal((await call("/api/conversations")).status, 401);
  assert.equal(
    (await call("/api/login", "POST", { id: "student_a", password: "wrong" }))
      .status,
    401,
  );
  assert.equal(
    (
      await call("/api/conversations", "POST", {}, cookieA, {
        "X-Classroom-Request": "0",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("/api/conversations", "POST", {}, cookieA, {
        Origin: "https://evil.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("/api/teacher/records", "GET", undefined, cookieA)).status,
    403,
  );
  assert.equal(
    (await call("/api/teacher/records", "GET", undefined, teacher)).status,
    200,
  );
});
test("对话流、提示层级、历史保存和账号隔离", async () => {
  const [code, c] = await data(
    "/api/conversations",
    "POST",
    { topic: "for语句", mode: "程序调试" },
    cookieA,
  );
  assert.equal(code, 201);
  assert.equal(
    (await call("/api/conversations/" + c.id, "GET", undefined, cookieB))
      .status,
    404,
  );
  for (let i = 1; i <= 3; i++) {
    const r = await call(
      "/api/chat",
      "POST",
      { conversationId: c.id, content: "循环条件怎么判断？" },
      cookieA,
    );
    assert.equal(r.status, 200);
    const stream = await r.text();
    assert.match(stream, /先检查循环条件/);
    assert.match(stream, /"type":"done"/);
    assert.doesNotMatch(stream, /not for student/);
    assert.match(seen.at(-1).messages[0].content, new RegExp(`提示层级${i}`));
    assert.equal(seen.at(-1).model, "TEST-QWEN");
  }
  const [, history] = await data(
    "/api/conversations/" + c.id,
    "GET",
    undefined,
    cookieA,
  );
  assert.equal(history.length, 6);
  assert.equal(
    (
      await call(
        "/api/chat",
        "POST",
        { conversationId: c.id, content: "read" },
        cookieB,
      )
    ).status,
    404,
  );
  const [, others] = await data(
    "/api/conversations",
    "GET",
    undefined,
    cookieB,
  );
  assert.equal(others.length, 0);
});
test("模型错误和流中断不保存半轮对话，错误不泄露上游内容", async () => {
  const [, c] = await data(
    "/api/conversations",
    "POST",
    { topic: "一维数组", mode: "启发式答疑" },
    cookieA,
  );
  upstreamError = true;
  let r = await call(
    "/api/chat",
    "POST",
    { conversationId: c.id, content: "测试接口错误" },
    cookieA,
  );
  assert.equal(r.status, 502);
  assert.doesNotMatch(await r.text(), /private upstream/);
  upstreamError = false;
  broken = true;
  r = await call(
    "/api/chat",
    "POST",
    { conversationId: c.id, content: "测试流中断" },
    cookieA,
  );
  assert.match(await r.text(), /"type":"error"/);
  broken = false;
  const [, history] = await data(
    "/api/conversations/" + c.id,
    "GET",
    undefined,
    cookieA,
  );
  assert.equal(history.length, 0);
});
test("并发限制及同一账号防重复提交", async () => {
  const [, a] = await data(
    "/api/conversations",
    "POST",
    { topic: "函数定义", mode: "启发式答疑" },
    cookieA,
  );
  const [, b] = await data(
    "/api/conversations",
    "POST",
    { topic: "函数定义", mode: "启发式答疑" },
    cookieB,
  );
  slow = true;
  const first = await call(
    "/api/chat",
    "POST",
    { conversationId: a.id, content: "解释形参" },
    cookieA,
  );
  assert.equal(
    (
      await call(
        "/api/chat",
        "POST",
        { conversationId: a.id, content: "重复" },
        cookieA,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await call(
        "/api/chat",
        "POST",
        { conversationId: b.id, content: "另一个学生" },
        cookieB,
      )
    ).status,
    429,
  );
  await first.text();
  slow = false;
});
test("客观判题、禁止重放、错题隔离及教师统计", async () => {
  const [, q] = await data(
    "/api/practice?topic=" + encodeURIComponent("for语句"),
    "GET",
    undefined,
    cookieB,
  );
  assert.equal(q.level, 1);
  assert.equal(q.answer, undefined);
  assert.equal(q.explanation, undefined);
  const [status, r] = await data(
    "/api/practice",
    "POST",
    { ticket: q.ticket, answer: "2" },
    cookieB,
  );
  assert.equal(status, 200);
  assert.equal(r.correct, false);
  assert.equal(
    (
      await call(
        "/api/practice",
        "POST",
        { ticket: q.ticket, answer: "3" },
        cookieB,
      )
    ).status,
    409,
  );
  const [, notes] = await data("/api/mistakes", "GET", undefined, cookieB);
  assert.equal(notes.length, 1);
  await call(
    "/api/mistakes/" + notes[0].id,
    "PATCH",
    { resolved: true },
    cookieA,
  );
  assert.equal(
    (await data("/api/mistakes", "GET", undefined, cookieB))[1][0].resolved,
    0,
  );
  await call(
    "/api/mistakes/" + notes[0].id,
    "PATCH",
    { resolved: true },
    cookieB,
  );
  assert.equal(
    (await data("/api/mistakes", "GET", undefined, cookieB))[1][0].resolved,
    1,
  );
  const [, report] = await data(
    "/api/teacher/records",
    "GET",
    undefined,
    teacher,
  );
  assert.equal(report.students.find((s) => s.id === "student_b").attempts, 1);
});
test("密码修改撤销所有会话、退出生效", async () => {
  const second = await login("student_b");
  assert.equal(
    (
      await call(
        "/api/password",
        "POST",
        { oldPassword: password, newPassword: "Replacement-Password-456!" },
        cookieB,
      )
    ).status,
    200,
  );
  assert.equal((await call("/api/me", "GET", undefined, cookieB)).status, 401);
  assert.equal((await call("/api/me", "GET", undefined, second)).status, 401);
  assert.equal((await call("/api/logout", "POST", {}, cookieA)).status, 200);
  assert.equal((await call("/api/me", "GET", undefined, cookieA)).status, 401);
});
test("登录限流按学号、不限 IP，静态入口可用", async () => {
  let r;
  for (let i = 0; i < 3; i++)
    r = await call("/api/login", "POST", {
      id: "missing",
      password: "incorrect",
    });
  assert.equal(r.status, 401);
  r = await call("/api/login", "POST", {
    id: "missing",
    password: "incorrect",
  });
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /1 分钟后再试/);
  // 机房里所有学生机共用一个出口 IP：同一 IP 上的其他账号不应被拦。
  r = await call("/api/login", "POST", { id: "teacher", password });
  assert.equal(r.status, 200);
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /C 语言学习室/);
  assert.match(
    page.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
});
test("程序阅读填空题走真实接口：全角逗号等等价写法判对、空答案拒绝", async () => {
  const practice = () =>
    data(
      "/api/practice?topic=" + encodeURIComponent("运算与表达式"),
      "GET",
      undefined,
      teacher,
    );
  // 始终答对会升级，直到命中一道程序阅读题。
  let hit = null;
  for (let i = 0; i < 10 && !hit; i++) {
    const [, q] = await practice();
    const bank = questions.find((x) => x.id === q.id);
    assert.ok(bank, "服务端发了一张不存在的题牌");
    assert.equal(q.open, bank.open, `${String(q.id)} open 标记未随接口下发`);
    if (bank.open) {
      hit = { q, bank };
      break;
    }
    await data(
      "/api/practice",
      "POST",
      { ticket: q.ticket, answer: bank.answer },
      teacher,
    );
  }
  assert.ok(hit, "十次练习里没遇到程序阅读题，题库布局变了");
  const [status, judged] = await data(
    "/api/practice",
    "POST",
    { ticket: hit.q.ticket, answer: hit.bank.answer.replace(/,/g, "，") },
    teacher,
  );
  assert.equal(status, 200);
  assert.equal(
    judged.correct,
    true,
    `${String(hit.bank.id)} 全角逗号写法应判对`,
  );
  // 再拿一道程序阅读题：空答案被拒（ticket 未消耗），错答正常计入并入错题本。
  let second = null;
  for (let i = 0; i < 10 && !second; i++) {
    const [, q] = await practice();
    const bank = questions.find((x) => x.id === q.id);
    if (bank.open) {
      second = { q, bank };
      break;
    }
    await data(
      "/api/practice",
      "POST",
      { ticket: q.ticket, answer: bank.answer },
      teacher,
    );
  }
  assert.ok(second, "没有第二道程序阅读题可测");
  assert.equal(
    (
      await call(
        "/api/practice",
        "POST",
        { ticket: second.q.ticket, answer: "  " },
        teacher,
      )
    ).status,
    400,
  );
  const [, wrong] = await data(
    "/api/practice",
    "POST",
    { ticket: second.q.ticket, answer: "9,9,9" },
    teacher,
  );
  assert.equal(wrong.correct, false);
  const [, notes] = await data("/api/mistakes", "GET", undefined, teacher);
  const note = notes.find((n) => n.note.includes(second.bank.text));
  assert.ok(note, "程序阅读题错答没有进错题本");
  assert.match(note.note, /参考答案/);
});

test("排位赛：人机 AI 降级题库、判题通过加星、真人匹配比例判胜负、段位榜", async () => {
  upstreamError = true; // AI 出题不可用 → 必须自动退回内置题库
  cookieA = await login("student_a"); // 早先用例退出过登录；student_b 密码已被改为 Replacement-Password-456!
  {
    const r = await call("/api/login", "POST", {
      id: "student_b",
      password: "Replacement-Password-456!",
    });
    assert.equal(r.status, 200);
    cookieB = r.headers.get("set-cookie").split(";")[0];
  }
  // 青铜低星对局现在默认抽答题包（选择题/填空题）；本用例测编程题流程，先把两人预置到白银。
  seedRank("student_a", 5, 1);
  seedRank("student_b", 5, 1);
  const [joinStatus, first] = await data(
    "/api/arena/join",
    "POST",
    {},
    cookieA,
  );
  assert.equal(joinStatus, 200);
  assert.equal(first.match.status, "wait");
  assert.ok(first.match.aiLeft !== null && first.match.aiLeft >= 0);
  assert.ok(first.match.deadline > Date.now());
  assert.ok(
    typeof first.match.secondsLeft === "number" &&
      first.match.secondsLeft > 500 &&
      first.match.secondsLeft <= 600,
    "服务端应下发剩余秒数（默认 10 分钟局）",
  );
  assert.ok(first.match.question.description);
  assert.ok(first.rank.tier, "段位信息缺失");
  // 同一时刻只有他一人排队 → 超时后自动变成同段位 AI 对手
  await new Promise((r) => setTimeout(r, 2500));
  const [, solo] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(solo.match.status, "play");
  assert.equal(solo.match.ai, true);
  assert.match(solo.match.opponent.name, /^AI对手/);
  const [, bankView] = await data(
    "/api/teacher/arena",
    "GET",
    undefined,
    teacher,
  );
  assert.equal(
    bankView.questions.find((q) => q.id === solo.match.question.id).source,
    "bank",
    "AI 不可用时没有退回题库",
  );
  const [, lost] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: solo.match.id, code: "int main(){return 0;}" },
    cookieA,
  );
  assert.equal(lost.match.judge.stage, "运行");
  assert.ok(lost.match.judge.passed < lost.match.judge.total);
  assert.equal(lost.match.result.win, false);
  assert.equal(lost.rank.losses, first.rank.losses + 1);
  assert.ok(lost.rank.stars >= first.rank.stars, "输了不应扣星");
  // 第二次：直接提交题库参考答案 → 判胜 +1 星
  const [, again] = await data("/api/arena/join", "POST", {}, cookieA);
  await new Promise((r) => setTimeout(r, 1600));
  const [, second] = await data("/api/arena/status", "GET", undefined, cookieA);
  // 参考答案直接取自题目存档（题库扩充后不必再维护一张写死的映射表）。
  const [, soloArch] = await data(
    "/api/teacher/arena",
    "GET",
    undefined,
    teacher,
  );
  const answerCode = soloArch.questions.find(
    (q) => q.id === second.match.question.id,
  )?.answer;
  assert.ok(answerCode, `题目没有参考答案：${second.match.question.title}`);
  const [, won] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: second.match.id, code: answerCode },
    cookieA,
  );
  assert.equal(won.match.judge.passed, won.match.judge.total);
  assert.equal(won.match.result.win, true);
  assert.ok(won.rank.wins >= 1);
  const [, secondView] = await data(
    "/api/teacher/arena",
    "GET",
    undefined,
    teacher,
  );
  assert.ok(
    secondView.answers.some((a) => a.code === answerCode),
    "学生答案没有存档",
  );
  assert.ok(
    secondView.matches.some(
      (m) => m.id === second.match.id && m.status === "over",
    ),
    "对局没有收尾",
  );
  // 真人匹配：B 先入池，A 入池时应与 B 配成同一场
  const [, bJoin] = await data("/api/arena/join", "POST", {}, cookieB);
  const [, aJoin] = await data("/api/arena/join", "POST", {}, cookieA);
  assert.equal(aJoin.match.status, "play");
  assert.equal(aJoin.match.ai, false);
  assert.equal(aJoin.match.id, bJoin.match.id);
  assert.equal(aJoin.match.question.id, bJoin.match.question.id);
  const [, arch] = await data("/api/teacher/arena", "GET", undefined, teacher);
  const humanAnswer = arch.questions.find(
    (q) => q.id === aJoin.match.question.id,
  ).answer;
  const [, bWrong] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: aJoin.match.id, code: "int main(){return 0;}" },
    cookieB,
  );
  assert.ok(!bWrong.match.result.win, "一方未提交时不应先判定胜负");
  assert.ok(bWrong.match.result.pending, "应先处于等待对手提交的状态");
  const [, aRight] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: aJoin.match.id, code: humanAnswer },
    cookieA,
  );
  assert.equal(aRight.match.result.win, true);
  assert.ok(typeof aRight.match.result.myUsed === "number");
  assert.ok(typeof aRight.match.result.opponentUsed === "number");
  // 再来一局：双方都交参考答案 → 比用时，B 先交卷所以 A 这局不胜
  const [, bJoin2] = await data("/api/arena/join", "POST", {}, cookieB);
  const [, aJoin2] = await data("/api/arena/join", "POST", {}, cookieA);
  const [, arch2] = await data("/api/teacher/arena", "GET", undefined, teacher);
  const ans2 = arch2.questions.find(
    (q) => q.id === aJoin2.match.question.id,
  ).answer;
  await data(
    "/api/arena/answer",
    "POST",
    { matchId: aJoin2.match.id, code: ans2 },
    cookieB,
  );
  await new Promise((r) => setTimeout(r, 30));
  const [, aLate] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: aJoin2.match.id, code: ans2 },
    cookieA,
  );
  assert.equal(aLate.match.result.win, false);
  assert.match(aLate.match.result.text, /两人都实现了全部功能.*用时短的获胜/);
  assert.ok(
    (aLate.match.result.opponentUsed ?? 999) <=
      (aLate.match.result.myUsed ?? 0),
    "用时判定应认可先交卷的对手",
  );
  // 排行榜：从高到低，A 至少两胜
  const [, board] = await data("/api/rank", "GET", undefined, cookieA);
  assert.equal(board.class, "26计算机职教高考班");
  const rows = board.rows;
  assert.ok(rows.length >= 2);
  for (let i = 1; i < rows.length; i++)
    assert.ok(rows[i - 1].stars >= rows[i].stars, "排行榜没有按星数从高到低");
  const me = rows.find((r) => r.id === "student_a");
  assert.ok(me.wins >= 2);
  // 新体系：星数不再自动定段，学生从青铜起步；本用例两个测试账号预置白银测编程题局。
  assert.ok(
    rows.every((r) => ["青铜", "白银"].includes(r.tier)),
    "段位应从青铜起步（测试账号预置白银除外）",
  );
  // 排位赛提交也进入“提交代码”，标题带题号
  const [, subs] = await data("/api/submissions", "GET", undefined, teacher);
  assert.ok(
    subs.some((s) => s.title.startsWith("排位赛 · ")),
    "排位赛代码没有写入提交记录",
  );
  upstreamError = false;
});

test("晋级赛：满 10 星才能打，答对两题升段重置 1 星，失败扣 1 星", async () => {
  const seed = (id, stars, tier) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { run } = await import('./server/db.mjs');
         run('INSERT INTO arena_ranks(user_id,stars,wins,losses,tier,penalty,updated) VALUES(?,?,0,0,?,0,?) ON CONFLICT(user_id) DO UPDATE SET stars=excluded.stars, tier=excluded.tier, penalty=0, updated=excluded.updated',
           process.env.SEED_ID, Number(process.env.SEED_STARS), Number(process.env.SEED_TIER), Date.now());`,
      ],
      {
        env: {
          ...env,
          SEED_ID: id,
          SEED_STARS: String(stars),
          SEED_TIER: String(tier),
        },
        stdio: "pipe",
      },
    );
  const readQuestions = (id) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `const { get } = await import('./server/db.mjs');
           process.stdout.write(get('SELECT questions FROM promotions WHERE user_id=? ORDER BY id DESC LIMIT 1', process.env.SEED_ID).questions);`,
        ],
        { env: { ...env, SEED_ID: id }, stdio: ["pipe", "pipe", "pipe"] },
      ).toString(),
    );
  const dumb = "int main(){return 0;}";
  // 星数不够 → 开局被拒。
  seed("student_a", 3, 0);
  const [, st0] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(st0.promotionInfo.canStart, false);
  const [s0, badStart] = await data(
    "/api/arena/promotion/start",
    "POST",
    {},
    cookieA,
  );
  assert.equal(s0, 400);
  assert.match(badStart.error, /星/);
  // 满 10 星 → 青铜只出 2 题，答对 1 题即晋级：升白银、星数重置 1。
  seed("student_a", 10, 0);
  const [, st1] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(st1.promotionInfo.canStart, true);
  const [psStatus, ps] = await data(
    "/api/arena/promotion/start",
    "POST",
    {},
    cookieA,
  );
  assert.equal(psStatus, 200);
  assert.equal(ps.promotion.status, "play");
  assert.equal(ps.promotion.total, 2);
  const qs = readQuestions("student_a");
  assert.equal(qs.length, 2);
  // 晋级赛题目必须全部来自本段位（青铜）知识点：1–4 号。
  const BRONZE_TOPICS = [
    "数据表示与处理",
    "运算与表达式",
    "赋值语句与赋值表达式",
    "数据输入输出",
  ];
  for (const q of qs)
    assert.ok(
      BRONZE_TOPICS.includes(q.topic),
      `晋级赛出现了非本段位题：${q.topic}`,
    );
  // 青铜的晋级线：2 题里对 1 题就算过（只允许错 1 题）。
  assert.equal(ps.promotion.need, 1);
  // 空模板直接提交：不算答错、也不扣星，本题还能再交。
  const [tplStatus, tpl] = await data(
    "/api/arena/promotion/answer",
    "POST",
    {
      promotionId: ps.promotion.id,
      code: "#include <stdio.h>\n\nint main(void) {\n    // 完成这道题\n    return 0;\n}\n",
    },
    cookieA,
  );
  assert.equal(tplStatus, 400);
  assert.match(tpl.error, /还没写/);
  const [, stTpl] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(stTpl.rank.stars, 10, "空模板提交不应扣星");
  const [, r1] = await data(
    "/api/arena/promotion/answer",
    "POST",
    { promotionId: ps.promotion.id, code: dumb },
    cookieA,
  );
  assert.equal(r1.promotion.correct, 0);
  assert.equal(r1.promotion.wrong, 1);
  assert.equal(r1.promotion.status, "play");
  const [, r2] = await data(
    "/api/arena/promotion/answer",
    "POST",
    { promotionId: ps.promotion.id, code: qs[1].answer },
    cookieA,
  );
  assert.equal(r2.promotion.correct, 1);
  assert.equal(r2.promotion.status, "over");
  assert.equal(r2.promotion.promoted, true);
  assert.equal(r2.promotion.newTier, "白银");
  assert.equal(r2.rank.tier, "白银");
  assert.equal(r2.rank.stars, 1);
  // 晋级赛代码也进“提交代码”存档。
  const [, subs] = await data("/api/submissions", "GET", undefined, teacher);
  assert.ok(subs.some((s) => s.title.startsWith("晋级赛 · ")));
  // 晋级赛只用本段位知识点的题：白银（知识点 5–9）目前只有 if 语句题，
  // 不得拿青铜入门题凑数——应直接提示题库不足，星数不动。
  seed("student_a", 10, 1);
  const [psStatus2, ps2] = await data(
    "/api/arena/promotion/start",
    "POST",
    {},
    cookieA,
  );
  assert.equal(psStatus2, 400);
  assert.match(ps2.error, /题库不足/);
  const [, stAfterNoStart] = await data(
    "/api/arena/status",
    "GET",
    undefined,
    cookieA,
  );
  assert.equal(stAfterNoStart.rank.stars, 10, "开局被拒不应扣星");
  // 晋级赛进行中不能开新的排位对局。
  seed("student_b", 10, 0);
  const [, ps3] = await data("/api/arena/promotion/start", "POST", {}, cookieB);
  const [js, jb] = await data("/api/arena/join", "POST", {}, cookieB);
  assert.equal(js, 409);
  assert.match(jb.error, /晋级赛进行中/);
  await data(
    "/api/arena/promotion/answer",
    "POST",
    { promotionId: ps3.promotion.id, code: dumb },
    cookieB,
  );
  const [, r7] = await data(
    "/api/arena/promotion/answer",
    "POST",
    { promotionId: ps3.promotion.id, code: dumb },
    cookieB,
  );
  assert.equal(r7.promotion.status, "over");
  const [, st4] = await data("/api/arena/status", "GET", undefined, cookieB);
  assert.equal(st4.promotionInfo.canStart, false);
  assert.match(st4.promotionInfo.last.result, /晋级失败/);
  // 晋级赛“每次出的题目要不一样”：同一用户攒满星后再开，新题与上一场不重复。
  const firstRound = readQuestions("student_b");
  seed("student_b", 10, 0);
  const [ps5Status, ps5] = await data(
    "/api/arena/promotion/start",
    "POST",
    {},
    cookieB,
  );
  assert.equal(ps5Status, 200);
  const secondRound = readQuestions("student_b");
  assert.equal(secondRound.length, 2);
  const firstTitles = new Set(firstRound.map((q) => q.title));
  for (const q of secondRound)
    assert.ok(
      !firstTitles.has(q.title),
      `晋级赛重复出题：${q.title}`,
    );
  // 结束这场，避免影响后续用例。
  await data(
    "/api/arena/promotion/answer",
    "POST",
    { promotionId: ps5.promotion.id, code: dumb },
    cookieB,
  );
  await data(
    "/api/arena/promotion/answer",
    "POST",
    { promotionId: ps5.promotion.id, code: dumb },
    cookieB,
  );
});

test("段位榜排序：先按段位高在前，同段位再按星数", async () => {
  seedRank("student_a", 18, 0); // 青铜 18 星
  seedRank("student_b", 2, 1); // 白银 2 星
  const [, r] = await data("/api/rank", "GET", undefined, teacher);
  const ia = r.rows.findIndex((x) => x.id === "student_a");
  const ib = r.rows.findIndex((x) => x.id === "student_b");
  assert.ok(ib >= 0 && ia >= 0);
  assert.ok(ib < ia, "白银 2 星应排在青铜 18 星之前");
  assert.ok(
    r.rows[ib].tierIndex > r.rows[ia].tierIndex,
    "段位是首要排序键",
  );
  // 同段位内比星数：把 student_b 降到青铜 1 星，student_a（青铜 18）应在前。
  seedRank("student_b", 1, 0);
  const [, r2] = await data("/api/rank", "GET", undefined, teacher);
  assert.ok(
    r2.rows.findIndex((x) => x.id === "student_a") <
      r2.rows.findIndex((x) => x.id === "student_b"),
  );
});

test("排位赛答题局：青铜低星对局不写代码，3 道选择题或 2 道填空题，全部答对才能赢 AI", async () => {
  seedRank("student_a", 5, 0); // 青铜 → 必须抽答题包
  const [, j] = await data("/api/arena/join", "POST", {}, cookieA);
  assert.equal(j.match.status, "wait");
  const q = j.match.question;
  assert.ok(
    q.kind === "mcq" || q.kind === "blank",
    "青铜对局应随机抽选择题或填空题",
  );
  const n = q.kind === "mcq" ? 3 : 2;
  assert.equal(q.items.length, n, "答题包题数不对");
  if (q.kind === "mcq")
    for (const it of q.items) assert.equal((it.options || []).length, 4);
  await new Promise((r) => setTimeout(r, 2500)); // 等 AI 对手入场
  const [, st] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(st.match.status, "play");
  // 全部答错：AI 局要求全部答对，判负、不扣星。
  const wrong = q.kind === "mcq" ? ["Z", "Z", "Z"] : ["zz", "zz"];
  const [, w] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: j.match.id, answers: wrong },
    cookieA,
  );
  assert.equal(w.match.judge.total, n);
  assert.equal(w.match.judge.passed, 0);
  assert.equal(w.match.result.win, false);
  assert.match(w.match.result.text, /只答对/);
  // 第二局：从库里取本局正确答案提交，全部答对应战胜 AI、+1 星。
  const [, j2] = await data("/api/arena/join", "POST", {}, cookieA);
  const answers = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { get } = await import('./server/db.mjs');
         process.stdout.write(get('SELECT answer FROM arena_questions WHERE id=?', Number(process.env.QID)).answer);`,
      ],
      { env: { ...env, QID: String(j2.match.question.id) }, stdio: "pipe" },
    )
      .toString(),
  );
  assert.equal(answers.length, j2.match.question.items.length);
  await new Promise((r) => setTimeout(r, 2500)); // 等 AI 对手入场
  const [, st2] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(st2.match.status, "play");
  const [, g] = await data(
    "/api/arena/answer",
    "POST",
    { matchId: j2.match.id, answers },
    cookieA,
  );
  assert.equal(g.match.judge.passed, answers.length);
  assert.equal(g.match.result.win, true);
  assert.match(g.match.result.text, /答对全部/);
  assert.ok(g.rank.wins >= 1);
  // 青铜答题包不依赖模型：换一个账号（也预置青铜）在上游模型故障时仍能开局。
  seedRank("student_b", 6, 0);
  upstreamError = true;
  const [j3s, j3] = await data("/api/arena/join", "POST", {}, cookieB);
  assert.equal(j3s, 200, `意外状态 ${j3s}: ${JSON.stringify(j3)}`);
  assert.ok(j3.match.question.items.length > 0);
  await data("/api/arena/leave", "POST", {}, cookieB);
  upstreamError = false;
});

// ---------- 成绩导入用的最小 xlsx 构造（无压缩 zip + sharedStrings） ----------
function crc32(buf) {
  const table = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function zipStore(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  const total = Object.keys(entries).length;
  for (const [name, content] of Object.entries(entries)) {
    const nb = Buffer.from(name, "utf8");
    const cb = Buffer.from(content, "utf8");
    const crc = crc32(cb);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(cb.length, 18);
    lh.writeUInt32LE(cb.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    parts.push(lh, nb, cb);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(cb.length, 20);
    ch.writeUInt32LE(cb.length, 24);
    ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nb);
    offset += lh.length + nb.length + cb.length;
  }
  const data = Buffer.concat(parts);
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(total, 8);
  eocd.writeUInt16LE(total, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(data.length, 16);
  return Buffer.concat([data, cd, eocd]);
}
function makeXlsx(rows) {
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const shared = [];
  const idx = new Map();
  const sheet = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          if (v === "" || v == null) return "";
          const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
          let s = idx.get(v);
          if (s === undefined) {
            s = shared.length;
            idx.set(v, s);
            shared.push(v);
          }
          return `<c r="${ref}" t="s"><v>${s}</v></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  return zipStore({
    "[Content_Types].xml":
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    "_rels/.rels":
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":
      '<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": `<?xml version="1.0"?><sst>${shared
      .map((s) => `<si><t>${esc(s)}</t></si>`)
      .join("")}</sst>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet>${sheet}</worksheet>`,
  });
}

test("排位认输接口验证登录、角色、CSRF及参与者", async () => {
  assert.equal((await call('/api/arena/surrender', 'POST', {matchId:1})).status, 401);
  assert.equal((await call('/api/arena/surrender', 'POST', {matchId:1}, teacher)).status, 403);
  assert.equal((await call('/api/arena/surrender', 'POST', {matchId:1}, cookieA, {Origin:'https://evil.example'})).status, 403);
  // 构造对局使用独立测试库，避免消耗匹配限流额度。
  const id = Number(execFileSync(process.execPath, ['--input-type=module', '-e', `const {run}=await import('./server/db.mjs'); const q=run("INSERT INTO arena_questions(topic,level,title,description,tests,source,created) VALUES('x',1,'x','x','[]','bank',0)"); const m=run("INSERT INTO arena_matches(user_a,user_b,question_id,status,created) VALUES('student_a','student_b',?,'play',?)",q.lastInsertRowid,Date.now()); console.log(m.lastInsertRowid);`], {env, encoding:'utf8'}).trim());
  const [, result] = await data('/api/arena/surrender', 'POST', {matchId:id}, cookieA);
  assert.equal(result.match.status, 'over');
  const [, other] = await data('/api/arena/status?matchId='+id, 'GET', undefined, cookieB);
  assert.equal(other.match.result.win, true);
});
test("放弃晋级赛接口：登录/角色/CSRF，主动结束扣 1 星且不重复扣", async () => {
  assert.equal((await call("/api/arena/promotion/leave", "POST", {})).status, 401);
  assert.equal(
    (await call("/api/arena/promotion/leave", "POST", {}, teacher)).status,
    403,
  );
  assert.equal(
    (
      await call("/api/arena/promotion/leave", "POST", {}, cookieA, {
        Origin: "https://evil.example",
      })
    ).status,
    403,
  );
  seedRank("student_a", 10, 0);
  const [startStatus, start] = await data(
    "/api/arena/promotion/start",
    "POST",
    {},
    cookieA,
  );
  assert.equal(startStatus, 200);
  assert.equal(start.promotion.status, "play");
  assert.ok(
    start.promotion.idleLeft > 0,
    "晋级赛要下发剩余作答时间，页面才能提醒超时自动放弃",
  );
  const [leaveStatus, leave] = await data(
    "/api/arena/promotion/leave",
    "POST",
    {},
    cookieA,
  );
  assert.equal(leaveStatus, 200);
  assert.equal(leave.promotion.status, "over");
  assert.match(leave.promotion.result, /放弃/);
  assert.equal(leave.rank.stars, 9, "放弃按失败同规则扣 1 星");
  const [again] = await data(
    "/api/arena/promotion/leave",
    "POST",
    {},
    cookieA,
  );
  assert.equal(again, 409, "没有进行中的晋级赛时应拒绝，而不是再扣星");
  const [, st] = await data("/api/arena/status", "GET", undefined, cookieA);
  assert.equal(st.rank.stars, 9, "重复放弃不能重复扣星");
  assert.equal(st.promotionInfo.promotion, null, "结束后不该再返回进行中的晋级赛");
});
test("排位赛未结束不再锁死其他页面，退出入口齐全", () => {
  const src = readFileSync(new URL("../app/workspace.tsx", import.meta.url), "utf8");
  assert.ok(!src.includes("lockTabs"), "不能用锁页方式把学生困在排位赛页");
  for (const label of ["取消匹配", "认输", "放弃晋级赛", "回到对局"])
    assert.ok(src.includes(label), `缺少“${label}”按钮`);
  assert.ok(
    /晋级赛超过 20 分钟没有作答会自动按放弃处理/.test(src) ||
      /晋级赛 20 分钟没有作答会自动按放弃处理/.test(src),
    "离开本页时要提醒超时自动放弃规则",
  );
});
test("成绩分析：Excel 导入、进退步与名次对比、AI 单人与全班分析、删除考试", async () => {
  const x1 = makeXlsx([
    ["学号", "姓名", "11月2日月考成绩"],
    ["student_a", "甲同学", "40"],
    ["student_b", "乙同学", "60"],
    ["99999999", "走错班", "55"],
  ]);
  const [s1, imp] = await data(
    "/api/teacher/exams/import",
    "POST",
    { file: x1.toString("base64"), name: "第一次月考.xlsx" },
    teacher,
  );
  assert.equal(s1, 200);
  assert.equal(imp.imported[0].name, "11月2日月考成绩");
  assert.equal(imp.imported[0].count, 2);
  assert.deepEqual(imp.imported[0].unknown, ["99999999"]);
  const x2 = makeXlsx([
    ["学号", "姓名", "11月9日月考成绩"],
    ["student_a", "甲同学", "70"],
    ["student_b", "乙同学", "30"],
  ]);
  const [s2] = await data(
    "/api/teacher/exams/import",
    "POST",
    { file: x2.toString("base64"), name: "第二次月考.xlsx" },
    teacher,
  );
  assert.equal(s2, 200);
  const [s3, tb] = await data("/api/teacher/exams", "GET", undefined, teacher);
  assert.equal(s3, 200);
  assert.equal(tb.exams.length, 2);
  const [e1, e2] = tb.exams;
  const a = tb.rows.find((r) => r.id === "student_a");
  const b = tb.rows.find((r) => r.id === "student_b");
  assert.equal(a.cells[e1.id].score, 40);
  assert.equal(a.cells[e2.id].score, 70);
  assert.equal(a.cells[e2.id].scoreChange, 30, "进步幅度不对");
  assert.ok(a.cells[e2.id].rankChange > 0, "名次应进步");
  assert.equal(a.cells[e1.id].rankChange, null, "首场不该有变化");
  assert.equal(b.cells[e2.id].scoreChange, -30, "退步幅度不对");
  assert.ok(b.cells[e2.id].rankChange < 0, "名次应退步");
  assert.ok(tb.exams[0].avg >= 0 && tb.exams[0].count === 2);
  // AI 单人分析（mock 非流式返回）：结果含画像数据并可复用缓存。
  const [s4, an] = await data(
    "/api/teacher/exams/analyze",
    "POST",
    { userId: "student_a" },
    teacher,
  );
  assert.equal(s4, 200);
  assert.match(an.analysis, /总体判断/);
  assert.equal(an.stats.exams.length, 2);
  assert.ok(
    an.stats.arena !== undefined && an.stats.activity !== undefined,
    "画像应包含平台与活跃数据",
  );
  assert.ok(an.stats.exams[1].classAvg >= 0);
  // 学生与教师都不能调成绩 AI（角色保护）。
  const sA = (await data("/api/teacher/exams/analyze", "POST", { userId: "student_a" }, cookieA))[0];
  assert.equal(sA, 403);
  // 全班分析 + 缓存回读。
  const [s5, clsAi] = await data(
    "/api/teacher/exams/analyze-class",
    "POST",
    {},
    teacher,
  );
  assert.equal(s5, 200);
  assert.match(clsAi.analysis, /总体判断/);
  const [, tb2] = await data("/api/teacher/exams", "GET", undefined, teacher);
  assert.match(tb2.studentAi["student_a"].analysis, /进步点/);
  assert.match(tb2.classAi.analysis, /总体判断/);
  assert.ok(tb2.studentAi["student_a"].stats.arena !== undefined);
  // 不存在的学号 → 404。
  const [s6, miss] = await data(
    "/api/teacher/exams/analyze",
    "POST",
    { userId: "不存在" },
    teacher,
  );
  assert.equal(s6, 404, `应 404，实际 ${s6}: ${JSON.stringify(miss)}`);
  // 删除第二场考试后表恢复一列。
  const [s7] = await data(
    "/api/teacher/exams/remove",
    "POST",
    { id: e2.id },
    teacher,
  );
  assert.equal(s7, 200);
  const [, tb3] = await data("/api/teacher/exams", "GET", undefined, teacher);
  assert.equal(tb3.exams.length, 1);
});

test("管理学生：教师查看学生列表并重置学生密码为 1234567890（撤销旧会话）", async () => {
  await account("student_reset", "student");
  const s1 = await login("student_reset");
  const s2 = await login("student_reset");
  // 未登录和学生账号不能访问管理接口
  assert.equal((await call("/api/teacher/students", "GET")).status, 401);
  assert.equal((await call("/api/teacher/students", "GET", undefined, s1)).status, 403);
  assert.equal(
    (
      await call(
        "/api/teacher/students/reset-password",
        "POST",
        { id: "student_reset" },
        s1,
      )
    ).status,
    403,
  );
  // 缺少 CSRF 头会被拦截
  assert.equal(
    (
      await fetch(base + "/api/teacher/students/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: teacher },
        body: JSON.stringify({ id: "student_reset" }),
      })
    ).status,
    403,
  );
  // 列表仅含学生，不含教师与密码字段，且准确统计活跃会话
  const [listStatus, students] = await data(
    "/api/teacher/students",
    "GET",
    undefined,
    teacher,
  );
  assert.equal(listStatus, 200);
  assert.ok(!students.some((u) => u.id === "teacher"));
  assert.ok(students.every((u) => !("password" in u)));
  const row = students.find((u) => u.id === "student_reset");
  assert.ok(row);
  assert.equal(row.sessions, 2);
  // 不能重置教师账号、非法学号或不存在学号
  assert.equal(
    (
      await call(
        "/api/teacher/students/reset-password",
        "POST",
        { id: "teacher" },
        teacher,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        "/api/teacher/students/reset-password",
        "POST",
        { id: "missing_student" },
        teacher,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        "/api/teacher/students/reset-password",
        "POST",
        { id: "bad id!" },
        teacher,
      )
    ).status,
    400,
  );
  // 连续尝试触发该学号登录限流后，教师重置密码应同步解除冷却，学生可立即用新密码登录
  assert.equal(
    (
      await call("/api/login", "POST", {
        id: "student_reset",
        password: "wrong-password",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await call("/api/login", "POST", {
        id: "student_reset",
        password: "wrong-password",
      })
    ).status,
    429,
  );
  // 执行重置：撤销全部旧会话、解除登录冷却，原密码失效，1234567890 可立即登录
  const [resetStatus, resetBody] = await data(
    "/api/teacher/students/reset-password",
    "POST",
    { id: "student_reset" },
    teacher,
  );
  assert.equal(resetStatus, 200);
  assert.equal(resetBody.ok, true);
  assert.equal(resetBody.id, "student_reset");
  assert.equal(resetBody.revoked, 2);
  assert.equal((await call("/api/me", "GET", undefined, s1)).status, 401);
  assert.equal((await call("/api/me", "GET", undefined, s2)).status, 401);
  const [, afterReset] = await data(
    "/api/teacher/students",
    "GET",
    undefined,
    teacher,
  );
  assert.equal(
    afterReset.find((u) => u.id === "student_reset").sessions,
    0,
  );
  assert.equal(
    (
      await call("/api/login", "POST", {
        id: "student_reset",
        password,
      })
    ).status,
    401,
  );
  const relogin = await call("/api/login", "POST", {
    id: "student_reset",
    password: "1234567890",
  });
  assert.equal(relogin.status, 200);
});
