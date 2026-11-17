// 段位题库生成器：为 8 个段位各生成至少 TARGET 道“AI 生题”（class=''），
// 每题都过真实编译判题（参考答案必须通过全部测试）才入库；重复题自动重试。
// 用法：node server/genbank.mjs [每段位目标题数，默认 20]
// 可反复运行（断点续跑）；模型不可用时该段位本轮跳过，下次再补。
import { get, all, run } from "./db.mjs";
import { aiQuestionForTier, TIERS, TIER_TOPICS } from "./arena.mjs";

const TARGET = Number(process.argv[2] || process.env.QBANK_TARGET || 20);
const CONCURRENCY = Number(process.env.QBANK_CONCURRENCY || 3);

function activeModelConfig() {
  const saved = get(
    "SELECT * FROM model_configs WHERE is_default=1 ORDER BY id DESC LIMIT 1",
  );
  return saved
    ? {
        base: saved.base_url.replace(/\/$/, ""),
        key: saved.api_key,
        model: saved.model,
      }
    : {
        base: (process.env.OMLX_BASE_URL || "").replace(/\/$/, ""),
        key: process.env.OMLX_API_KEY || "",
        model: process.env.OMLX_MODEL || "",
      };
}
const cfg = activeModelConfig();
const ctx = {
  modelConfig: () => cfg,
  headers: (c) => ({
    "Content-Type": "application/json",
    ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}),
  }),
};
if (!cfg.model) {
  console.error("没有可用模型（model_configs 或 OMLX_MODEL 未配置），退出。");
  process.exit(1);
}

const norm = (t) =>
  String(t || "")
    .toLowerCase()
    .replace(/[\s，。！？、:：;；()（）\[\]{}"'“”‘’]/g, "")
    .slice(0, 60);
const bigrams = (s) => {
  const g = new Set();
  for (let i = 0; i + 1 < s.length; i++) g.add(s.slice(i, i + 2));
  return g;
};
const jac = (a, b) => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return a.size + b.size ? inter / (a.size + b.size - inter) : 0;
};

// 启动清理：同段位内标题近似重复（如“宿舍水电费分摊/宿舍电费分摊”）只留最早一条。
{
  const rows = all(
    "SELECT id,title FROM arena_questions WHERE (class='' OR class IS NULL) AND source='AI生题' ORDER BY id",
  );
  const kept = [];
  let removed = 0;
  for (const r of rows) {
    const g = bigrams(norm(r.title));
    if (kept.some((k) => jac(k, g) > 0.6)) {
      run("DELETE FROM arena_questions WHERE id=?", r.id);
      removed++;
    } else kept.push(g);
  }
  if (removed) console.log(`清理近似重复题：删除 ${removed} 条`);
}

function existingTitles(topics) {
  return all("SELECT title, topic FROM arena_questions WHERE (class='' OR class IS NULL)")
    .filter((r) => topics.includes(r.topic))
    .map((r) => r.title);
}

function save(cls, q) {
  run(
    "INSERT INTO arena_questions(class,course,topic,level,title,description,stdin_example,expected,tests,answer,source,created) VALUES('','C语言程序设计',?,?,?,?,?,?,?,?,?,?)",
    q.topic,
    q.level,
    q.title,
    q.description,
    q.tests[0].in,
    q.tests[0].out,
    JSON.stringify(q.tests),
    q.answer,
    "AI生题",
    Date.now(),
  );
}

async function mapLimit(items, limit, fn) {
  const res = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try {
        res[k] = await fn(items[k]);
      } catch (e) {
        res[k] = null;
        console.log(`  ✗ 生成异常：${String(e.message).slice(0, 120)}`);
      }
    }
  });
  await Promise.all(workers);
  return res;
}

let grand = 0;
for (let tier = 0; tier < TIERS.length; tier++) {
  const topics = TIER_TOPICS[tier];
  let have = existingTitles(topics);
  const haveBigrams = have.map((t) => bigrams(norm(t)));
  const haveSet = new Set(have.map(norm));
  let missing = TARGET - have.length;
  console.log(`\n== ${TIERS[tier]}（${topics[0]}…${topics[topics.length - 1]}）已有 ${have.length}/${TARGET}`);
  let round = 0;
  while (missing > 0 && round < 6) {
    round++;
    const batch = Math.min(missing, CONCURRENCY * 2);
    const gen = await mapLimit(Array.from({ length: batch }, (_, i) => i), CONCURRENCY, () =>
      aiQuestionForTier(ctx, tier, have.slice(-40)),
    );
    for (const q of gen) {
      if (!q) continue;
      const k = norm(q.title);
      const g = bigrams(k);
      if (!k || haveSet.has(k) || haveBigrams.some((hb) => jac(hb, g) > 0.6))
        continue;
      try {
        save("", q);
      } catch (e) {
        console.log(`  ✗ 入库失败（跳过）：${String(e.message).slice(0, 100)}`);
        continue;
      }
      have.push(q.title);
      haveBigrams.push(g);
      haveSet.add(k);
      missing--;
      grand++;
      console.log(`  ✓ [${TIERS[tier]}] ${have.length}/${TARGET} ${q.title}`);
    }
    if (gen.every((g) => !g)) {
      console.log(`  ⚠ ${TIERS[tier]} 本轮 AI 全部失败（模型或判题不通过），下一段位。`);
      break;
    }
  }
  if (missing > 0)
    console.log(`  ！ ${TIERS[tier]} 还差 ${missing} 题（可重跑本脚本继续补）`);
}
console.log(`\n完成：本次新入库 ${grand} 题。当前段位题库：`);
for (let tier = 0; tier < TIERS.length; tier++)
  console.log(
    `  ${TIERS[tier]}: ${existingTitles(TIER_TOPICS[tier]).length}`,
  );
