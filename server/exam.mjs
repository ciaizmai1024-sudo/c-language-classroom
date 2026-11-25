// 考试成绩：Excel 导入、历次成绩对比表、学生多维度学习画像、AI 单人/全班分析。
import { all, get, run } from "./db.mjs";
import { complete } from "./workbench.mjs";
import { parseWorkbook } from "./xlsx.mjs";

const bad = (status, message) => Object.assign(Error(message), { status });
const DAY = 864e5;
const day = (ts) => new Date(ts + 8 * 3600e3).toISOString().slice(0, 10);

export function defaultClass() {
  return (
    get(
      "SELECT class FROM users WHERE role='student' AND class<>'' ORDER BY class LIMIT 1",
    )?.class || ""
  );
}

// ---------- Excel 导入 ----------
export function importScores(bytes, fileName) {
  const sheets = parseWorkbook(bytes);
  const knownIds = new Map(
    all("SELECT id,class FROM users").map((u) => [u.id, u.class]),
  );
  const results = [];
  for (const sheet of sheets) {
    let header = null;
    let hIdx = -1;
    for (let i = 0; i < Math.min(sheet.rows.length, 10); i++)
      if ((sheet.rows[i] || []).some((c) => /学号|账号/.test(c))) {
        header = sheet.rows[i];
        hIdx = i;
        break;
      }
    if (!header) continue;
    const at = (re) =>
      header.findIndex((c) => re.test(String(c || "").trim()));
    const idCol = at(/学号|账号|用户名/);
    const nameCol = at(/姓名/);
    const examCols = header
      .map((h, i) => ({ h: String(h || "").trim(), i }))
      .filter(
        (x) => x.h && x.i !== idCol && x.i !== nameCol && !/^(合计|平均|备注)/.test(x.h),
      );
    if (idCol < 0 || !examCols.length) continue;
    for (const col of examCols) {
      let name = col.h;
      if (
        !name ||
        ["成绩", "分数", "得分", "总分"].includes(name) ||
        name.length < 2
      )
        name =
          String(fileName || "").replace(/\.xlsx?$/i, "").trim() ||
          `未命名考试 ${day(Date.now())}`;
      const scores = [];
      const unknown = [];
      for (let r = hIdx + 1; r < sheet.rows.length; r++) {
        const row = sheet.rows[r] || [];
        const id = String(row[idCol] ?? "").trim();
        if (!/^[A-Za-z0-9_-]{3,}$/.test(id)) continue;
        const given = String(row[col.i] ?? "").trim();
        if (!given) continue; // 缺考
        const score = Number(given);
        if (!Number.isFinite(score) || score < 0 || score > 1000) continue;
        if (!knownIds.has(id)) {
          unknown.push(id);
          continue;
        }
        scores.push({ id, score });
      }
      if (!scores.length) continue;
      const cls =
        knownIds.get(scores[0].id) ||
        defaultClass();
      let exam = get("SELECT * FROM exams WHERE name=?", name);
      if (!exam)
        run(
          "INSERT INTO exams(name,class,count,created) VALUES(?,?,0,?)",
          name,
          cls,
          Date.now(),
        );
      exam = get("SELECT * FROM exams WHERE name=?", name);
      run("DELETE FROM exam_scores WHERE exam_id=?", exam.id);
      for (const s of scores)
        run(
          "INSERT INTO exam_scores(exam_id,user_id,score) VALUES(?,?,?)",
          exam.id,
          s.id,
          s.score,
        );
      const agg = get(
        "SELECT COUNT(*) c, AVG(score) a FROM exam_scores WHERE exam_id=?",
        exam.id,
      );
      run(
        "UPDATE exams SET count=?, avg=?, class=? WHERE id=?",
        agg.c,
        agg.a,
        cls,
        exam.id,
      );
      results.push({
        name,
        sheet: sheet.name,
        count: scores.length,
        unknown: unknown.slice(0, 12),
      });
    }
    // 只认第一个含“学号”表头且有成绩的工作表，避免把考勤表/分配表也当成绩导入。
    if (results.length) break;
  }
  if (!results.length)
    throw bad(
      400,
      "表格里没找到成绩列：第一行需要“学号”表头，旁边是成绩列（列名就是考试名）。",
    );
  return results;
}

export function removeExam(id) {
  const exam = get("SELECT * FROM exams WHERE id=?", Number(id));
  if (!exam) throw bad(404, "这场考试不存在。");
  run("DELETE FROM exams WHERE id=?", exam.id); // 成绩级联删除
  return { removed: exam.name };
}

// ---------- 成绩对比表 ----------
function examSeries(cls) {
  const exams = all(
    "SELECT id,name,class,count,avg,created FROM exams WHERE class=? ORDER BY created,id",
    cls,
  );
  const per = {};
  for (const e of exams) {
    const rows = all(
      "SELECT user_id,score FROM exam_scores WHERE exam_id=? ORDER BY score DESC",
      e.id,
    );
    const map = {};
    let lastScore = null;
    let rank = 0;
    rows.forEach((r, i) => {
      if (r.score !== lastScore) rank = i + 1; // 并列同名次
      lastScore = r.score;
      map[r.user_id] = { score: r.score, rank, of: rows.length };
    });
    per[e.id] = map;
  }
  return { exams, per };
}

function activeMaps(cls) {
  const since = Date.now() - 30 * DAY;
  const days = new Map();
  const add = (rows) => {
    for (const r of rows) {
      if (!days.has(r.user_id)) days.set(r.user_id, new Set());
      days.get(r.user_id).add(day(r.created));
    }
  };
  add(
    all(
      "SELECT user_id,created FROM attempts WHERE created>=? AND user_id IN (SELECT id FROM users WHERE class=?)",
      since,
      cls,
    ),
  );
  add(
    all(
      "SELECT user_id,created FROM submissions WHERE created>=? AND user_id IN (SELECT id FROM users WHERE class=?)",
      since,
      cls,
    ),
  );
  add(
    all(
      "SELECT user_id,created FROM run_logs WHERE created>=? AND user_id IN (SELECT id FROM users WHERE class=?)",
      since,
      cls,
    ),
  );
  add(
    all(
      "SELECT user_id,created FROM arena_answers WHERE created>=? AND user_id IN (SELECT id FROM users WHERE class=?)",
      since,
      cls,
    ),
  );
  add(
    all(
      `SELECT c.user_id,m.created FROM messages m JOIN conversations c ON m.conversation_id=c.id
       WHERE m.created>=? AND c.user_id IN (SELECT id FROM users WHERE class=?) AND m.role='user'`,
      since,
      cls,
    ),
  );
  const active = {};
  for (const [id, set] of days)
    active[id] = { days: set.size, last: [...set].sort().reverse()[0] || null };
  return active;
}

export function table(cls) {
  if (!cls) cls = defaultClass();
  const { exams, per } = examSeries(cls);
  const students = all(
    "SELECT id,name FROM users WHERE role='student' AND class=? ORDER BY id",
    cls,
  );
  const ranks = new Map(
    all("SELECT user_id,stars,wins,losses,tier FROM arena_ranks").map((r) => [
      r.user_id,
      r,
    ]),
  );
  const practice = new Map(
    all(
      `SELECT user_id,COUNT(*) c,SUM(correct) ok FROM attempts
       WHERE user_id IN (SELECT id FROM users WHERE class=?) GROUP BY user_id`,
      cls,
    ).map((r) => [r.user_id, r]),
  );
  const active = activeMaps(cls);
  const rows = students.map((u) => {
    let prev = null;
    const cells = {};
    for (const e of exams) {
      const cur = per[e.id][u.id] || null;
      cells[e.id] = cur
        ? {
            score: cur.score,
            rank: cur.rank,
            of: cur.of,
            scoreChange: prev ? +(cur.score - prev.score).toFixed(1) : null,
            rankChange: prev ? prev.rank - cur.rank : null,
          }
        : null;
      if (cur) prev = cur;
    }
    const rk = ranks.get(u.id);
    const pr = practice.get(u.id);
    return {
      id: u.id,
      name: u.name,
      cells,
      stars: rk?.stars || 0,
      wins: rk?.wins || 0,
      practiceOk: pr?.ok || 0,
      practiceAll: pr?.c || 0,
      activeDays: active[u.id]?.days || 0,
      lastActive: active[u.id]?.last || null,
    };
  });
  const meta = exams.map((e) => {
    const agg = get(
      "SELECT COUNT(*) c,AVG(score) a,MAX(score) mx,MIN(score) mn FROM exam_scores WHERE exam_id=?",
      e.id,
    );
    return {
      id: e.id,
      name: e.name,
      created: e.created,
      count: agg.c,
      avg: +(agg.a ?? 0).toFixed(1),
      max: agg.mx,
      min: agg.mn,
    };
  });
  const cache = {};
  for (const c of all("SELECT * FROM exam_ai"))
    cache[c.user_id] = {
      analysis: c.analysis,
      created: c.created,
      stats: c.stats ? JSON.parse(c.stats) : null,
    };
  return {
    class: cls,
    exams: meta,
    rows,
    classAi: cache["__class__"] || null,
    studentAi: Object.fromEntries(
      Object.entries(cache).filter(([k]) => k !== "__class__"),
    ),
  };
}

// ---------- 学生多维画像 ----------
function studentStats(userId) {
  const u = get("SELECT id,name,class,role FROM users WHERE id=?", userId);
  if (!u || u.role !== "student") throw bad(404, "学生不存在。");
  const n = (r, k) => Number(r?.[k] || 0);
  const practice = get(
    "SELECT COUNT(*) c,SUM(correct) ok FROM attempts WHERE user_id=?",
    userId,
  );
  const wrongTopics = all(
    "SELECT topic,COUNT(*) c FROM attempts WHERE user_id=? AND correct=0 GROUP BY topic ORDER BY c DESC LIMIT 6",
    userId,
  );
  const subs = get(
    "SELECT COUNT(*) c FROM submissions WHERE user_id=?",
    userId,
  );
  const arenaSubs = n(
    get(
      "SELECT COUNT(*) c FROM submissions WHERE user_id=? AND (title LIKE '排位赛%' OR title LIKE '晋级赛%')",
      userId,
    ),
    "c",
  );
  const runs = get(
    "SELECT COUNT(*) c,SUM(ok) ok FROM run_logs WHERE user_id=?",
    userId,
  );
  const mistakes = get(
    "SELECT COUNT(*) c,SUM(1-resolved) open FROM mistakes WHERE user_id=?",
    userId,
  );
  const chat = n(
    get(
      `SELECT COUNT(*) c FROM messages m JOIN conversations c ON m.conversation_id=c.id
       WHERE c.user_id=? AND m.role='user'`,
      userId,
    ),
    "c",
  );
  const rank = get(
    "SELECT stars,wins,losses,tier FROM arena_ranks WHERE user_id=?",
    userId,
  );
  const arena = get(
    "SELECT COUNT(*) c,SUM(passed) p,SUM(total) t FROM arena_answers WHERE user_id=?",
    userId,
  );
  const promo = get(
    "SELECT COUNT(*) c,SUM(correct) ok,SUM(wrong) bad FROM promotions WHERE user_id=? AND status='over'",
    userId,
  );
  const { exams, per } = examSeries(u.class);
  const examList = [];
  let prev = null;
  for (const e of exams) {
    const cur = per[e.id][u.id] || null;
    if (cur) {
      examList.push({
        name: e.name,
        score: cur.score,
        rank: cur.rank,
        of: cur.of,
        scoreChange: prev ? +(cur.score - prev.score).toFixed(1) : null,
        rankChange: prev ? prev.rank - cur.rank : null,
        classAvg: +(
          get("SELECT AVG(score) a FROM exam_scores WHERE exam_id=?", e.id)?.a || 0
        ).toFixed(1),
      });
      prev = cur;
    }
  }
  const days = new Set();
  for (const r of all(
    `SELECT created FROM attempts WHERE user_id=?1
     UNION ALL SELECT created FROM submissions WHERE user_id=?1
     UNION ALL SELECT created FROM run_logs WHERE user_id=?1
     UNION ALL SELECT created FROM arena_answers WHERE user_id=?1
     UNION ALL SELECT m.created FROM messages m JOIN conversations c ON m.conversation_id=c.id
       WHERE c.user_id=?1 AND m.role='user'`,
    userId,
  ))
    days.add(day(r.created));
  const recent = [...days].sort().reverse();
  const active14 = recent.filter(
    (d) => Date.now() - new Date(d + "T00:00:00+08:00").getTime() <= 14 * DAY,
  ).length;
  return {
    id: u.id,
    name: u.name,
    exams: examList,
    practice: {
      total: n(practice, "c"),
      correct: n(practice, "ok"),
      wrongTopics,
    },
    submissions: { total: n(subs, "c"), arenaOrPromotion: arenaSubs },
    runs: { total: n(runs, "c"), ok: n(runs, "ok") },
    mistakes: { total: n(mistakes, "c"), open: n(mistakes, "open") },
    chatMessages: chat,
    arena: {
      games: n(arena, "c"),
      passedCases: n(arena, "p"),
      totalCases: n(arena, "t"),
      wins: n(rank, "wins"),
      losses: n(rank, "losses"),
      stars: n(rank, "stars"),
      tier: n(rank, "tier"),
      promotions: { tries: n(promo, "c"), correct: n(promo, "ok") },
    },
    activity: { activeDays30: recent.length, activeDays14: active14, lastActive: recent[0] || null },
  };
}

// ---------- AI 分析 ----------
export async function analyze(user, data, ctx) {
  const stats = studentStats(String(data.userId || ""));
  const out = await complete(
    ctx,
    [
      {
        role: "system",
        content:
          "你是中职计算机班级 C 语言任课教师的学情分析助手。用中文写 Markdown，所有观点都必须有数据支撑，不编造、不空夸。",
      },
      {
        role: "user",
        content: `学生“${stats.name}”（学号 ${stats.id}）在平台的多维度数据（JSON）：
${JSON.stringify(stats)}

字段说明：exams 历次考试成绩（rank 班内名次，classAvg 班平均），practice 分层练习（wrongTopics 是练习错的知识点），submissions 提交代码次数（含排位/晋级），runs 在线编译运行，mistakes 错题本，chatMessages 提问数，arena 排位赛（games 场次 wins 胜场 stars 星数 tier 段位序号 0青铜…4王者），activity 活跃天数。

请输出（总字数 550 以内）：
## 总体判断（两三句，引用关键数字）
## 进步点（对比历次考试与平台数据，给证据）
## 不足与风险（指出具体知识点与学习习惯问题）
## 提升建议（3～5 条可执行动作，结合平台功能：分层练习/排位赛/晋级赛/错题本/学习对话）`,
      },
    ],
    { maxTokens: 1500, temperature: 0.3, timeoutMs: 150000 },
  );
  if (!out) throw Error("模型没有返回内容。");
  run(
    `INSERT INTO exam_ai(user_id,analysis,stats,created) VALUES(?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET analysis=excluded.analysis,stats=excluded.stats,created=excluded.created`,
    stats.id,
    out,
    JSON.stringify(stats),
    Date.now(),
  );
  return { analysis: out, created: Date.now(), stats };
}

export async function analyzeClass(user, data, ctx) {
  const cls = String(data.class || "") || user.class || defaultClass();
  const t = table(cls);
  if (!t.exams.length) throw bad(400, "还没有导入任何考试成绩。");
  const n = (r, k) => Number(r?.[k] || 0);
  const dist = t.exams.map((e) => {
    const rows = all(
      "SELECT score FROM exam_scores WHERE exam_id=? ORDER BY score DESC",
      e.id,
    );
    const top = Math.max(1, e.max || 100);
    const band = (lo) => rows.filter((r) => r.score >= top * lo).length;
    return {
      name: e.name,
      count: e.count,
      avg: e.avg,
      max: e.max,
      min: e.min,
      优秀: band(0.8),
      良好: band(0.6) - band(0.8),
      及格: band(0.4) - band(0.6),
      待提高: rows.length - band(0.4),
    };
  });
  const weakTopics = all(
    `SELECT topic,COUNT(*) total,SUM(correct=0) wrong FROM attempts
     WHERE user_id IN (SELECT id FROM users WHERE class=?)
     GROUP BY topic HAVING wrong>0 ORDER BY wrong DESC LIMIT 10`,
    cls,
  );
  const arenaAgg = get(
    `SELECT COUNT(DISTINCT a.user_id) players,COUNT(*) answers,SUM(a.passed) p,SUM(a.total) t
     FROM arena_answers a JOIN users u ON u.id=a.user_id WHERE u.class=?`,
    cls,
  );
  const movers = [];
  for (const r of t.rows)
    for (const e of t.exams) {
      const c = r.cells[e.id];
      if (c && c.scoreChange !== null)
        movers.push({ name: r.name, exam: e.name, change: c.scoreChange, rankChange: c.rankChange });
    }
  movers.sort((a, b) => b.change - a.change);
  const roster = t.rows.map((r) => {
    const last = [...t.exams].reverse().map((e) => r.cells[e.id]).find(Boolean);
    const practiceRate =
      r.practiceAll >= 3 ? Math.round((1000 * r.practiceOk) / r.practiceAll) / 10 : null;
    return {
      name: r.name,
      lastScore: last?.score ?? null,
      lastRank: last?.rank ?? null,
      change: last?.scoreChange ?? null,
      stars: r.stars,
      arenaWins: r.wins,
      practiceOk: r.practiceOk,
      practiceAll: r.practiceAll,
      activeDays30: r.activeDays,
    };
  });
  const stats = {
    class: cls,
    students: roster.length,
    exams: dist,
    weakTopics,
    arena: {
      players: n(arenaAgg, "players"),
      answers: n(arenaAgg, "answers"),
      passedCases: n(arenaAgg, "p"),
      totalCases: n(arenaAgg, "t"),
    },
    biggestProgress: movers.slice(0, 6),
    biggestDrop: movers.slice(-6).reverse(),
    roster,
  };
  const out = await complete(
    ctx,
    [
      {
        role: "system",
        content:
          "你是中职计算机班级 C 语言任课教师的全班学情分析助手。用中文写 Markdown，观点必须有数据支撑，点名要基于数据，不编造。",
      },
      {
        role: "user",
        content: `全班（${stats.students} 人）多维度数据（JSON）：
${JSON.stringify(stats)}

字段说明：exams 每场考试的分布（avg 平均、max/min、优秀/良好/及格/待提高按满分比例分档），weakTopics 全班练习错误最多的知识点，arena 排位赛整体数据，biggestProgress/biggestDrop 两次考试间进退步最大的学生，roster 每个学生最近一次成绩、相对上一场的变化 change、平台星数 stars、排位胜场、练习对错、近 30 天活跃天数。

请做全班全方位分析（800 字以内）：
## 总体水平与历次考试趋势（平均分、及格面、分布变化）
## 分层观察（领先/平稳/退步/需要重点关注 四类，各类点名列举）
## 共性薄弱知识点（结合 weakTopics 与考试，指出下一步该重讲什么）
## 平台使用与活跃度（谁在用、谁沉默，排位赛用例通过率说明什么）
## 教学与练习建议（5 条可落地动作，含具体人名与平台功能用法）`,
      },
    ],
    { maxTokens: 2200, temperature: 0.3, timeoutMs: 180000 },
  );
  if (!out) throw Error("模型没有返回内容。");
  run(
    `INSERT INTO exam_ai(user_id,analysis,stats,created) VALUES('__class__',?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET analysis=excluded.analysis,stats=excluded.stats,created=excluded.created`,
    out,
    JSON.stringify(stats),
    Date.now(),
  );
  return { analysis: out, created: Date.now(), stats };
}
