// 段位排名与排位赛。
// 段位沿用王者荣耀式五档：青铜/白银/铂金/钻石/王者，对应 C 语言考纲知识点区间：
//   青铜=1–4 · 白银=5–9 · 铂金=10–13 · 钻石=14–16 · 王者=17–22。
// 星数不再有 25 星上限，也不自动升段：所有学生都从青铜开始，初始星位按站内使用量折算
// （练习判对、提交代码、对话、错题、在线运行），排位赛胜利再 +1 星，失败不扣星。
// 升段靠晋级赛：当前段位满 10 星才能参加，从当前段位知识点题库随机抽题（青铜 2 题、其余段位 4–9 题），
// 答对（代码全部用例通过）2 题即升一段、星数重置为 1 星；失败扣 1 星。
// 排位赛：AI 优先出题（生成的题必须通过服务端编译验证，否则退回内置编程题库），
// 题目难度不超过“已学知识点”（knowledge 表；为空时默认到“运算与表达式”）。
// 匹配：同时有人在排队时配实力最接近的两人；没人则 20 秒后派同段位 AI 对手。
// 判题：真实编译 + 按测试用例运行比对（数字按 1e-4 容差），题目与学生答案全部入库。
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
import { all, get, run } from "./db.mjs";
import { topics, answerAccepted } from "./questions.mjs";
import { complete, knowledgeState, DEFAULT_COURSE } from "./workbench.mjs";
import { tx, awardArenaWin, awardPromotionWin, rewardFor } from "./codeworld.mjs";

export const TIERS = [
  "青铜",
  "白银",
  "黄金",
  "铂金",
  "钻石",
  "星耀",
  "王者",
  "荣耀",
];
export const TIER_SCOPE = [
  "知识点 1–4：数据表示、运算与表达式、赋值、数据输入输出",
  "知识点 5–6：顺序结构、选择结构与条件判断",
  "知识点 7–9：if 语句、选择结构嵌套、switch 多分支",
  "知识点 10–13：while/do-while、for、循环嵌套、break/continue",
  "知识点 14–16：一维、二维与字符数组",
  "知识点 17–19：函数定义、函数调用、递归",
  "知识点 20–21：变量作用域、文件打开与关闭",
  "知识点 22：文件的读写（综合应用）",
];
// 每档对应的考纲知识点（按教材章节顺序切段），晋级赛就从这些知识点的题库里抽题。
export const TIER_TOPICS = [
  topics.slice(0, 4),
  topics.slice(4, 6),
  topics.slice(6, 9),
  topics.slice(9, 13),
  topics.slice(13, 16),
  topics.slice(16, 19),
  topics.slice(19, 21),
  topics.slice(21, 22),
];
export const MAX_STARS = 25; // 展示参照：星数本身不再封顶，段位内满 10 星可打晋级赛
export const PROMOTION_STARS = 10; // 参加晋级赛所需星数
// 晋级赛题量：青铜只出 2 题（青铜学生大多手写、不上机，难度先降一档），
// 白银→黄金 4 题，黄金→铂金 5 题……以此类推。
export const PROMO_QUESTIONS = TIERS.map((_, i) =>
  i === 0 ? 2 : Math.min(9, 3 + i),
);
// 需要答对多少算晋级：青铜 2题对1（只允许错 1 题），其余约 2/3（白银 4题对3，铂金 6题对4，王者 9题对6）。
export function promoTarget(tier) {
  const i = Math.min(PROMO_QUESTIONS.length - 1, Math.max(0, tier));
  if (i === 0) return 1;
  return Math.max(2, Math.round((PROMO_QUESTIONS[i] * 2) / 3));
}
const CC = process.env.CC || "cc";
const COMPILE_TIMEOUT_MS = Number(process.env.COMPILE_TIMEOUT_MS || 8000);
const RUN_TIMEOUT_MS = Number(process.env.RUN_TIMEOUT_MS || 3000);
const WAIT_MS = Number(process.env.ARENA_WAIT_MS || 20000);
const PAIR_WINDOW_MS = 5 * 60000;
// 一局排位赛的时限（从拿到题起算，默认 10 分钟，可用 ARENA_MATCH_MS 调）；
// 到时未收尾的自动按已提交的判定结算，前端按这个时间显倒计时。
const FINALIZE_AFTER_MS = Number(process.env.ARENA_MATCH_MS || 10 * 60000);
// 晋级赛不能因为学生中途离开就一直开着：超过这么久没作答就自动按放弃处理（扣 1 星）。
const PROMO_IDLE_MS = Number(process.env.ARENA_PROMO_IDLE_MS || 20 * 60000);

function bad(status, message) {
  return Object.assign(Error(message), { status });
}
export function tierInfo(tier) {
  const i = Math.min(TIERS.length - 1, Math.max(0, tier));
  return {
    tier: TIERS[i],
    tierIndex: i,
    top: i === TIERS.length - 1,
    scope: TIER_SCOPE[i],
  };
}

// ---------- 编译运行（判题管线，独立于 index.mjs） ----------

function exec(cmd, args, { cwd, input = "", timeout = 5000 }) {
  return new Promise((done) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      return done({ exit: -1, stdout: "", stderr: e.message, timedOut: false });
    }
    let stdout = "",
      stderr = "",
      timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout);
    child.stdout.on("data", (d) => {
      if (stdout.length < 20000) stdout += d;
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < 4000) stderr += d;
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("error", (e) => {
      clearTimeout(timer);
      done({ exit: -1, stdout: "", stderr: e.message, timedOut: false });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      done({ exit: signal ? -1 : code, stdout, stderr, timedOut });
    });
  });
}
function normalizeLine(line) {
  return line.replace(/\s+$/, "").trim();
}
function lineAccepted(a, b) {
  const at = a.split(/\s+/).filter(Boolean),
    bt = b.split(/\s+/).filter(Boolean);
  if (at.length !== bt.length) return false;
  return at.every((token, i) => {
    const x = Number(token),
      y = Number(bt[i]);
    if (Number.isFinite(x) && Number.isFinite(y)) return Math.abs(x - y) < 1e-4;
    return token === bt[i];
  });
}
function outputAccepted(actual, expected) {
  const a = actual.split("\n").map(normalizeLine).filter(Boolean),
    b = expected.split("\n").map(normalizeLine).filter(Boolean);
  return (
    a.length === b.length && a.every((line, i) => lineAccepted(line, b[i]))
  );
}
export async function judge(question, code) {
  const tests = JSON.parse(question.tests);
  const dir = await mkdtemp(pathJoin(tmpdir(), "classroom-arena-"));
  try {
    await writeFile(pathJoin(dir, "main.c"), code);
    const compiled = await exec(
      CC,
      ["-std=c11", "-Wall", "main.c", "-o", "prog", "-lm"],
      { cwd: dir, timeout: COMPILE_TIMEOUT_MS },
    );
    if (compiled.exit !== 0)
      return {
        passed: 0,
        total: tests.length,
        stage: "编译",
        message:
          `代码没有通过编译：${(compiled.stderr || "编译失败").split("\n").slice(0, 4).join(" ")}`.slice(
            0,
            900,
          ),
        detail: tests.map((t) => ({ in: t.in, out: t.out, ok: false })),
      };
    let passed = 0;
    const detail = [];
    for (const t of tests) {
      const ran = await exec("./prog", [], {
        cwd: dir,
        input: t.in,
        timeout: RUN_TIMEOUT_MS,
      });
      const ok =
        ran.exit === 0 && !ran.timedOut && outputAccepted(ran.stdout, t.out);
      if (ok) passed++;
      detail.push({
        in: t.in,
        out: t.out,
        ok,
        actual: normalizeOut(ran.stdout),
        note: ran.timedOut
          ? "程序超时或被卡住（可能在等输入）"
          : ran.exit !== 0
            ? `程序异常退出（退出码 ${ran.exit}）`
            : ok
              ? ""
              : "输出与期望不一致",
      });
    }
    return {
      passed,
      total: tests.length,
      stage: "运行",
      message:
        passed === tests.length
          ? "所有测试用例都通过。"
          : `通过 ${passed}/${tests.length} 个测试用例。`,
      detail,
    };
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
function normalizeOut(s) {
  return s
    .split("\n")
    .map(normalizeLine)
    .filter(Boolean)
    .join("\n")
    .slice(0, 600);
}

// ---------- 星位与排行榜 ----------

function countOf(sql, ...args) {
  return get(sql, ...args)?.n || 0;
}
function baselineStars(userId) {
  const practice = Math.min(
    40,
    countOf(
      "SELECT COALESCE(SUM(level),0) n FROM attempts WHERE user_id=? AND correct=1",
      userId,
    ),
  );
  const points =
    practice +
    Math.min(
      24,
      countOf("SELECT COUNT(*) n FROM submissions WHERE user_id=?", userId) * 2,
    ) +
    Math.min(
      12,
      countOf("SELECT COUNT(*) n FROM conversations WHERE user_id=?", userId) *
        2,
    ) +
    Math.min(
      8,
      countOf("SELECT COUNT(*) n FROM mistakes WHERE user_id=?", userId) * 2,
    ) +
    Math.min(
      8,
      countOf(
        "SELECT COUNT(*) n FROM run_logs WHERE user_id=? AND ok=1",
        userId,
      ),
    ) +
    Math.min(
      20,
      countOf("SELECT wins n FROM arena_ranks WHERE user_id=?", userId) * 4,
    );
  // 不再封顶 25 星：星数只是晋级的门票，升段由晋级赛决定。
  return 1 + Math.floor(points / 5);
}
function rankRow(user) {
  let s = get(
    "SELECT stars, wins, losses, tier, penalty FROM arena_ranks WHERE user_id=?",
    user.id,
  );
  if (!s) {
    const stars = baselineStars(user.id);
    run(
      "INSERT INTO arena_ranks(user_id,stars,wins,losses,tier,penalty,updated) VALUES(?,?,0,0,0,0,?)",
      user.id,
      stars,
      Date.now(),
    );
    return { stars, wins: 0, losses: 0, tier: 0 };
  }
  // 青铜段：学习行为折算出的初始星位是地板（晋级赛失败一次，地板降 1 星）；
  // 升到更高段位后星数只由排位赛胜利累加，不再被初始星位顶回去。
  if (s.tier === 0) {
    const floor = Math.max(1, baselineStars(user.id) - s.penalty);
    if (floor > s.stars) {
      run(
        "UPDATE arena_ranks SET stars=?, updated=? WHERE user_id=?",
        floor,
        Date.now(),
        user.id,
      );
      s.stars = floor;
    }
  }
  return { stars: s.stars, wins: s.wins, losses: s.losses, tier: s.tier };
}
export function summary(user) {
  const row = rankRow(user);
  return { ...row, ...tierInfo(row.tier) };
}
export function ranking(cls) {
  const students = cls
    ? all(
        "SELECT id,name,class FROM users WHERE role='student' AND class=? ORDER BY id",
        cls,
      )
    : all("SELECT id,name,class FROM users WHERE role='student' ORDER BY id");
  const rows = students.map((s) => {
    const r = rankRow(s);
    return {
      id: s.id,
      name: s.name,
      class: s.class,
      ...r,
      ...tierInfo(r.tier),
    };
  });
  rows.sort(
    (a, b) =>
      // 注意：上面 spread 后 `tier` 已被 tierInfo 覆盖成段位中文名，
      // 字符串相减得 NaN——段位必须用 tierIndex 排。
      b.tierIndex - a.tierIndex ||
      b.stars - a.stars ||
      b.wins - a.wins ||
      a.name.localeCompare(b.name, "zh"),
  );
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

// ---------- 题目：已学知识点范围、AI 出题 + 题库兜底 ----------

export function learnedTopics(cls, course) {
  const learned = knowledgeState(cls, course)
    .filter((i) => i.learned)
    .map((i) => i.topic);
  return learned.length ? learned : topics.slice(0, 4);
}
const BANK = [
  // —— 1～2 星入门题：2026-11-02 课堂实测原题库偏难（168 次提交仅 5 次全过），
  // 原题全部定位为 3 星，下面补充真正能从零写出来的 1～2 星题。——
  {
    topic: "数据输入输出",
    level: 1,
    title: "Hello, World!",
    description:
      "这道题不需要输入。程序输出 Hello, World!（注意逗号、感叹号和大写字母，单独一行）。",
    tests: [
      { in: "", out: "Hello, World!" },
      { in: "", out: "Hello, World!" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){printf("Hello, World!\\n");return 0;}',
  },
  {
    topic: "数据输入输出",
    level: 1,
    title: "输出这个整数",
    description: "从键盘读入一个 int 整数，把它原样输出（单独一行）。",
    tests: [
      { in: "42", out: "42" },
      { in: "-7", out: "-7" },
      { in: "0", out: "0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int n;scanf("%d",&n);printf("%d\\n",n);return 0;}',
  },
  {
    topic: "数据输入输出",
    level: 2,
    title: "两个数倒着输出",
    description:
      "从键盘读入两个 int 整数（一行，空格分隔），把它们交换位置后输出（一行，中间一个空格）。",
    tests: [
      { in: "3 5", out: "5 3" },
      { in: "-2 9", out: "9 -2" },
      { in: "0 100", out: "100 0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%d %d\\n",b,a);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 1,
    title: "这个数的 2 倍",
    description: "从键盘读入一个 int 整数，输出它的 2 倍（单独一行整数）。",
    tests: [
      { in: "9", out: "18" },
      { in: "-4", out: "-8" },
      { in: "0", out: "0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int n;scanf("%d",&n);printf("%d\\n",2*n);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 1,
    title: "三个整数求和",
    description:
      "从键盘读入三个 int 整数（一行，空格分隔），输出它们的和（单独一行整数）。",
    tests: [
      { in: "1 2 3", out: "6" },
      { in: "-1 -2 -3", out: "-6" },
      { in: "10 20 -30", out: "0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b,c;scanf("%d %d %d",&a,&b,&c);printf("%d\\n",a+b+c);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 2,
    title: "秒换算成分钟",
    description:
      "从键盘读入一个 int 秒数，一行输出换算结果：分钟数和剩余的秒数，中间一个空格（例如 125 秒输出 2 5）。",
    tests: [
      { in: "125", out: "2 5" },
      { in: "60", out: "1 0" },
      { in: "0", out: "0 0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int s;scanf("%d",&s);printf("%d %d\\n",s/60,s%60);return 0;}',
  },
  {
    topic: "数据表示与处理",
    level: 1,
    title: "字符的 ASCII 码",
    description:
      "从键盘读入一个字符（字母或数字都行），输出它的 ASCII 码值（单独一行整数）。",
    tests: [
      { in: "A", out: "65" },
      { in: "a", out: "97" },
      { in: "0", out: "48" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){char c;scanf(" %c",&c);printf("%d\\n",c);return 0;}',
  },
  {
    topic: "数据表示与处理",
    level: 2,
    title: "字母表里的下一个字母",
    description:
      "从键盘读入一个大写字母（A～Y），输出字母表里紧跟着它的下一个字母（单独一行，别多输出别的东西）。",
    tests: [
      { in: "A", out: "B" },
      { in: "F", out: "G" },
      { in: "Y", out: "Z" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){char c;scanf(" %c",&c);printf("%c\\n",c+1);return 0;}',
  },
  {
    topic: "赋值语句与赋值表达式",
    level: 1,
    title: "先加 7 再输出",
    description:
      "从键盘读入一个 int 整数存入 x，执行 x+=7 之后输出 x 的值（单独一行整数）。",
    tests: [
      { in: "5", out: "12" },
      { in: "-7", out: "0" },
      { in: "0", out: "7" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int x;scanf("%d",&x);x+=7;printf("%d\\n",x);return 0;}',
  },
  {
    topic: "赋值语句与赋值表达式",
    level: 2,
    title: "用中间变量交换两个数",
    description:
      "从键盘读入两个 int 整数 a、b（一行，空格分隔），借助中间变量 t 交换它们的值，然后按 a、b 的顺序输出，每个数单独一行。",
    tests: [
      { in: "3 5", out: "5\n3" },
      { in: "-2 9", out: "9\n-2" },
      { in: "7 0", out: "0\n7" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b,t;scanf("%d %d",&a,&b);t=a;a=b;b=t;printf("%d\\n%d\\n",a,b);return 0;}',
  },

  {
    topic: "数据输入输出",
    level: 3,
    title: "两数之和",
    description:
      "从键盘读入两个 int 整数（一行，中间一个空格），输出它们的和（单独一行整数）。",
    tests: [
      { in: "3 5", out: "8" },
      { in: "-7 12", out: "5" },
      { in: "0 0", out: "0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%d\\n",a+b);return 0;}',
  },
  {
    topic: "数据输入输出",
    level: 3,
    title: "长方形面积",
    description:
      "从键盘读入长方形的长和宽（一行两个 int，空格分隔），输出面积（单独一行整数）。",
    tests: [
      { in: "3 4", out: "12" },
      { in: "10 2", out: "20" },
      { in: "7 0", out: "0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%d\\n",a*b);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 3,
    title: "整商与余数",
    description:
      "从键盘读入两个正整数 a、b（一行，空格分隔），一行输出 a/b 的整商和 a%b 的余数，中间一个空格。",
    tests: [
      { in: "26 8", out: "3 2" },
      { in: "20 7", out: "2 6" },
      { in: "9 3", out: "3 0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%d %d\\n",a/b,a%b);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 3,
    title: "除以 8 的浮点结果",
    description:
      "从键盘读入一个 int 整数 n，输出 n/8.0 的值（用默认 %f 格式，单独一行；判对按数值容差）。",
    tests: [
      { in: "26", out: "3.250000" },
      { in: "8", out: "1.000000" },
      { in: "0", out: "0.000000" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int n;scanf("%d",&n);printf("%f\\n",n/8.0);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 3,
    title: "秒数换算",
    description:
      "从键盘读入总秒数 t（int），一行按顺序输出 时、分、秒 三个整数，中间空格分隔（用 / 和 % 表达式完成）。",
    tests: [
      { in: "3671", out: "1 1 11" },
      { in: "0", out: "0 0 0" },
      { in: "61", out: "0 1 1" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int t;scanf("%d",&t);printf("%d %d %d\\n",t/3600,t%3600/60,t%60);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 3,
    title: "小写字母转大写",
    description:
      "从键盘读入一个小写字母（char），输出它的大写形式（单独一行；用字符参与算术的知识点完成，例如减 32）。",
    tests: [
      { in: "k", out: "K" },
      { in: "a", out: "A" },
      { in: "z", out: "Z" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){char c;scanf("%c",&c);printf("%c\\n",c-32);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 3,
    title: "三个数取最大（条件表达式）",
    description:
      "从键盘读入三个 int（一行，空格分隔），输出最大值（单独一行）。只能用条件表达式 ? : 或关系表达式，不用 if。",
    tests: [
      { in: "1 5 3", out: "5" },
      { in: "9 2 9", out: "9" },
      { in: "-4 -1 -9", out: "-1" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b,c,m;scanf("%d %d %d",&a,&b,&c);m=(a>b?a:b)>c?(a>b?a:b):c;printf("%d\\n",m);return 0;}',
  },
  {
    topic: "运算与表达式",
    level: 3,
    title: "四则运算一行输出",
    description:
      "从键盘读入两个 int a、b（一行，空格分隔，b 不为 0），一行依次输出 a+b、a-b、a*b、a/b（整商），空格分隔。",
    tests: [
      { in: "9 4", out: "13 5 36 2" },
      { in: "10 5", out: "15 5 50 2" },
      { in: "-3 2", out: "-1 -5 -6 -1" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%d %d %d %d\\n",a+b,a-b,a*b,a/b);return 0;}',
  },
  {
    topic: "数据表示与处理",
    level: 3,
    title: "十进制转大写十六进制",
    description:
      "从键盘读入一个非负 int 整数，用 %X 输出它的大写十六进制形式（单独一行，不带 0x 前缀）。",
    tests: [
      { in: "255", out: "FF" },
      { in: "16", out: "10" },
      { in: "0", out: "0" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int n;scanf("%d",&n);printf("%X\\n",n);return 0;}',
  },
  {
    topic: "数据表示与处理",
    level: 3,
    title: "字符的 ASCII 码",
    description:
      "从键盘读入一个可见字符（单个字母或数字），输出它的 ASCII 码十进制值（单独一行整数）。",
    tests: [
      { in: "A", out: "65" },
      { in: "a", out: "97" },
      { in: "0", out: "48" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){char c;scanf("%c",&c);printf("%d\\n",c);return 0;}',
  },
  {
    topic: "数据表示与处理",
    level: 3,
    title: "十进制转八进制",
    description:
      "从键盘读入一个非负 int 整数，用 %o 输出它的八进制形式（单独一行，不带前导 0；输入为 0 时输出 0）。",
    tests: [
      { in: "8", out: "10" },
      { in: "64", out: "100" },
      { in: "7", out: "7" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){unsigned n;scanf("%u",&n);printf("%o\\n",n);return 0;}',
  },
  {
    topic: "赋值语句与赋值表达式",
    level: 3,
    title: "复合赋值计算",
    description:
      "读入一个 int x；接着执行 x *= 3; 再执行 x -= 10;，输出最终 x 的值（单独一行整数）。",
    tests: [
      { in: "5", out: "5" },
      { in: "10", out: "20" },
      { in: "0", out: "-10" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int x;scanf("%d",&x);x*=3;x-=10;printf("%d\\n",x);return 0;}',
  },
  {
    topic: "赋值语句与赋值表达式",
    level: 3,
    title: "赋值表达式 a+=b-c",
    description:
      "读入三个 int a b c（一行、空格分隔）；执行 a += b - c; 后输出 a 的值（单独一行整数）。",
    tests: [
      { in: "5 3 1", out: "7" },
      { in: "0 10 4", out: "6" },
      { in: "-2 2 5", out: "-5" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int a,b,c;scanf("%d %d %d",&a,&b,&c);a+=b-c;printf("%d\\n",a);return 0;}',
  },
  {
    topic: "if语句",
    level: 3,
    title: "奇偶判断",
    description: "读入一个 int，是偶数输出 even，是奇数输出 odd（单独一行）。",
    tests: [
      { in: "6", out: "even" },
      { in: "7", out: "odd" },
      { in: "-3", out: "odd" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int n;scanf("%d",&n);if(n%2==0)printf("even\\n");else printf("odd\\n");return 0;}',
  },
  {
    topic: "for语句",
    level: 3,
    title: "累加 1 到 n",
    description: "读入一个 int n（1≤n≤100），输出 1+2+…+n 的值（单独一行）。",
    tests: [
      { in: "4", out: "10" },
      { in: "1", out: "1" },
      { in: "100", out: "5050" },
    ],
    answer:
      '#include <stdio.h>\nint main(void){int n,s=0,i;scanf("%d",&n);for(i=1;i<=n;i++)s+=i;printf("%d\\n",s);return 0;}',
  },
];
function bankQuestion(learned) {
  const pool = BANK.filter((t) => learned.includes(t.topic));
  const use = pool.length ? pool : BANK.slice(0, 3);
  return use[Math.floor(Math.random() * use.length)];
}
// 已学范围内有题库题就直接用（毫秒级）；只有范围外没题才去调模型出题。
// 否则 60 人同时匹配会把本机模型队列堵死，join 一次要等 40 秒。
// 低星段位（青铜）答题局：每次对战不是写代码，而是 3 道选择题或 2 道填空题。
// 题目都只覆盖已学前 4 个知识点，难度 1～2 星。
const QUIZ_MCQ = [
  { topic: "数据表示与处理", level: 1, q: "下面哪个是 C 语言合法的标识符（变量名）？", options: ["2a", "a_b", "int", "a-b"], answer: "B", tip: "标识符由字母、数字、下划线组成，不能以数字开头，也不能是关键字。" },
  { topic: "数据表示与处理", level: 1, q: "在 C 语言中，存放一个字符用的数据类型是？", options: ["int", "char", "float", "double"], answer: "B", tip: "char 类型占 1 个字节，专门存字符。" },
  { topic: "数据表示与处理", level: 1, q: "字符 ’A’ 的 ASCII 码是 65，那字符 ’C’ 的 ASCII 码值是？", options: ["63", "65", "67", "97"], answer: "C", tip: "大写字母按顺序连号：’A’是 65，’B’是 66，’C’是 67。" },
  { topic: "数据表示与处理", level: 2, q: "在我们用的编译环境里，int 类型通常占多大内存？", options: ["1 个字节", "固定 2 个字节", "通常 4 个字节", "固定 10 个字节"], answer: "C", tip: "现在常见编译环境下 int 一般是 4 个字节。" },
  { topic: "数据表示与处理", level: 1, q: "下面哪一项是常量（值不能被改变）？", options: ["3.14", "x", "a = b", "sum"], answer: "A", tip: "3.14 是字面量常量；x、sum 是变量，a = b 是赋值语句。" },
  { topic: "运算与表达式", level: 1, q: "C 语言中，表达式 7 / 2 的值是？", options: ["3.5", "3", "4", "0"], answer: "B", tip: "整数除以整数，结果还是整数（小数部分直接舍去）。" },
  { topic: "运算与表达式", level: 1, q: "表达式 7 % 3 的值是？", options: ["2", "1", "0", "3"], answer: "B", tip: "% 是求余数：7 ÷ 3 余 1。" },
  { topic: "运算与表达式", level: 2, q: "下面哪个式子不会改变变量 x 的值？", options: ["x++", "++x", "x + 1", "x += 1"], answer: "C", tip: "x + 1 只是算一下，没有把结果存回 x。" },
  { topic: "运算与表达式", level: 1, q: "表达式 1 + 2 * 3 的值是？", options: ["9", "7", "6", "3"], answer: "B", tip: "乘法比加法优先：先算 2 * 3 = 6，再加 1。" },
  { topic: "运算与表达式", level: 2, q: "表达式 -5 / 2（都是整数）的值是？", options: ["-2.5", "-2", "-3", "2"], answer: "B", tip: "C 语言整数除法向 0 的方向取整，-2.5 变 -2。" },
  { topic: "赋值语句与赋值表达式", level: 1, q: "a = 1 和 a == 1 的区别是？", options: ["完全一样", "前者是赋值，后者是判断是否相等", "两个都是判断", "前者是判断，后者是赋值"], answer: "B", tip: "一个等号是赋值，两个等号才是判断相等。" },
  { topic: "赋值语句与赋值表达式", level: 1, q: "执行 int a = 2; a += 3; 之后，a 的值是？", options: ["2", "3", "5", "6"], answer: "C", tip: "a += 3 相当于 a = a + 3，即 2 + 3 = 5。" },
  { topic: "赋值语句与赋值表达式", level: 2, q: "执行 int a = 5, b = 2, t; t = a; a = b; b = t; 之后，a 和 b 的值分别是？", options: ["5 和 2", "2 和 5", "5 和 5", "2 和 2"], answer: "B", tip: "中间变量 t 先把 a 的旧值存起来，才能完成交换。" },
  { topic: "赋值语句与赋值表达式", level: 1, q: "下面哪个变量定义写法是正确的？", options: ["int x = 0;", "int x = ;", "x = 0;", "integer x = 0;"], answer: "A", tip: "定义必须带类型名（int），C 语言里没有 integer 这个类型。" },
  { topic: "数据输入输出", level: 1, q: "要从键盘读入一个整数存进变量 n，正确的写法是？", options: ["scanf(\"%d\", n);", "scanf(\"%d\", &n);", "printf(\"%d\", n);", "cin >> n;"], answer: "B", tip: "scanf 要传变量的地址，变量名前加 &。" },
  { topic: "数据输入输出", level: 1, q: "printf(\"%d\\n\", 3 + 4); 的输出是？", options: ["%d", "7", "34", "编译报错"], answer: "B", tip: "%d 会被算式 3 + 4 的结果 7 替换。" },
  { topic: "数据输入输出", level: 1, q: "用 scanf 读入一个 float 小数，格式说明符应该用？", options: ["%d", "%c", "%f", "%s"], answer: "C", tip: "%d 整数、%c 字符、%f 小数、%s 字符串。" },
  { topic: "数据输入输出", level: 1, q: "想在屏幕上输出 Hello，正确的语句是？", options: ["printf(\"Hello\");", "printf(Hello);", "cout << \"Hello\";", "print(\"Hello\");"], answer: "A", tip: "文本必须用双引号包住，输出函数名是 printf。" },
];
const QUIZ_BLANK = [
  { topic: "数据输入输出", level: 1, q: "把两个整数从键盘读进 a 和 b：`scanf(\"%d %d\", &a, ______ );` 空里填什么？", answer: "&b", tip: "scanf 里每个变量前面都要加 &。" },
  { topic: "运算与表达式", level: 1, q: "`int a = 9; printf(\"%d\", a % 4);` 输出多少？空里填数字。", answer: "1", tip: "9 ÷ 4 余 1。" },
  { topic: "运算与表达式", level: 2, q: "要让 `9 / ______` 的结果等于 4.5，空里填什么？", answer: "2.0", alt: ["2.0f"], tip: "只有把除数写成小数 2.0，才会按真实除法算。" },
  { topic: "赋值语句与赋值表达式", level: 1, q: "`int x = 5; x -= 2;` 之后 x 的值是多少？空里填数字。", answer: "3", tip: "x -= 2 就是 x = x - 2。" },
  { topic: "赋值语句与赋值表达式", level: 2, q: "`a = a + 3;` 可以简写成 `a __ 3;`，空里填运算符（不带空格）。", answer: "+=", tip: "复合赋值运算符 += 把加法和赋值合在一起。" },
  { topic: "赋值语句与赋值表达式", level: 2, q: "`int a = 1, b = 2, t; t = a; a = b; b = t;` 之后 a 的值是多少？空里填数字。", answer: "2", tip: "t 存了 a 的旧值，a 被换成了 b 的值。" },
  { topic: "数据表示与处理", level: 2, q: "`char c = ’B’; printf(\"%d\", c - ’A’);` 输出多少？空里填数字。", answer: "1", tip: "字符相减算的是 ASCII 码差：B 比 A 大 1。" },
  { topic: "数据表示与处理", level: 1, q: "字符 ’A’ 的 ASCII 码是 65，那字符 ’D’ 的 ASCII 码是多少？空里填数字。", answer: "68", tip: "D 在 A 后面第 3 个，65 + 3 = 68。" },
  { topic: "数据输入输出", level: 2, q: "`printf(\"%.1f\", 1.0 / 2);` 输出多少？空里填数字。", answer: "0.5", tip: "%.1f 保留一位小数，1.0 / 2 是 0.5。" },
  { topic: "数据输入输出", level: 2, q: "把键盘输入的一个字符读进变量 c：`scanf(\"______\", &c);` 空里填格式说明符。", answer: "%c", tip: "%c 对应 char 字符。" },
];
function pickQuizItems(pool, n, tier) {
  let bag = pool.slice();
  const out = [];
  while (out.length < n && bag.length) {
    const it = weightedPick(bag, tier);
    out.push(it);
    bag = bag.filter((x) => x !== it);
  }
  return out;
}
function quizPackage(learned, tier) {
  const mcq = QUIZ_MCQ.filter((t) => learned.includes(t.topic));
  const blank = QUIZ_BLANK.filter((t) => learned.includes(t.topic));
  let kind = null;
  if (Math.random() < 0.5 && mcq.length >= 3) kind = "mcq";
  else if (blank.length >= 2) kind = "blank";
  else if (mcq.length >= 3) kind = "mcq";
  if (!kind) return null;
  const items = pickQuizItems(kind === "mcq" ? mcq : blank, kind === "mcq" ? 3 : 2, tier);
  if (items.length < (kind === "mcq" ? 3 : 2)) return null;
  return { kind, level: Math.max(...items.map((i) => i.level || 1)), items };
}
function saveQuiz(cls, course, pkg) {
  const topic = [...new Set(pkg.items.map((i) => i.topic))].join("、");
  const title =
    pkg.kind === "mcq" ? "三道选择题快答" : "两道程序填空题";
  const description =
    pkg.kind === "mcq"
      ? "本局不用写代码：3 道单选题，每题分值相同，选完后一次性提交。答对题数多的一方获胜，答对数相同时用时短的胜；对 AI 必须全部答对才能赢。"
      : "本局不用写代码：2 道程序填空题，填完后一次性提交。答对题数多的一方获胜，答对数相同时用时短的胜；对 AI 必须全部答对才能赢。";
  run(
    `INSERT INTO arena_questions(class,course,topic,level,title,description,
       stdin_example,expected,tests,answer,source,created,kind,items)
     VALUES(?,?,?,?,?,?,?,?,?,?, 'bank', ?, ?, ?)`,
    cls,
    course,
    topic,
    pkg.level,
    title,
    description,
    "",
    `共 ${pkg.items.length} 题`,
    "[]",
    JSON.stringify(pkg.items.map((i) => i.answer)),
    Date.now(),
    pkg.kind,
    JSON.stringify(pkg.items),
  );
  return get("SELECT * FROM arena_questions WHERE id=last_insert_rowid()");
}
function gradeQuiz(q, answers) {
  const items = JSON.parse(q.items || "[]");
  if (!Array.isArray(answers) || answers.length !== items.length)
    throw bad(400, `请按顺序作答全部 ${items.length} 题。`);
  let passed = 0;
  const detail = [];
  const lines = [];
  items.forEach((it, i) => {
    const yours = String(answers[i] ?? "").trim();
    let ok = false;
    if (q.kind === "mcq") ok = yours.toUpperCase() === it.answer;
    else ok = answerAccepted({ answer: it.answer, alt: it.alt || [], options: [] }, yours);
    if (ok) passed++;
    const label = `第${i + 1}题（${q.kind === "mcq" ? "单选" : "填空"}）`;
    const right =
      q.kind === "mcq"
        ? `${it.answer}. ${(it.options || [])["ABCD".indexOf(it.answer)] ?? ""}`
        : it.answer;
    detail.push({
      ok,
      in: `${label} ${it.q}`,
      out: right,
      actual: yours || "（未作答）",
      note: `${ok ? "" : `正确答案 ${right}。`}${it.tip ? ` 解析：${it.tip}` : ""}`,
    });
    lines.push(`${label}：${yours || "（未作答）"} —— ${ok ? "✓" : `✗ 正确：${it.answer}`}`);
  });
  return {
    passed,
    total: items.length,
    stage: "答题",
    message: `答对 ${passed}/${items.length} 题。`,
    detail,
    plain: lines.join("\n"),
  };
}
// 按段位加权的抽题：青铜多抽 1～2 星入门题，段位越高越偏向 3 星提高题。
const LEVEL_WEIGHTS = [
  //        1星 2星 3星+
  [5, 3, 1], // 青铜
  [3, 4, 2], // 白银
  [3, 3, 3], // 黄金
  [2, 4, 4], // 铂金
  [2, 3, 5], // 钻石
  [1, 3, 5], // 星耀
  [1, 2, 5], // 王者
  [1, 1, 6], // 荣耀
];
function weightedPick(items, tierIdx) {
  const w =
    LEVEL_WEIGHTS[Math.min(LEVEL_WEIGHTS.length - 1, Math.max(0, tierIdx))];
  const pool = [];
  for (const it of items) {
    const lv = Math.min(3, Math.max(1, it.level || 3));
    for (let k = 0; k < w[lv - 1]; k++) pool.push(it);
  }
  if (!pool.length) return items[Math.floor(Math.random() * items.length)];
  return pool[Math.floor(Math.random() * pool.length)];
}
function saveQuestion(cls, course, picked) {
  run(
    "INSERT INTO arena_questions(class,course,topic,level,title,description,stdin_example,expected,tests,answer,source,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    cls,
    course,
    picked.topic,
    picked.level,
    picked.title,
    picked.description,
    picked.tests[0].in,
    picked.tests[0].out,
    JSON.stringify(picked.tests),
    picked.answer,
    picked.source,
    Date.now(),
  );
  return get("SELECT * FROM arena_questions WHERE id=last_insert_rowid()");
}
// ---------- 段位题库（AI 生题入库）与 AI 即时生题 ----------

// 每档语法门槛：比“已学知识点”更细，按段位知识范围收紧。
const TIER_GATE = [
  "纯顺序结构：只用变量、算术/关系/逻辑运算符、scanf/printf；禁止 if/switch/循环/数组/自定义函数",
  "顺序结构＋条件判断：可用条件表达式 ? : 得出判断结果；禁止 if/switch/循环/数组/自定义函数",
  "选择结构：if/else if/else、switch/break、选择嵌套；禁止 for/while/do/数组/自定义函数",
  "循环结构：while/do-while/for、break/continue、循环嵌套、累加计数；禁止数组/自定义函数/文件",
  "数组：一维/二维/字符数组，配合循环使用；禁止自定义函数/文件",
  "函数：函数定义、参数与返回值、函数调用/嵌套、简单递归；禁止文件操作",
  "作用域与文件：全局/局部变量同名行为、fopen/fclose（文件由程序自己创建）；禁止命令行参数",
  "文件读写：fopen/fprintf/fscanf/fgets/fputs/fclose，先写入程序自己创建的相对路径文件再读回输出",
];
const LEVEL_BY_TIER = [1, 1, 2, 2, 2, 3, 3, 3];

function normTitle(t) {
  return String(t || "")
    .toLowerCase()
    .replace(/[\s，。！？、：:;；()（）\[\]{}"'“”‘’]/g, "")
    .slice(0, 40);
}

// 本用户近 30 天 + 全班近 3 天晋级赛用过的题，用于“每次出的题要不一样”。
function promoUsedTitles(userId) {
  const titles = new Set();
  const sinceUser = Date.now() - 30 * 864e5;
  const sinceAll = Date.now() - 3 * 864e5;
  for (const r of all(
    "SELECT questions FROM promotions WHERE user_id=? AND created>? ORDER BY id DESC LIMIT 30",
    userId,
    sinceUser,
  ))
    for (const q of JSON.parse(r.questions || "[]")) titles.add(normTitle(q.title));
  for (const r of all(
    "SELECT questions FROM promotions WHERE created>? ORDER BY id DESC LIMIT 120",
    sinceAll,
  ))
    for (const q of JSON.parse(r.questions || "[]")) titles.add(normTitle(q.title));
  titles.delete("");
  return titles;
}

// AI 按段位知识范围出一道题，并验证“参考答案能通过全部测试”才返回。
export async function aiQuestionForTier(ctx, tier, avoidTitles = []) {
  const t = Math.min(7, Math.max(0, tier));
  const topics = TIER_TOPICS[t];
  const avoid = [...avoidTitles].slice(-30);
  const out = await complete(
    ctx,
    [
      {
        role: "system",
        content:
          "你是 C 语言教师，出编程题（学生要写完整小程序）。只输出一个 JSON 对象，不要代码块、不要解释。",
      },
      {
        role: "user",
        content: `出一道 C 语言编程题，知识范围：${TIER_SCOPE[t]}。
语法限制：${TIER_GATE[t]}。${
          t === 0
            ? `
难度（青铜入门档）：一步计算就能做完——最多 2 个键盘输入（整数或一位小数），输出只有 1 行；不要多步换算，不要考浮点小数位细节。题面里必须写清 scanf 的写法（用空格还是逗号分隔）和一行完整样例输出。`
            : ""}
要求：贴近职校学生场景（成绩、宿舍、机房、超市等）；除文件题外输入从键盘读入（scanf，多个数用空格分隔），输出用 printf。题面和描述里不要出现英文双引号（需要引号时用中文引号）；answer 里的 C 代码双引号必须转义为 \\"，否则 JSON 会坏。
tests 数组给 3 组：in 是键盘输入（多行用 \n），out 是期望输出（逐字符一致）。answer 是能通过全部测试的完整 C 代码。
不要和这些题重复：${avoid.join("；") || "（无）"}，新题的场景、问法和数值数据必须与它们都明显不同。
JSON 格式：{"title":"题目名","description":"题面(含输入输出格式、scanf 分隔方式)","tests":[{"in":"样例输入","out":"样例输出"}],"answer":"完整C代码(含 #include <stdio.h> 与 main)"}`,
      },
    ],
    { maxTokens: 2400, temperature: 0.9, timeoutMs: 180000, noThinking: true },
  );
  let q = null;
  try {
    const start = out.indexOf("{"),
      end = out.lastIndexOf("}");
    if (start >= 0 && end > start)
      q = JSON.parse(out.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof q?.answer === "string")
    q.answer = q.answer.replace(/```[a-zA-Z]*\n?/g, "").trim();
  const tests = Array.isArray(q?.tests)
    ? q.tests
        .filter(
          (tt) =>
            typeof tt?.in === "string" &&
            typeof tt?.out === "string" &&
            tt.in.length < 500 &&
            tt.out.length < 800 &&
            tt.out.trim(),
        )
        .slice(0, t === 0 ? 2 : 3)
    : [];
  if (
    !q?.title ||
    !q.description ||
    tests.length < 2 ||
    typeof q.answer !== "string" ||
    q.answer.length > 4000
  )
    return null;
  const check = await judge({ tests: JSON.stringify(tests) }, q.answer);
  if (check.passed !== tests.length) return null;
  return {
    topic: topics[Math.floor(Math.random() * topics.length)],
    level: LEVEL_BY_TIER[t],
    title: String(q.title).slice(0, 60),
    description: String(q.description).slice(0, 1200),
    tests,
    answer: q.answer,
    source: "AI生题",
  };
}

// 段位题库池：入库的 AI 生题（class=''）+ 内置 BANK，都限本段位知识点。
function tierBankPool(tier) {
  const t = Math.min(7, Math.max(0, tier));
  const topics = TIER_TOPICS[t];
  const out = [];
  for (const r of all(
    "SELECT * FROM arena_questions WHERE (class='' OR class IS NULL) AND (kind='code' OR kind IS NULL OR kind='') ORDER BY id DESC LIMIT 1200",
  )) {
    if (!topics.includes(r.topic) || !r.answer) continue;
    let tests = [];
    try {
      tests = JSON.parse(r.tests || "[]");
    } catch {}
    if (!Array.isArray(tests) || !tests.length) continue;
    out.push({
      topic: r.topic,
      level: r.level,
      title: r.title,
      description: r.description,
      tests,
      answer: r.answer,
      source: r.source || "bank",
    });
  }
  for (const b of BANK) if (topics.includes(b.topic)) out.push({ ...b, source: "bank" });
  return out;
}

async function mapLimit(items, limit, fn) {
  const res = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try {
        res[k] = await fn(items[k]);
      } catch {
        res[k] = null;
      }
    }
  });
  await Promise.all(workers);
  return res;
}

// 晋级赛出题：优先 AI 即时生成（去重），不够的本段位题库补齐。
async function promoMakeQuestions(ctx, tier, want, avoid) {
  const picked = [];
  const used = new Set(avoid);
  const hasModel = typeof ctx?.modelConfig === "function" && !!ctx.modelConfig().model;
  if (hasModel) {
    const slots = Array.from({ length: Math.min(want * 2, 16) }, (_, i) => i);
    const gen = await mapLimit(slots, 4, () => aiQuestionForTier(ctx, tier, [...avoid]));
    for (const q of gen) {
      if (!q || picked.length >= want) continue;
      const k = normTitle(q.title);
      if (!k || used.has(k)) continue;
      used.add(k);
      picked.push(q);
    }
  }
  if (picked.length < want) {
    let pool = tierBankPool(tier).filter((q) => !used.has(normTitle(q.title)));
    // 青铜只抽 level 1 入门题（先按难度排），不够时再用本段位其他题补齐。
    if (tier === 0) {
      const starter = pool.filter((q) => q.level === 1);
      if (starter.length)
        pool = [...starter, ...pool.filter((q) => q.level !== 1)];
    }
    while (picked.length < want && pool.length) {
      const q = weightedPick(pool, tier);
      used.add(normTitle(q.title));
      picked.push(q);
      pool = pool.filter((x) => x !== q);
    }
  }
  return picked;
}

function allowedText(learned) {
  const parts = [];
  if (!learned.includes("if语句") && !learned.includes("switch多分支选择结构"))
    parts.push("禁止 if / switch（条件表达式 ? : 可以用）");
  if (!learned.includes("for语句") && !learned.includes("while和do-while"))
    parts.push("禁止 for / while / do");
  if (!learned.includes("一维数组")) parts.push("禁止数组");
  if (!learned.includes("函数定义")) parts.push("禁止自定义函数（只用 main）");
  return `只考这些知识点：${learned.join("、")}。${parts.join("；")}。`;
}
async function makeQuestion(user, cls, course, ctx, stars) {
  const learned = learnedTopics(cls, course);
  let picked = null;
  if (ctx.modelConfig().model)
    try {
      const out = await complete(
        ctx,
        [
          {
            role: "system",
            content:
              "你是 C 语言教师，出编程填空题（学生要写完整小程序）。只输出一个 JSON 对象，不要代码块、不要解释。",
          },
          {
            role: "user",
            content: `出一道排位赛编程题：从键盘输入、用 printf 输出一个结果。${allowedText(learned)}
难度：${stars <= 10 ? "入门（单行表达式）" : stars <= 18 ? "进阶（多个表达式组合）" : "综合"}。
JSON 格式：{"title":"题目名","description":"题面(含输入格式、输出格式，说明 scanf 分隔方式)","tests":[{"in":"样例输入","out":"样例输出"},{"in":"第二个输入","out":"第二个输出"},{"in":"第三个输入","out":"第三个输出"}],"answer":"能通过全部测试的完整C代码(含 main、stdio.h)"}`,
          },
        ],
        { maxTokens: 1400, temperature: 0.6 },
      );
      const start = out.indexOf("{"),
        end = out.lastIndexOf("}");
      const q =
        start >= 0 && end > start
          ? JSON.parse(out.slice(start, end + 1))
          : null;
      const tests = Array.isArray(q?.tests)
        ? q.tests
            .filter(
              (t) =>
                typeof t?.in === "string" &&
                typeof t?.out === "string" &&
                t.in.length < 500 &&
                t.out.length < 500 &&
                t.out.trim(),
            )
            .slice(0, 3)
        : [];
      if (
        q?.title &&
        q.description &&
        tests.length >= 2 &&
        typeof q.answer === "string" &&
        q.answer.length < 4000
      ) {
        const check = await judge({ tests: JSON.stringify(tests) }, q.answer);
        // AI 生成的题只有“参考答案确实能通过全部测试”才可用，否则退回题库。
        if (check.passed === tests.length)
          picked = {
            topic: learned[learned.length - 1],
            level: stars <= 10 ? 1 : 2,
            title: String(q.title).slice(0, 60),
            description: String(q.description).slice(0, 1200),
            tests,
            answer: q.answer,
            source: "ai",
          };
      }
    } catch {}
  if (!picked) {
    const t = bankQuestion(learned);
    picked = {
      topic: t.topic,
      level: t.level,
      title: t.title,
      description: t.description,
      tests: t.tests,
      answer: t.answer,
      source: "bank",
    };
  }
  return saveQuestion(cls, course, picked);
}
function viewOf(q) {
  return {
    id: q.id,
    topic: q.topic,
    level: q.level,
    title: q.title,
    description: q.description,
    stdin_example: q.stdin_example,
    expected: q.expected,
    source: q.source,
    kind: q.kind || "code",
    items:
      q.kind && q.kind !== "code"
        ? JSON.parse(q.items || "[]").map((it) => ({
            q: it.q,
            options: it.options || [],
          }))
        : [],
  };
}

// ---------- 匹配、对战与判局 ----------

function myOpenMatch(userId) {
  return get(
    "SELECT * FROM arena_matches WHERE (user_a=? OR user_b=?) AND status<>'over' ORDER BY id DESC LIMIT 1",
    userId,
    userId,
  );
}
function opponentName(m, userId) {
  if (m.ai) {
    const me = rankRow({ id: userId });
    return `AI对手 · ${TIERS[Math.min(TIERS.length - 1, Math.max(0, me.tier))]}`;
  }
  const other = m.user_a === userId ? m.user_b : m.user_a;
  return get("SELECT name FROM users WHERE id=?", other)?.name || "对手";
}
function payload(m, user) {
  const q = get("SELECT * FROM arena_questions WHERE id=?", m.question_id);
  const mine = get(
    "SELECT passed, total, code, created FROM arena_answers WHERE match_id=? AND user_id=?",
    m.id,
    user.id,
  );
  const other = m.user_a === user.id ? m.user_b : m.user_a;
  const theirs = other
    ? get(
        "SELECT passed, total, code, created FROM arena_answers WHERE match_id=? AND user_id=?",
        m.id,
        other,
      )
    : null;
  const used = (r) =>
    r ? Math.max(1, Math.round((r.created - m.created) / 1000)) : null;
  const done = m.status === "over";
  return {
    id: m.id,
    status: m.status,
    ai: !!m.ai,
    waited: m.status === "wait" ? Date.now() - m.created : 0,
    aiLeft:
      m.status === "wait"
        ? Math.max(0, Math.ceil((WAIT_MS - (Date.now() - m.created)) / 1000))
        : null,
    deadline: m.created + FINALIZE_AFTER_MS,
    secondsLeft: Math.max(
      0,
      Math.ceil((m.created + FINALIZE_AFTER_MS - Date.now()) / 1000),
    ),
    question: viewOf(q),
    opponent: { name: opponentName(m, user.id), ai: !!m.ai },
    result: done
      ? {
          finished: true,
          win: m.winner === user.id,
          text: m.result,
          star: summary(user),
          myUsed: used(mine),
          opponentUsed: theirs ? used(theirs) : m.ai ? null : null,
          opponentAnswer: theirs?.code || (m.ai ? q.answer : ""),
          opponentPassed: theirs
            ? `${theirs.passed}/${theirs.total}`
            : m.ai
              ? "AI 全部通过"
              : "",
          codeworldReward:
            m.winner === user.id ? rewardFor("arena", String(m.id), user.id) : null,
        }
      : mine
        ? {
            finished: false,
            pending: true,
            text: "你的代码已判定，等待对手提交后公布结果。",
            myUsed: used(mine),
          }
        : null,
    myAnswer: mine
      ? {
          passed: mine.passed,
          total: mine.total,
          code: mine.code,
          used: used(mine),
        }
      : null,
  };
}
export async function join(user, ctx) {
  if (user.role !== "student") throw bad(403, "只有学生账号可以参加排位赛。");
  const me = get("SELECT id,name,class FROM users WHERE id=?", user.id);
  const open = myOpenMatch(user.id);
  if (open) {
    if (open.status === "play" && Date.now() - open.created >= FINALIZE_AFTER_MS)
      return payload(finalizeTimeout(open), user);
    return payload(open, user);
  }
  if (openPromotion(user.id))
    throw bad(409, "晋级赛进行中，请先完成晋级赛再打排位。");
  const myRank = rankRow(me);
  const myStars = myRank.stars;
  const course = DEFAULT_COURSE;
  const candidates = all(
    `SELECT m.* FROM arena_matches m
     JOIN users u ON u.id=m.user_a
     LEFT JOIN arena_ranks r ON r.user_id=m.user_a
     WHERE m.status='wait' AND m.user_a<>? AND u.class=? AND u.role='student'
       AND m.created>?
     ORDER BY ABS(COALESCE(r.tier,0)-?) ASC, ABS(COALESCE(r.stars,1)-?) ASC, m.created ASC LIMIT 1`,
    user.id,
    me.class,
    Date.now() - PAIR_WINDOW_MS,
    myRank.tier,
    myStars,
  );
  if (candidates.length) {
    const m = candidates[0];
    run(
      "UPDATE arena_matches SET user_b=?, status='play' WHERE id=?",
      user.id,
      m.id,
    );
    return payload(get("SELECT * FROM arena_matches WHERE id=?", m.id), user);
  }
  // 青铜（低星段位）对局：不写代码，抽 3 道选择题或 2 道填空题的答题包。
  if (myRank.tier === 0) {
    const pkg = quizPackage(learnedTopics(me.class, course), 0);
    if (pkg) {
      const qz = saveQuiz(me.class, course, pkg);
      run(
        "INSERT INTO arena_matches(class,user_a,user_b,ai,question_id,status,created) VALUES(?,?,?,?,?,?,?)",
        me.class,
        user.id,
        "",
        0,
        qz.id,
        "wait",
        Date.now(),
      );
      return payload(
        get("SELECT * FROM arena_matches WHERE id=last_insert_rowid()"),
        user,
      );
    }
  }
  // 普通排位对局：从段位题库抽题（入库的 AI 生题 + 内置题，限本段位知识点），不再现场问模型。
  const pool = tierBankPool(myRank.tier);
  let q;
  if (pool.length) {
    const t = weightedPick(pool, myRank.tier);
    q = saveQuestion(me.class, course, t);
  } else {
    // 本段位题库还是空的（新段位未教/未扩题）：退回按已学知识点即时出题。
    q = await makeQuestion(me, me.class, course, ctx, myStars);
  }
  run(
    "INSERT INTO arena_matches(class,user_a,user_b,ai,question_id,status,created) VALUES(?,?,?,?,?,?,?)",
    me.class,
    user.id,
    "",
    0,
    q.id,
    "wait",
    Date.now(),
  );
  return payload(
    get("SELECT * FROM arena_matches WHERE id=last_insert_rowid()"),
    user,
  );
}
export async function status(user, matchId) {
  const m = myOpenMatch(user.id);
  if (!m) {
    const previous = Number.isSafeInteger(Number(matchId)) && Number(matchId) > 0
      ? get("SELECT * FROM arena_matches WHERE id=? AND status='over' AND (user_a=? OR user_b=?)", Number(matchId), user.id, user.id)
      : null;
    return { match: previous ? payload(previous, user) : null };
  }
  if (m.status === "wait") {
    if (Date.now() - m.created >= WAIT_MS) {
      run(
        "UPDATE arena_matches SET ai=1, user_b='', status='play' WHERE id=?",
        m.id,
      );
      return {
        match: payload(
          get("SELECT * FROM arena_matches WHERE id=?", m.id),
          user,
        ),
      };
    }
    return { match: payload(m, user) };
  }
  // 人机/人盯人超时判局：一方已提交、另一方超时未提交时收尾。
  if (m.status === "play" && Date.now() - m.created >= FINALIZE_AFTER_MS)
    return { match: payload(finalizeTimeout(m), user) };
  return { match: payload(m, user) };
}
function finalizeTimeout(m) {
  const answers = all(
    "SELECT user_id, passed, total, created FROM arena_answers WHERE match_id=? AND (user_id=? OR user_id=?) ORDER BY created, id",
    m.id, m.user_a, m.user_b,
  );
  if (answers.length >= 2) {
    const [a, b] = answers;
    const ar = a.passed / Math.max(1, a.total), br = b.passed / Math.max(1, b.total);
    const winner = ar === 0 && br === 0 ? "" : ar >= br ? a.user_id : b.user_id;
    decide(m, winner, winner ? "时间到，按通过比例及提交先后结算。" : "双方均未通过，本场不计胜负。", !!winner);
  } else if (answers.length === 1) {
    const a = answers[0];
    const winner = m.ai ? "" : (a.passed > 0 ? a.user_id : "");
    decide(m, winner, m.ai
      ? "时间到，未完成对战，本局判负（不扣星）。"
      : winner ? "时间到，对手未提交，已提交且通过部分题目的一方获胜。"
      : "时间到，已提交的一方未通过任何题目，本局不计胜负。", !!winner || !!m.ai);
  } else {
    decide(m, "", m.ai ? "时间到，未提交，本局判负（不扣星）。" : "时间到，双方未提交，本场不计胜负。", !!m.ai);
  }
  return get("SELECT * FROM arena_matches WHERE id=?", m.id);
}
function decide(m, winnerId, note, countLoss = true) {
  tx(() => {
    const changed = run(
      "UPDATE arena_matches SET status='over', ended=?, winner=?, result=? WHERE id=? AND status='play'",
      Date.now(),
      winnerId,
      note,
      m.id,
    ).changes;
    if (!changed) return;
    const players = [m.user_a, m.user_b].filter(Boolean);
    for (const p of players) {
      if (p === winnerId) {
        run(
          "UPDATE arena_ranks SET wins=wins+1, stars=stars+1, updated=? WHERE user_id=?",
          Date.now(),
          p,
        );
        awardArenaWin({ userId: p, matchId: m.id });
      } else if (countLoss) {
        run(
          "UPDATE arena_ranks SET losses=losses+1, updated=? WHERE user_id=?",
          Date.now(),
          p,
        );
      }
    }
  });
}

export function surrender(user, data) {

  const id = data?.matchId;
  if (!Number.isSafeInteger(id) || id <= 0) throw bad(400, "无效的对局编号。");
  let m = get("SELECT * FROM arena_matches WHERE id=? AND (user_a=? OR user_b=?)", id, user.id, user.id);
  if (!m) throw bad(404, "对局不存在或不属于你。");
  if (m.status === "wait") throw bad(409, "匹配中请取消匹配。");
  if (m.status === "play") {
    if (Date.now() - m.created >= FINALIZE_AFTER_MS) m = finalizeTimeout(m);
    else {
      const winner = m.ai ? "" : (m.user_a === user.id ? m.user_b : m.user_a);
      decide(m, winner, `${user.name}认输：认输方记负不扣星${winner ? "，对手记胜加1星" : ""}。`);
      m = get("SELECT * FROM arena_matches WHERE id=?", id);
    }
  }
  return payload(m, user);
}

// 不依赖浏览器在线；启动后也会处理停机期间过期的对局。
export function sweepExpired() {
  const cutoff = Date.now() - FINALIZE_AFTER_MS;
  // 长期离线的匹配也不能永久占用对局；按照原有规则派 AI 后结算。
  run("UPDATE arena_matches SET ai=1, user_b='', status='play' WHERE status='wait' AND created<=?", cutoff);
  for (const m of all("SELECT * FROM arena_matches WHERE status='play' AND created<=?", cutoff)) finalizeTimeout(m);
  // 长时间不作答的晋级赛同样不能一直挂着，否则学生会以为自己被锁在排位赛页。
  const pcutoff = Date.now() - PROMO_IDLE_MS;
  for (const p of all(
    "SELECT * FROM promotions WHERE status='play' AND COALESCE(NULLIF(last,0),created)<=?",
    pcutoff,
  ))
    settlePromotionAbandon(
      p,
      `超过 ${Math.round(PROMO_IDLE_MS / 60000)} 分钟没有作答，本场晋级赛按放弃处理，扣 1 星；回去打排位攒够 ${PROMOTION_STARS} 星再来。`,
    );
}

export async function answer(user, data) {
  const m = myOpenMatch(user.id);
  if (!m || m.status === "wait")
    throw bad(409, "还没有开始的一场排位赛，请先点击“参加排位赛”。");
  if (Number(data.matchId) !== m.id)
    throw bad(409, "这场对局已经结束或不属于你，请刷新状态。");
  if (Date.now() - m.created >= FINALIZE_AFTER_MS) {
    finalizeTimeout(m);
    throw bad(409, "对局已超时，请刷新结果。");
  }
  if (
    get(
      "SELECT id FROM arena_answers WHERE match_id=? AND user_id=?",
      m.id,
      user.id,
    )
  )
    throw bad(409, "你这局已经交过了，结果已按第一次提交判定。");
  const q = get("SELECT * FROM arena_questions WHERE id=?", m.question_id);
  const quiz = !!(q.kind && q.kind !== "code");
  let judged;
  let saved;
  if (quiz) {
    judged = gradeQuiz(q, data.answers);
    saved = judged.plain;
  } else {
    const code = typeof data.code === "string" ? data.code.trim() : "";
    if (!code) throw bad(400, "请先粘贴代码，再提交判定。");
    if (code.length > 20000)
      throw bad(400, "代码请控制在 20000 字以内。");
    judged = await judge(q, code);
    saved = code;
  }
  // 编译判题期间可能已经超时、认输或另一次提交完成。
  const current = get("SELECT * FROM arena_matches WHERE id=?", m.id);
  if (current.status !== "play") throw bad(409, "对局已经结束，请刷新结果。");
  if (Date.now() - current.created >= FINALIZE_AFTER_MS) {
    finalizeTimeout(current);
    throw bad(409, "对局已超时，请刷新结果。");
  }
  if (get("SELECT id FROM arena_answers WHERE match_id=? AND user_id=?", m.id, user.id))
    throw bad(409, "你这局已经交过了。");
  run(
    "INSERT INTO arena_answers(match_id,user_id,code,passed,total,created) VALUES(?,?,?,?,?,?)",
    m.id,
    user.id,
    saved,
    judged.passed,
    judged.total,
    Date.now(),
  );
  run(
    "INSERT INTO submissions(user_id,name,title,code,created) VALUES(?,?,?,?,?)",
    user.id,
    user.name,
    `排位赛 · ${q.title}`,
    saved,
    Date.now(),
  );
  let doneNow = null;
  if (m.ai) {
    const win = judged.passed === judged.total;
    const aiSec = Math.max(1, Math.round((Date.now() - m.created) / 1000));
    decide(
      m,
      win ? user.id : "",
      win
        ? `${quiz ? `答对全部 ${judged.total} 题` : "代码全部测试通过"}（用时 ${aiSec} 秒），战胜 AI 对手 +1 星。`
        : quiz
          ? `只答对 ${judged.passed}/${judged.total} 题，没全部答对本局判负（不扣星）。`
          : "未通过全部测试，本局判负（不扣星）。",
    );
    doneNow = get("SELECT * FROM arena_matches WHERE id=?", m.id);
  } else {
    const other = m.user_a === user.id ? m.user_b : m.user_a;
    const theirs = get(
      "SELECT passed, total, created FROM arena_answers WHERE match_id=? AND user_id=?",
      m.id,
      other,
    );
    if (theirs) {
      let winnerId = "";
      let note = "";
      let noContest = false;
      const mineTs = get(
        "SELECT created FROM arena_answers WHERE match_id=? AND user_id=?",
        m.id,
        user.id,
      ).created;
      const otherTs = theirs.created;
      const rateSelf = judged.passed / Math.max(1, judged.total),
        rateOther = theirs.passed / Math.max(1, theirs.total);
      const sec = (created) =>
        Math.max(1, Math.round((created - m.created) / 1000));
      const mySec = sec(mineTs);
      const otherSec = sec(otherTs);
      if (rateOther > rateSelf) {
        winnerId = other;
        note = "对手通过的测试比例更高。";
      } else if (rateSelf > rateOther) {
        winnerId = user.id;
        note = "你通过的测试比例更高。";
      } else if (judged.passed === 0) {
        note = "双方都没有通过测试，本局不计胜负（也不计失败）。";
        noContest = true;
      } else if (rateSelf === 1) {
        winnerId = mineTs <= otherTs ? user.id : other;
        note = `两人都实现了全部功能，比较用时：你 ${mySec} 秒、对手 ${otherSec} 秒，用时短的获胜。`;
      } else {
        winnerId = mineTs <= otherTs ? user.id : other;
        note = `通过比例相同（都过了同样的用例），比较用时：你 ${mySec} 秒、对手 ${otherSec} 秒，用时短的获胜。`;
      }
      decide(m, winnerId, note, !noContest);
      doneNow = get("SELECT * FROM arena_matches WHERE id=?", m.id);
    }
  }
  const view = payload(doneNow || m, user);
  view.judge = {
    passed: judged.passed,
    total: judged.total,
    stage: judged.stage,
    message: judged.message,
    detail: judged.detail,
  };
  return view;
}
// ---------- 晋级赛：满 10 星可打，AI 按本段位知识范围即时出题（不重复），
// 题量逐级提升（青铜 3 题→王者 9 题），答对约 2/3 升段，超出允许错数直接判失败 ----------
function openPromotion(userId) {
  const p = get(
    "SELECT * FROM promotions WHERE user_id=? AND status='play' ORDER BY id DESC LIMIT 1",
    userId,
  );
  if (p && Date.now() - (p.last || p.created) >= PROMO_IDLE_MS) {
    settlePromotionAbandon(
      p,
      `超过 ${Math.round(PROMO_IDLE_MS / 60000)} 分钟没有作答，本场晋级赛按放弃处理，扣 1 星；回去打排位攒够 ${PROMOTION_STARS} 星再来。`,
    );
    return null;
  }
  return p;
}
function settlePromotionAbandon(p, reason) {
  const res = run(
    "UPDATE promotions SET status='over', result=?, ended=? WHERE id=? AND status='play'",
    reason,
    Date.now(),
    p.id,
  );
  if (res.changes)
    run(
      "UPDATE arena_ranks SET stars=MAX(0,stars-1), penalty=penalty+1, updated=? WHERE user_id=?",
      Date.now(),
      p.user_id,
    );
  return get("SELECT * FROM promotions WHERE id=?", p.id);
}
function promotionView(p) {
  if (!p) return null;
  const qs = JSON.parse(p.questions);
  const idx = p.correct + p.wrong;
  const q = p.status === "play" && idx < qs.length ? qs[idx] : null;
  const target = promoTarget(p.tier);
  const won = p.status === "over" && p.correct >= target;
  return {
    id: p.id,
    tier: p.tier,
    tierName: TIERS[p.tier],
    status: p.status,
    correct: p.correct,
    wrong: p.wrong,
    need: target,
    total: qs.length,
    index: idx,
    question: q
      ? {
          topic: q.topic,
          level: q.level,
          title: q.title,
          description: q.description,
          stdin_example: q.tests[0].in,
          expected: q.tests[0].out,
          source: q.source || "",
        }
      : null,
    idleLeft:
      p.status === "play"
        ? Math.max(
            0,
            Math.ceil(((p.last || p.created) + PROMO_IDLE_MS - Date.now()) / 1000),
          )
        : 0,
    idleMs: PROMO_IDLE_MS,
    result: p.status === "over" ? p.result : "",
    promoted: won,
    newTier: won ? TIERS[Math.min(TIERS.length - 1, p.tier + 1)] : "",
    codeworldReward: won ? rewardFor("promotion", String(p.id), p.user_id) : null,
  };
}
export function promotionInfo(user) {
  if (user.role !== "student") return null;
  const r = rankRow(user);
  const open = openPromotion(user.id);
  const last = open
    ? null
    : get(
        "SELECT * FROM promotions WHERE user_id=? AND status='over' ORDER BY ended DESC LIMIT 1",
        user.id,
      );
  return {
    need: PROMOTION_STARS,
    stars: r.stars,
    top: r.tier >= TIERS.length - 1,
    tierName: TIERS[Math.min(TIERS.length - 1, r.tier)],
    nextTier:
      r.tier < TIERS.length - 1 ? TIERS[Math.min(TIERS.length - 1, r.tier + 1)] : "",
    promoQuestions: PROMO_QUESTIONS[Math.min(PROMO_QUESTIONS.length - 1, r.tier)],
    promoTarget: promoTarget(r.tier),
    canStart:
      !open &&
      r.tier < TIERS.length - 1 &&
      r.stars >= PROMOTION_STARS &&
      !myOpenMatch(user.id),
    promotion: promotionView(open),
    last: promotionView(last),
  };
}
export async function promotionStart(user, ctx = {}) {
  if (user.role !== "student") throw bad(403, "只有学生账号可以打晋级赛。");
  const open = openPromotion(user.id);
  if (open) return promotionView(open);
  const me = get("SELECT id,name,class FROM users WHERE id=?", user.id);
  const r = rankRow(me);
  if (r.tier >= TIERS.length - 1)
    throw bad(400, "已是最高段位（王者），不需要晋级。");
  if (r.stars < PROMOTION_STARS)
    throw bad(400, `晋级赛需要满 ${PROMOTION_STARS} 星，当前 ${r.stars} 星。`);
  if (myOpenMatch(user.id))
    throw bad(409, "排位对局进行中，请先完成当前对局再打晋级赛。");
  const want = PROMO_QUESTIONS[Math.min(PROMO_QUESTIONS.length - 1, r.tier)];
  const avoid = promoUsedTitles(user.id);
  const qs = await promoMakeQuestions(ctx, r.tier, want, avoid);
  if (qs.length < want)
    throw bad(
      400,
      `本次凑不满 ${want} 道晋级题（AI 不可用且本段位题库不足：${qs.length}/${want}），请稍后再试，或让老师扩充本段位题库。`,
    );
  run(
    "INSERT INTO promotions(user_id,tier,status,correct,wrong,questions,created,last) VALUES(?,?,?,?,?,?,?,?)",
    user.id,
    r.tier,
    "play",
    0,
    0,
    JSON.stringify(qs),
    Date.now(),
    Date.now(),
  );
  return promotionView(
    get("SELECT * FROM promotions WHERE id=last_insert_rowid()"),
  );
}
export async function promotionAnswer(user, data) {
  if (user.role !== "student") throw bad(403, "只有学生账号可以打晋级赛。");
  const code = typeof data.code === "string" ? data.code.trim() : "";
  if (!code) throw bad(400, "请先粘贴代码，再提交判定。");
  if (code.length > 20000) throw bad(400, "代码请控制在 20000 字以内。");
  const p = openPromotion(user.id);
  if (!p) {
    const ended = get(
      "SELECT * FROM promotions WHERE user_id=? ORDER BY id DESC LIMIT 1",
      user.id,
    );
    if (ended && ended.status === "over" && Number(data.promotionId) === ended.id)
      throw bad(409, `这场晋级赛已经结束：${ended.result}`);
    throw bad(409, "当前没有进行中的晋级赛，请先点击“开始晋级赛”。");
  }
  if (Number(data.promotionId) !== p.id)
    throw bad(409, "这场晋级赛已经结束或不属于你，请刷新状态。");
  const qs = JSON.parse(p.questions);
  const idx = p.correct + p.wrong;
  if (idx >= qs.length) throw bad(409, "这场晋级赛已经到末题，请刷新状态。");
  const q = qs[idx];
  // 原样粘回模板（只有注释和 return 0）时不算答错、也不扣星：先提醒学生写出来。
  const bare = code
    .replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, " ")
    .replace(/\s+/g, "");
  if (
    /^(#include<stdio\.h>)?intmain\(void\)\{return0;\}$/.test(bare) ||
    (/完成这道题/.test(code) &&
      !/\b(scanf|printf|puts|putchar|getchar|fgets|fputs)\b/.test(code))
  )
    throw bad(
      400,
      "这道题还没写：照着题面把 scanf 读入和 printf 输出写出来再提交（空模板不算答错，也不扣星，本题还能再交）。",
    );
  const judged = await judge({ tests: JSON.stringify(q.tests) }, code);
  const pass = judged.passed === judged.total;
  const correct = p.correct + (pass ? 1 : 0);
  const wrong = p.wrong + (pass ? 0 : 1);
  const target = promoTarget(p.tier);
  const maxWrong = qs.length - target;
  let status = "play",
    result = "";
  const nt = Math.min(TIERS.length - 1, p.tier + 1);
  if (correct >= target) {
    status = "over";
    result = `晋级成功：${qs.length} 题里答对了 ${correct} 题（要求对 ${target} 题），段位升为${TIERS[nt]}，星数重置为 1 星。`;
  } else if (wrong > maxWrong) {
    status = "over";
    result = `晋级失败（${qs.length} 题里对 ${correct} 题、错 ${wrong} 题，最多允许错 ${maxWrong} 题），扣 1 星；回去打排位攒够 ${PROMOTION_STARS} 星再来。`;
  }
  tx(() => {
    const changed = run(
      "UPDATE promotions SET correct=?, wrong=?, status=?, result=?, ended=?, last=? WHERE id=? AND status='play'",
      correct,
      wrong,
      status,
      status === "over" ? result : "",
      status === "over" ? Date.now() : 0,
      Date.now(),
      p.id,
    ).changes;
    if (!changed) throw bad(409, "这场晋级赛已经结束，请刷新状态。");
    if (correct >= target) {
      run(
        "UPDATE arena_ranks SET tier=?, stars=1, updated=? WHERE user_id=?",
        nt,
        Date.now(),
        user.id,
      );
      awardPromotionWin({ userId: user.id, promotionId: p.id });
    } else if (wrong > maxWrong) {
      run(
        "UPDATE arena_ranks SET stars=MAX(0,stars-1), penalty=penalty+1, updated=? WHERE user_id=?",
        Date.now(),
        user.id,
      );
    }
    run(
      "INSERT INTO submissions(user_id,name,title,code,created) VALUES(?,?,?,?,?)",
      user.id,
      user.name,
      `晋级赛 · ${q.title}`,
      code,
      Date.now(),
    );
  });
  const view = promotionView(get("SELECT * FROM promotions WHERE id=?", p.id));
  view.judge = {
    passed: judged.passed,
    total: judged.total,
    stage: judged.stage,
    message: judged.message,
    detail: judged.detail,
  };
  return view;
}
// 学生主动结束晋级赛：不写完也不会被锁在排位赛页，按失败同规则扣 1 星。
export function promotionLeave(user) {
  if (user.role !== "student") throw bad(403, "只有学生账号可以打晋级赛。");
  const p = openPromotion(user.id);
  if (!p || p.status !== "play")
    throw bad(409, "当前没有进行中的晋级赛。");
  return promotionView(
    settlePromotionAbandon(
      p,
      `${user.name}主动放弃本场晋级赛（答对 ${p.correct} 题），扣 1 星；回去打排位攒够 ${PROMOTION_STARS} 星再来。`,
    ),
  );
}
export function leave(user) {
  const m = myOpenMatch(user.id);
  if (m && m.status === "wait")
    run("DELETE FROM arena_matches WHERE id=?", m.id);
  return { left: !!m && m.status === "wait" };
}
