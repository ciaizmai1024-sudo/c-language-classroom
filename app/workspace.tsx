"use client";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import {
  BookOpen,
  ArrowUp,
  Plus,
  LogOut,
  Terminal,
  Check,
  CircleHelp,
  RotateCcw,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, type User } from "./api";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
} from "@/components/ui/table";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";
// 成绩分析页需要的类型与工具。
type ExamCellData = {
  score: number;
  rank: number;
  of: number;
  scoreChange: number | null;
  rankChange: number | null;
};
type ExamStats = {
  id?: string;
  name?: string;
  exams?: {
    name: string;
    score: number;
    rank: number;
    of: number;
    scoreChange: number | null;
    rankChange: number | null;
    classAvg: number;
  }[];
  practice?: {
    total: number;
    correct: number;
    wrongTopics: { topic: string; c: number }[];
  };
  submissions?: { total: number; arenaOrPromotion: number };
  runs?: { total: number; ok: number };
  mistakes?: { total: number; open: number };
  chatMessages?: number;
  arena?: {
    games: number;
    wins: number;
    losses: number;
    stars: number;
    tier: number;
    promotions: { tries: number; correct: number };
  };
  activity?: {
    activeDays30: number;
    activeDays14: number;
    lastActive: string | null;
  };
};
type ExamTableData = {
  class: string;
  exams: {
    id: number;
    name: string;
    created: number;
    count: number;
    avg: number;
    max: number;
    min: number;
  }[];
  rows: {
    id: string;
    name: string;
    cells: Record<string, ExamCellData | null>;
    stars: number;
    wins: number;
    practiceOk: number;
    practiceAll: number;
    activeDays: number;
    lastActive: string | null;
  }[];
  classAi: { analysis: string; created: number } | null;
  studentAi: Record<
    string,
    { analysis: string; created: number; stats: ExamStats | null }
  >;
};
async function fileToB64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function examCellView(c: ExamCellData | null) {
  if (!c) return <span className="muted">缺考</span>;
  const sc = c.scoreChange;
  const rc = c.rankChange;
  return (
    <div className="exam-cell">
      <b>{c.score}</b>
      {sc !== null && (
        <span
          className={sc > 0 ? "exam-up" : sc < 0 ? "exam-down" : "muted"}
        >
          {sc > 0 ? `分 ▲+${sc}` : sc < 0 ? `分 ▼${sc}` : "分 ±0"}
        </span>
      )}
      <span className="muted">
        名次 {c.rank}/{c.of}
      </span>
      {rc !== null && (
        <span
          className={rc > 0 ? "exam-up" : rc < 0 ? "exam-down" : "muted"}
        >
          {rc > 0 ? `名 ▲+${rc}` : rc < 0 ? `名 ▼${rc}` : "名 ±0"}
        </span>
      )}
    </div>
  );
}
const topics = [
  "数据表示与处理",
  "运算与表达式",
  "赋值语句与赋值表达式",
  "数据输入输出",
  "顺序结构",
  "选择结构和条件判断",
  "if语句",
  "选择结构的嵌套",
  "switch多分支选择结构",
  "while和do-while",
  "for语句",
  "循环嵌套结构",
  "break与continue控制循环语句",
  "一维数组",
  "二维数组",
  "字符数组",
  "函数定义",
  "函数调用",
  "函数嵌套与递归调用",
  "变量的作用域（局部变量和全局变量）",
  "文件打开与关闭",
  "文件的读写",
];
const modes = ["启发式答疑", "程序调试", "同类练习"];
const levels = ["", "基础巩固", "进阶练习", "综合应用"];

type Conversation = { id: string; topic: string; mode: string; title: string };
type Message = { role: string; content: string };
type Mistake = { id: number; topic: string; note: string; resolved: number };
type Progress = {
  topic: string;
  level: number;
  total: number;
  correct: number;
  bank: number;
};
type Question = {
  id: string;
  topic: string;
  level: number;
  text: string;
  options: string[];
  code: string;
  open: boolean;
  ticket: string;
  repeated: boolean;
};
type CodeWorldReward = {
  coins: number;
  xp: number;
  energy: number;
  level?: number;
  reason?: "first" | "corrected" | "review";
  energyCapped?: boolean;
  energyAfter?: number;
  key: string;
};
type Result = {
  correct: boolean;
  answer: string;
  explanation: string;
  reward?: CodeWorldReward;
  practiceReview?: boolean;
};
type HomeworkFile = {
  name: string;
  type: string;
  size: number;
  modified: number;
  url: string;
  downloadUrl: string;
};
type ModelConfig = {
  id: number;
  name: string;
  base_url: string;
  model: string;
  is_default: number;
};
type RunResult = {
  ok: boolean;
  stage: string;
  exit: number;
  stdout: string;
  stderr: string;
  hints?: string[];
};
type Submission = {
  id: number;
  user_id: string;
  name: string;
  title: string;
  code: string;
  created: number;
};
type ManagedStudent = {
  id: string;
  name: string;
  class: string;
  sessions: number;
};
type Records = {
  students: {
    id: string;
    name: string;
    class: string;
    conversations: number;
    attempts: number;
    correct: number;
    mistakes: number;
    submissions: number;
    runs: number;
    run_errors: number;
  }[];
  topics: { topic: string; count: number }[];
  runTopics: { topic: string; count: number }[];
  runLogs: {
    id: number;
    user_id: string;
    stage: string;
    ok: number;
    hints: string;
    topics: string;
    stdin: string;
    code: string;
    created: number;
  }[];
  attempts: unknown[];
};
type KnowledgeItem = { topic: string; learned: boolean; updated: number };
type KnowledgeState = {
  classes: string[];
  course: string;
  items: KnowledgeItem[];
};
type WBQuestion = {
  id: string;
  topic: string;
  level: number;
  text: string;
  code: string;
  options: string[];
  answer: string;
  explanation: string;
  open: boolean;
  ai?: boolean;
};
type WBAction = {
  type: string;
  text: string;
  data?: {
    student?: { id: string; name: string; class: string };
    question?: WBQuestion;
    items?: KnowledgeItem[];
    topic?: string;
    learned?: boolean;
  };
};
type WBChatResult = { reply: string; actions: WBAction[] };
type WBMessage = {
  id: number;
  role: string;
  content: string;
  detail: string;
  created: number;
};
type RankRow = {
  rank: number;
  id: string;
  name: string;
  class: string;
  stars: number;
  wins: number;
  losses: number;
  tier: string;
  tierIndex: number;
  scope: string;
};
type RankState = { classes: string[]; class: string; rows: RankRow[] };
type ArenaSummary = {
  stars: number;
  wins: number;
  losses: number;
  tier: string;
  tierIndex: number;
  top?: boolean;
  scope: string;
};
type PromoQuestion = {
  topic: string;
  level: number;
  title: string;
  description: string;
  stdin_example: string;
  expected: string;
  source?: string;
};
type PromotionView = {
  id: number;
  tier: number;
  tierName: string;
  status: "play" | "over";
  correct: number;
  wrong: number;
  need: number;
  total: number;
  index: number;
  question: PromoQuestion | null;
  result: string;
  promoted: boolean;
  newTier: string;
  idleLeft: number;
  idleMs: number;
  codeworldReward?: CodeWorldReward | null;
  judge?: {
    passed: number;
    total: number;
    stage: string;
    message: string;
    detail: {
      in: string;
      out: string;
      ok: boolean;
      actual?: string;
      note?: string;
    }[];
  };
};
const TIERS_LABEL = [
  "青铜",
  "白银",
  "黄金",
  "铂金",
  "钻石",
  "星耀",
  "王者",
  "荣耀",
];
type PromotionInfo = {
  need: number;
  stars: number;
  top: boolean;
  tierName?: string;
  nextTier?: string;
  promoQuestions?: number;
  promoTarget?: number;
  canStart: boolean;
  promotion: PromotionView | null;
  last: PromotionView | null;
};
type ArenaMatch = {
  id: number;
  status: "wait" | "play" | "over";
  ai: boolean;
  waited: number;
  aiLeft: number | null;
  deadline: number;
  secondsLeft?: number | null;
  question: {
    id: number;
    topic: string;
    level: number;
    title: string;
    description: string;
    stdin_example: string;
    expected: string;
    source: string;
    kind?: "code" | "mcq" | "blank";
    items?: { q: string; options?: string[] }[];
  };
  opponent: { name: string; ai: boolean };
  result?: {
    finished: boolean;
    win: boolean;
    text: string;
    pending?: boolean;
    star?: ArenaSummary;
    myUsed?: number | null;
    opponentUsed?: number | null;
    opponentAnswer?: string;
    opponentPassed?: string;
    codeworldReward?: CodeWorldReward | null;
  };
  myAnswer?: {
    passed: number;
    total: number;
    code: string;
    used?: number;
  } | null;
  judge?: {
    passed: number;
    total: number;
    stage: string;
    message: string;
    detail: {
      in: string;
      out: string;
      ok: boolean;
      actual?: string;
      note?: string;
    }[];
  };
};
type ArenaState = {
  rank: ArenaSummary;
  match: ArenaMatch | null;
  promotionInfo?: PromotionInfo | null;
  promotion?: PromotionView | null;
};
type ArenaArchive = {
  questions: Record<string, unknown>[];
  matches: {
    id: number;
    user_a: string;
    user_b: string;
    ai: number;
    question_id: number;
    status: string;
    winner: string;
    created: number;
  }[];
  answers: Record<string, unknown>[];
};
function parseActions(detail: string): WBAction[] {
  try {
    const v: unknown = JSON.parse(detail || "[]");
    return Array.isArray(v) ? (v as WBAction[]) : [];
  } catch {
    return [];
  }
}

function formatTime(ms: number) {
  const d = new Date(ms),
    p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function Choice({
  label,
  value,
  values,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  values: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="choice">
      <span>{label}</span>
      <Select
        value={value}
        onValueChange={(v) => v && onChange(v)}
        disabled={disabled}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {values.map((v) => (
            <SelectItem value={v} key={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
function MessageText({ text }: { text: string }) {
  return (
    <div className="message-text">
      {text.split(/(```[\s\S]*?```)/g).map((part, i) =>
        part.startsWith("```") ? (
          <pre key={i}>
            <code>{part.replace(/^```[^\n]*\n?/, "").replace(/```$/, "")}</code>
          </pre>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </div>
  );
}
function WorkbenchCard({ action }: { action: WBAction }) {
  const q = action.data?.question,
    student = action.data?.student;
  if (action.type === "question" && q)
    return (
      <div className="wb-card">
        <p className="wb-card-title">
          {q.ai ? "AI 原创题" : "题库原创练习"} · {q.topic}
        </p>
        <p>{q.text}</p>
        {q.code ? (
          <pre>
            <code>{q.code}</code>
          </pre>
        ) : null}
        {q.options?.length ? (
          <ol className="wb-options">
            {q.options.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ol>
        ) : (
          <p className="muted">（简答 / 程序阅读题）</p>
        )}
        <details>
          <summary>查看答案与讲解（建议抽到学生作答后再展开）</summary>
          <p>答案：{q.answer}</p>
          {q.explanation ? <p>{q.explanation}</p> : null}
        </details>
      </div>
    );
  if (action.type === "pick_student" && student)
    return (
      <div className="wb-card picked">
        🎯 已抽中学生：<b>{student.name}</b>（学号 {student.id}）
      </div>
    );
  if (action.type === "knowledge_list" && action.data?.items?.length)
    return (
      <div className="wb-card">
        {action.data.items.map((item) => (
          <span className="wb-chip" key={item.topic}>
            {item.topic}
          </span>
        ))}
      </div>
    );
  return null;
}
const CodeWorld = lazy(() => import("./codeworld/CodeWorldApp").then(({ CodeWorldApp }) => ({ default: CodeWorldApp })));

export default function Workspace({ user, onExit }: { user: User; onExit: () => void }) {
  const [tab, setTab] = useState(() =>
    /^\/homework\/?$/.test(window.location.pathname) ? "homework" : "chat",
  );
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{
    connected: boolean;
    ready: boolean;
    model: string;
  } | null>(null);
  const [topic, setTopic] = useState("运算与表达式"),
    [mode, setMode] = useState(modes[0]);
  const [conversations, setConversations] = useState<Conversation[]>([]),
    [active, setActive] = useState<Conversation | null>(null),
    [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(""),
    [sending, setSending] = useState(false),
    [loadingConversation, setLoadingConversation] = useState(false),
    [queuePos, setQueuePos] = useState(0);
  const [mistakes, setMistakes] = useState<Mistake[]>([]),
    [progress, setProgress] = useState<Progress[]>([]),
    [records, setRecords] = useState<Records | null>(null),
    [managedStudents, setManagedStudents] = useState<ManagedStudent[]>([]),
    [studentFilter, setStudentFilter] = useState(""),
    [resettingId, setResettingId] = useState(""),
    [modelConfigs, setModelConfigs] = useState<ModelConfig[]>([]),
    [homework, setHomework] = useState<HomeworkFile[]>([]),
    [homeworkPreview, setHomeworkPreview] = useState<HomeworkFile | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]),
    [codeText, setCodeText] = useState(""),
    [codeTitle, setCodeTitle] = useState(""),
    [codeFilter, setCodeFilter] = useState(""),
    [openCode, setOpenCode] = useState(0),
    [runInput, setRunInput] = useState(""),
    [runResult, setRunResult] = useState<RunResult | null>(null),
    [codeLock, setCodeLock] = useState(0);
  const [question, setQuestion] = useState<Question | null>(null),
    [answer, setAnswer] = useState(""),
    [result, setResult] = useState<Result | null>(null),
    [practiceTopic, setPracticeTopic] = useState("运算与表达式");
  const [kb, setKb] = useState<KnowledgeState | null>(null),
    [wbClass, setWbClass] = useState(""),
    [wbCourse, setWbCourse] = useState(""),
    [wbMessages, setWbMessages] = useState<WBMessage[]>([]),
    [wbInput, setWbInput] = useState(""),
    [wbSending, setWbSending] = useState(false);
  const [rank, setRank] = useState<RankState | null>(null),
    [rankClass, setRankClass] = useState(""),
    [arena, setArena] = useState<ArenaState | null>(null),
    [arenaCode, setArenaCode] = useState(
      "#include <stdio.h>\n\nint main(void) {\n    // 完成这道题\n    return 0;\n}\n",
    ),
    [promoCode, setPromoCode] = useState(
      "#include <stdio.h>\n\nint main(void) {\n    // 完成这道题\n    return 0;\n}\n",
    ),
    [quizAnswers, setQuizAnswers] = useState<string[]>([]),
    [arenaBusy, setArenaBusy] = useState(false);
  const [examsData, setExamsData] = useState<ExamTableData | null>(null),
    [examSel, setExamSel] = useState(""),
    [examBusy, setExamBusy] = useState(false);
  const examFile = useRef<HTMLInputElement>(null);
  const [arenaLog, setArenaLog] = useState<ArenaArchive | null>(null),
    [clock, setClock] = useState(() => Date.now()),
    [matchFetchedAt, setMatchFetchedAt] = useState(0);
  // 避免前端写死的列表与服务器不一致（选了一个却被服务器拒绝）；
  // 没录入题目的知识点先从下拉里隐藏，免得选了抽不出题。
  const topicChoices = progress.length
    ? progress.filter((p) => p.bank > 0).map((p) => p.topic)
    : topics;
  const chatTopic = topicChoices.includes(topic) ? topic : topicChoices[0];
  const practiceChoice = topicChoices.includes(practiceTopic)
    ? practiceTopic
    : topicChoices[0];
  const abort = useRef<AbortController | null>(null),
    end = useRef<HTMLDivElement>(null),
    streaming = useRef(false),
    requestVersion = useRef(0);
  async function loadConversations() {
    setConversations(await api<Conversation[]>("/conversations"));
  }
  async function loadMistakes() {
    setMistakes(await api<Mistake[]>("/mistakes"));
  }
  async function loadProgress() {
    setProgress(await api<Progress[]>("/progress"));
  }
  async function checkModel() {
    setStatus(await api("/status"));
  }
  async function loadModelConfigs() {
    if (user?.role === "teacher")
      setModelConfigs(await api<ModelConfig[]>("/teacher/models"));
  }
  async function loadHomework() {
    const files = await api<HomeworkFile[]>("/homework");
    setHomework(files);
    setHomeworkPreview((current) =>
      current && files.some((file) => file.name === current.name)
        ? current
        : null,
    );
  }
  async function loadSubmissions() {
    setSubmissions(await api<Submission[]>("/submissions"));
  }
  async function loadKnowledge(cls = wbClass) {
    const state = await api<KnowledgeState>(
      "/teacher/knowledge?class=" + encodeURIComponent(cls || ""),
    );
    setKb(state);
    setWbCourse(state.course);
    if (!cls && state.classes[0]) setWbClass(state.classes[0]);
  }
  async function loadWorkbench() {
    setWbMessages(await api<WBMessage[]>("/workbench/history"));
  }
  async function toggleKnowledge(topic: string, learned: boolean) {
    await api("/teacher/knowledge", "POST", {
      class: wbClass,
      course: wbCourse,
      topic,
      learned,
    });
    await loadKnowledge(wbClass);
  }
  async function sendWorkbench(e: { preventDefault(): void }) {
    e.preventDefault();
    const value = wbInput.trim();
    if (!value || wbSending) return;
    setWbSending(true);
    setError("");
    try {
      const r = await api<WBChatResult>("/workbench/chat", "POST", {
        message: value,
        class: wbClass,
        course: wbCourse,
      });
      const now = Date.now();
      setWbMessages((current) => [
        ...current,
        { id: now, role: "user", content: value, detail: "", created: now },
        {
          id: now + 1,
          role: "assistant",
          content: r.reply,
          detail: JSON.stringify(r.actions),
          created: now,
        },
      ]);
      setWbInput("");
      if (r.actions.some((a) => a.type === "mark"))
        await loadKnowledge(wbClass);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWbSending(false);
    }
  }
  async function loadStudents() {
    setManagedStudents(await api<ManagedStudent[]>("/teacher/students"));
  }
  async function resetStudentPassword(s: ManagedStudent) {
    if (
      !window.confirm(
        `确定将学生「${s.name}」（学号 ${s.id}）的密码重置为 1234567890？\n重置后该学生当前登录会话会被退出，需使用新密码重新登录。`,
      )
    )
      return;
    setResettingId(s.id);
    setError("");
    setNotice("");
    try {
      const r = await api<{
        ok: boolean;
        id: string;
        name: string;
        revoked: number;
      }>("/teacher/students/reset-password", "POST", { id: s.id });
      setManagedStudents((rows) =>
        rows.map((x) => (x.id === s.id ? { ...x, sessions: 0 } : x)),
      );
      setNotice(
        `已将 ${r.name}（${r.id}）的密码重置为 1234567890` +
          (r.revoked > 0 ? `，并退出其 ${r.revoked} 个在线会话。` : "。"),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setResettingId("");
    }
  }
  async function loadRank(cls = rankClass) {
    const r = await api<RankState>(
      "/rank?class=" + encodeURIComponent(cls || ""),
    );
    setRank(r);
    if (!cls && r.class) setRankClass(r.class);
    if (user?.role === "teacher")
      setArenaLog(await api<ArenaArchive>("/teacher/arena"));
  }
  async function loadArena(matchId?: number) {
    setArena(await api<ArenaState>("/arena/status" + (matchId ? `?matchId=${matchId}` : "")));
  }
  async function joinArena() {
    setArenaBusy(true);
    setError("");
    try {
      setArena(await api<ArenaState>("/arena/join", "POST", {}));
    } catch (e) {
      setError((e as Error).message);
      // 可能是页面状态陈旧（比如服务端已派 AI 结算）；拉一次最新状态。
      void loadArena().catch(() => {});
    } finally {
      setArenaBusy(false);
    }
  }
  async function leaveArena() {
    setArenaBusy(true);
    try {
      await api("/arena/leave", "POST", {});
      await loadArena();
    } finally {
      setArenaBusy(false);
    }
  }
  async function surrenderArena() {
    const match = arena?.match;
    if (!match || match.status !== "play" || arenaBusy) return;
    if (!window.confirm("确定认输？本局立即结束，你记负但不扣星；真人对手记胜并加1星。")) return;
    setArenaBusy(true);
    try {
      setArena(await api<ArenaState>("/arena/surrender", "POST", { matchId: match.id }));
    } catch (e) {
      setError((e as Error).message);
      void loadArena(match.id).catch(() => {});
    } finally {
      setArenaBusy(false);
    }
  }
  async function submitArena() {
    const match = arena?.match;
    if (!match || arenaBusy) return;
    setArenaBusy(true);
    setError("");
    try {
      const quiz =
        match.question.kind === "mcq" || match.question.kind === "blank";
      const r = await api<ArenaState>(
        "/arena/answer",
        "POST",
        quiz
          ? { matchId: match.id, answers: quizAnswers }
          : { matchId: match.id, code: arenaCode },
      );
      setArena(r);
      setNotice(
        r.match?.judge
          ? `判定完成：${r.match.judge.message}`
          : "提交完成，等待判定。",
      );
    } catch (e) {
      setError((e as Error).message);
      void loadArena().catch(() => {});
    } finally {
      setArenaBusy(false);
    }
  }
  // 成绩分析：导入 Excel、历次对比表、单人/全班 AI 画像。
  async function loadExams() {
    setExamsData(await api<ExamTableData>("/teacher/exams"));
  }
  async function onExamFile(file: File | undefined) {
    if (!file) return;
    setExamBusy(true);
    try {
      const b64 = await fileToB64(file);
      const r = await api<{ imported: { name: string; count: number; unknown: string[] }[]; table: ExamTableData }>(
        "/teacher/exams/import",
        "POST",
        { file: b64, name: file.name },
      );
      setExamsData(r.table);
      setNotice(
        `已导入：${r.imported
          .map(
            (i) =>
              `${i.name}（${i.count} 人${i.unknown.length ? `，${i.unknown.length} 个学号不存在已跳过` : ""}）`,
          )
          .join("；")}`,
      );
    } finally {
      setExamBusy(false);
    }
  }
  async function runAnalyze(id: string) {
    setExamBusy(true);
    try {
      const r = await api<{ analysis: string; created: number; stats: ExamStats }>(
        "/teacher/exams/analyze",
        "POST",
        { userId: id },
      );
      setExamsData((prev) =>
        prev
          ? {
              ...prev,
              studentAi: {
                ...prev.studentAi,
                [id]: { analysis: r.analysis, created: r.created, stats: r.stats },
              },
            }
          : prev,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExamBusy(false);
    }
  }
  function pickStudent(id: string) {
    setExamSel(id);
    if (!examsData?.studentAi[id]) void act(() => runAnalyze(id));
  }
  async function runClassAnalyze() {
    setExamBusy(true);
    setExamSel("__class__");
    try {
      const r = await api<{ analysis: string; created: number }>(
        "/teacher/exams/analyze-class",
        "POST",
        {},
      );
      setExamsData((prev) =>
        prev
          ? { ...prev, classAi: { analysis: r.analysis, created: r.created } }
          : prev,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExamBusy(false);
    }
  }
  // 晋级赛：满 10 星可打；青铜出 2 题（对 1 题即升），其余段位 4–9 题、答对约 2/3；空模板提交不算答错也不扣星。
  async function startPromotion() {
    setArenaBusy(true);
    setError("");
    try {
      const r = await api<{
        rank: ArenaSummary;
        promotion: PromotionView;
        promotionInfo: PromotionInfo;
      }>("/arena/promotion/start", "POST", {});
      setArena((prev) => ({
        ...(prev ?? { rank: r.rank, match: null }),
        ...r,
      }));
      setPromoCode(
        "#include <stdio.h>\n\nint main(void) {\n    // 完成这道题\n    return 0;\n}\n",
      );
    } catch (e) {
      setError((e as Error).message);
      void loadArena().catch(() => {});
    } finally {
      setArenaBusy(false);
    }
  }
  // 主动结束晋级赛：写不出来也不会被锁在排位赛页；按失败同规则扣 1 星。
  async function leavePromotion() {
    const p = arena?.promotion ?? arena?.promotionInfo?.promotion;
    if (!p || p.status !== "play" || arenaBusy) return;
    if (
      !window.confirm(
        "确定放弃本场晋级赛？本局立即结束，按失败处理扣 1 星；回去打排位攒够 10 星再来。",
      )
    )
      return;
    setArenaBusy(true);
    setError("");
    try {
      const r = await api<{
        rank: ArenaSummary;
        promotion: PromotionView;
        promotionInfo: PromotionInfo;
      }>("/arena/promotion/leave", "POST", {});
      setArena((prev) => ({
        ...(prev ?? { rank: r.rank, match: null }),
        ...r,
      }));
      setPromoCode("");
      setNotice(`已放弃本场晋级赛：${r.promotion.result || "扣 1 星。"}`);
    } catch (e) {
      setError((e as Error).message);
      void loadArena().catch(() => {});
    } finally {
      setArenaBusy(false);
    }
  }
  async function submitPromotion() {
    const p = arena?.promotion ?? arena?.promotionInfo?.promotion;
    if (!p || p.status !== "play" || arenaBusy) return;
    setArenaBusy(true);
    setError("");
    try {
      const r = await api<{
        rank: ArenaSummary;
        promotion: PromotionView;
        promotionInfo: PromotionInfo;
      }>("/arena/promotion/answer", "POST", {
        promotionId: p.id,
        code: promoCode,
      });
      setArena((prev) => ({
        ...(prev ?? { rank: r.rank, match: null }),
        ...r,
      }));
      setNotice(`本题判定：${r.promotion.judge?.message ?? "完成"}`);
      setPromoCode(
        "#include <stdio.h>\n\nint main(void) {\n    // 完成这道题\n    return 0;\n}\n",
      );
    } catch (e) {
      setError((e as Error).message);
      void loadArena().catch(() => {});
    } finally {
      setArenaBusy(false);
    }
  }
  // 匹配中时自动刷新状态；约 20 秒没人入池，服务端会自动派同段位 AI 对手。
  useEffect(() => {
    if (tab !== "arena" || !arena?.match || arena.match.status !== "wait")
      return;
    const timer = setInterval(() => {
      void loadArena().catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, arena?.match?.id, arena?.match?.status]);
  // 倒计时以服务端下发的剩余秒数为基准，本地只走时间差；
  // 学生机时钟不准（快/慢几小时）也不会把倒计时算成几千分钟。
  useEffect(() => {
    if (!arena?.match) return;
    setMatchFetchedAt(Date.now());
    setClock(Date.now());
  }, [arena?.match]);
  useEffect(() => {
    if (!arena?.match || arena.match.status === "over") return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [arena?.match?.id, arena?.match?.status]);
  const matchLeft = arena?.match
    ? Math.max(
        0,
        (arena.match.secondsLeft ??
          Math.ceil((arena.match.deadline - clock) / 1000)) -
          Math.max(0, Math.floor((clock - matchFetchedAt) / 1000)),
      )
    : 0;
  // 对手提交、认输或超时后轮询结果；失败时下次继续重试。
  useEffect(() => {
    const m = arena?.match;
    if (tab !== "arena" || !m || m.status !== "play") return;
    const timer = setInterval(() => {
      if (!arenaBusy) void loadArena(m.id).catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, arena?.match?.id, arena?.match?.status, arenaBusy]);
  // 对局或晋级赛未结束不再锁死其他页面：离开不会中断，服务端会按时收尾
  // （排位赛 10 分钟未判定自动结算，晋级赛 20 分钟无作答自动放弃并扣 1 星）。
  const promoView = arena?.promotion ?? arena?.promotionInfo?.promotion ?? null;
  const promoOpen = !!promoView && promoView.status === "play";
  // 新对局开始时清空答题选择（青铜答题局：选择题/填空题）。
  useEffect(() => {
    const items = arena?.match?.question?.items;
    setQuizAnswers(Array(items?.length ?? 0).fill(""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arena?.match?.id, arena?.match?.question?.id]);
  const busyArena =
    user?.role === "student" &&
    ((!!arena?.match && arena.match.status !== "over") || promoOpen);
  // 离开本页时也保持同步，对局或晋级赛一结束就提醒学生回去看结果。
  const wasBusyRef = useRef(false);
  useEffect(() => {
    if (!busyArena) {
      if (wasBusyRef.current && tab !== "arena")
        setNotice("排位赛或晋级赛已结束，切到“排位赛”页查看结果。");
      wasBusyRef.current = false;
      return;
    }
    wasBusyRef.current = true;
    if (tab === "arena") return;
    const timer = setInterval(() => void loadArena().catch(() => {}), 20000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busyArena, tab]);
  async function submitCode() {
    lockCodeButtons();
    const item = await api<Submission>("/submissions", "POST", {
      code: codeText,
      title: codeTitle,
    });
    setSubmissions([item, ...submissions].slice(0, 200));
    setCodeTitle("");
    setOpenCode(item.id);
    setNotice(
      `提交成功：${formatTime(item.created)} · 学号 ${item.user_id} · 姓名 ${item.name}。按钮停用 15 秒，避免重复提交。`,
    );
  }
  async function runCode() {
    lockCodeButtons();
    setRunResult(null);
    setNotice("已发送，正在编译运行……按钮停用 15 秒，请耐心等待结果。");
    const r = await api<RunResult>("/run", "POST", {
      code: codeText,
      stdin: runInput,
    });
    setRunResult(r);
    setNotice(
      r.ok
        ? r.hints?.length
          ? "编译运行完成，但编译器有提醒，见下方。"
          : "编译运行完成，结果见下方输出。"
        : r.stage === "编译"
          ? "编译没有通过，中文提示见下方。"
          : "程序没有正常结束，中文提示见下方。",
    );
  }
  function readCodeFile(file?: File | null) {
    if (!file) return;
    if (file.size > 100 * 1024) {
      setError("代码文件请控制在 100 KB 以内。");
      return;
    }
    void file
      .text()
      .then((text) => setCodeText(text))
      .catch(() => setError("读取代码文件失败，请直接粘贴代码。"));
  }
  function clearUser() {
    abort.current?.abort();
    requestVersion.current++;
    onExit();
  }
  const lockTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  function lockCodeButtons() {
    setCodeLock(15);
    if (lockTimer.current) clearInterval(lockTimer.current);
    lockTimer.current = setInterval(() => {
      setCodeLock((n) => {
        if (n <= 1) {
          if (lockTimer.current) clearInterval(lockTimer.current);
          lockTimer.current = null;
          return 0;
        }
        return n - 1;
      });
    }, 1000);
  }
  useEffect(
    () => () => {
      if (lockTimer.current) clearInterval(lockTimer.current);
    },
    [],
  );
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (user.role === "student")
      void loadArena().catch((e) => setError(e.message));
  }, [user.id, user.role]);
  useEffect(() => {
    if (tab === "chat") {
      void loadConversations().catch((e) => setError(e.message));
      void checkModel().catch(() => {});
    }
    if (tab === "homework") void act(loadHomework);
    if (tab === "mistakes") void act(loadMistakes);
    if (tab === "progress") void act(loadProgress);
    if (tab === "settings") void act(loadModelConfigs);
  }, [tab]);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages]);
  async function uploadHomework(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const input = form.elements.namedItem("homework-file") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) throw Error("请选择作业文件。");
    const data = new FormData();
    data.append("file", file);
    const r = await fetch("/api/teacher/homework", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-Classroom-Request": "1" },
      body: data,
    });
    const value = (await r.json()) as { error?: string };
    if (!r.ok) throw Error(value.error || "上传失败，请重试。");
    form.reset();
    await loadHomework();
    setNotice("作业上传成功，学生刷新页面后即可查看。");
  }
  async function act(fn: () => Promise<void>) {
    setError("");
    setNotice("");
    setPending(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  function newChat() {
    requestVersion.current++;
    setActive(null);
    setMessages([]);
    setInput("");
    setError("");
    setNotice("");
    setLoadingConversation(false);
  }
  async function openConversation(c: Conversation) {
    const version = ++requestVersion.current;
    setLoadingConversation(true);
    await act(async () => {
      const data = await api<Message[]>("/conversations/" + c.id);
      if (version !== requestVersion.current) return;
      setActive(c);
      setTopic(c.topic);
      setMode(c.mode);
      setMessages(data);
      setInput("");
    });
    if (version === requestVersion.current) setLoadingConversation(false);
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || streaming.current || loadingConversation) return;
    streaming.current = true;
    setError("");
    setNotice("");
    setSending(true);
    const content = input.trim(),
      prior = messages,
      version = requestVersion.current;
    let completed = false;
    try {
      let c = active;
      if (!c) {
        c = await api<Conversation>("/conversations", "POST", {
          topic: chatTopic,
          mode,
        });
        setActive(c);
      }
      setInput("");
      setMessages([
        ...prior,
        { role: "user", content },
        { role: "assistant", content: "" },
      ]);
      abort.current = new AbortController();
      const r = await fetch("/api/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Classroom-Request": "1",
        },
        body: JSON.stringify({ conversationId: c.id, content }),
        signal: abort.current.signal,
      });
      if (!r.ok) {
        const data = (await r.json()) as { error: string };
        if (r.status === 401)
          window.dispatchEvent(new Event("session-expired"));
        throw Error(data.error);
      }
      if (!r.body) throw Error("响应为空。");
      const reader = r.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "",
        text = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === "error") throw Error(event.message);
          if (event.type === "done") completed = true;
          if (event.type === "queue") {
            setQueuePos(event.position);
            setNotice(
              `模型忙，你在排队中（前面还有 ${event.position - 1} 位同学）。`,
            );
          }
          if (event.type === "delta") {
            text += event.text;
            setMessages([
              ...prior,
              { role: "user", content },
              { role: "assistant", content: text },
            ]);
          }
        }
      }
      if (!completed) throw Error("回复中断，本轮尚未确认保存。");
      void loadConversations().catch(() => {});
    } catch (e) {
      if (version !== requestVersion.current) return;
      setError(
        (e as Error).name === "AbortError"
          ? "已停止生成。"
          : "本轮发送失败：" + (e as Error).message,
      );
      setInput(content);
      setMessages(prior);
    } finally {
      setSending(false);
      setQueuePos(0);
      streaming.current = false;
      abort.current = null;
    }
  }
  async function loadQuestion() {
    await act(async () => {
      setQuestion(
        await api<Question>(
          "/practice?topic=" + encodeURIComponent(practiceChoice),
        ),
      );
      setAnswer("");
      setResult(null);
    });
  }

  return (
    <main className="workspace">
      <header className="topbar">
        <div className="wordmark">
          <span className="brand-icon">
            C<span>_</span>
          </span>
          <div>
            C 语言学习室<small>职教高考 · 课堂学习助手</small>
          </div>
        </div>
        <div className="account">
          <span>
            {user.name} <small>{user.id}</small>
          </span>
          <Button
            variant="ghost"
            disabled={sending || pending}
            onClick={() =>
              act(async () => {
                await api("/logout", "POST", {});
                clearUser();
              })
            }
          >
            <LogOut />
            退出
          </Button>
        </div>
      </header>
      <div className="workspace-body">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">LEARNING WORKSPACE</p>
            <h1>今天，弄懂一个新问题。</h1>
          </div>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => act(checkModel)}
            className="model-status"
          >
            <span className={"status-dot " + (status?.ready ? "online" : "")} />
            {status === null
              ? "检查模型状态"
              : status.ready
                ? "本地模型已连接"
                : status.connected
                  ? "模型待配置"
                  : "模型待连接"}
            <RotateCcw size={14} />
          </Button>
        </div>
        <Tabs
          value={tab}
          onValueChange={(v) => {
            if (!sending && !loadingConversation) {
              setTab(String(v));
              setError("");
              setNotice("");
              if (v === "teacher")
                act(async () =>
                  setRecords(await api<Records>("/teacher/records")),
                );
              if (v === "students") void act(loadStudents);
              if (v === "code") act(loadSubmissions);
              if (v === "ai" && !kb)
                void act(async () => {
                  await loadKnowledge();
                  await loadWorkbench();
                });
              if (v === "rank") void act(() => loadRank());
              if (v === "arena") void act(loadArena);
              if (v === "exams") void act(loadExams);
            }
          }}
        >
          <TabsList className="main-tabs">
            <TabsTrigger value="chat" disabled={sending}>
              学习对话
            </TabsTrigger>
            <TabsTrigger value="practice" disabled={sending}>
              分层练习
            </TabsTrigger>
            <TabsTrigger value="homework" disabled={sending}>
              教师作业
            </TabsTrigger>
            <TabsTrigger value="code" disabled={sending}>
              提交代码
            </TabsTrigger>
            <TabsTrigger value="mistakes" disabled={sending}>
              我的错题
            </TabsTrigger>
            <TabsTrigger value="progress" disabled={sending}>
              学习记录
            </TabsTrigger>
            <TabsTrigger value="rank" disabled={sending}>
              段位排名
            </TabsTrigger>
            {user.role === "student" && (
              <TabsTrigger value="arena" disabled={sending}>
                {busyArena ? "排位赛·未结束" : "排位赛"}
              </TabsTrigger>
            )}
            {user.role === "teacher" && (
              <TabsTrigger value="teacher" disabled={sending}>
                教师概览
              </TabsTrigger>
            )}
            {user.role === "teacher" && (
              <TabsTrigger value="students" disabled={sending}>
                管理学生
              </TabsTrigger>
            )}
            {user.role === "teacher" && (
              <TabsTrigger value="exams" disabled={sending}>
                成绩分析
              </TabsTrigger>
            )}
            {user.role === "teacher" && (
              <TabsTrigger value="ai" disabled={sending}>
                AI工作台
              </TabsTrigger>
            )}
            <TabsTrigger value="codeworld" disabled={sending}>
              CodeWorld
            </TabsTrigger>
            <TabsTrigger value="settings" disabled={sending}>
              账号设置
            </TabsTrigger>
          </TabsList>
          {busyArena && tab !== "arena" ? (
            <div className="notice banner" role="status">
              你有一场{promoOpen ? "晋级赛" : "排位赛"}还没结束。离开本页不会中断；{" "}
              {promoOpen
                ? "但晋级赛 20 分钟没有作答会自动按放弃处理（扣 1 星）。"
                : "排位赛 10 分钟内没判定会自动结算。"}
              <Button
                variant="outline"
                onClick={() => {
                  setTab("arena");
                  void act(loadArena);
                }}
              >
                回到对局
              </Button>
            </div>
          ) : null}
          {error && (
            <div className="error banner" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="notice banner" role="status">
              {notice}
            </div>
          )}
          <TabsContent value="chat">
            <div className="chat-layout">
              <section className="history-panel">
                <Button
                  className="new-chat"
                  disabled={sending || pending}
                  onClick={newChat}
                >
                  <Plus />
                  开始新问题
                </Button>
                <h2>最近的对话</h2>
                <div className="history-list">
                  {!conversations.length && (
                    <p className="muted">第一次提问后，对话会保存在这里。</p>
                  )}
                  {conversations.map((c) => (
                    <Button
                      variant="ghost"
                      disabled={sending || loadingConversation}
                      className={
                        "history-item " +
                        (active?.id === c.id ? "selected" : "")
                      }
                      key={c.id}
                      onClick={() => openConversation(c)}
                    >
                      <span>{c.title}</span>
                      <small>{c.topic}</small>
                    </Button>
                  ))}
                </div>
                <div className="history-note">
                  <CircleHelp size={18} />
                  <p>
                    先写出你的尝试，再说说卡在哪里。老师和 AI 都能更好地帮助你。
                  </p>
                </div>
              </section>
              <section className="chat-panel">
                <div className="chat-toolbar">
                  <Choice
                    label="知识点"
                    value={chatTopic}
                    values={topicChoices}
                    onChange={setTopic}
                    disabled={!!active || sending}
                  />
                  <Choice
                    label="学习方式"
                    value={mode}
                    values={modes}
                    onChange={setMode}
                    disabled={!!active || sending}
                  />
                </div>
                <div
                  className="chat-messages"
                  aria-busy={sending || loadingConversation}
                >
                  {loadingConversation ? (
                    <p className="muted">正在读取对话…</p>
                  ) : messages.length === 0 ? (
                    <div className="chat-welcome">
                      <div className="small-icon">
                        <Terminal />
                      </div>
                      <h2>把问题说清楚，思路就近了一步。</h2>
                      <p>
                        粘贴 C 语言代码、运行结果或你的想法。
                        <br />
                        学习助手会先给提示，留给你动手修改的空间。
                      </p>
                      <div className="starter-prompts">
                        {[
                          "i < 10 和 i <= 10，循环次数差在哪里？",
                          "我的程序结果不对，应该从哪里开始检查？",
                          "给我一道当前知识点的基础练习，先别给答案。",
                        ].map((text) => (
                          <Button
                            variant="outline"
                            key={text}
                            onClick={() => setInput(text)}
                          >
                            {text}
                            <Plus size={16} />
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((m, i) => (
                      <article className={"message " + m.role} key={i}>
                        <div className="message-label">
                          {m.role === "user" ? "你" : "学习助手"}
                          {m.role === "assistant" &&
                          sending &&
                          i === messages.length - 1
                            ? queuePos
                              ? ` · 排队中，前面还有 ${queuePos} 人`
                              : " · 正在思考 / 生成"
                            : ""}
                        </div>
                        <MessageText
                          text={
                            m.content ||
                            (queuePos
                              ? `你在排队中，前面还有 ${queuePos} 位同学，轮到你会自动开始。`
                              : "等待本地模型回复…")
                          }
                        />
                        {m.role === "assistant" && !sending && (
                          <Button
                            variant="ghost"
                            className="save-note"
                            disabled={pending}
                            onClick={() =>
                              act(async () => {
                                await api("/mistakes", "POST", {
                                  topic: active?.topic || chatTopic,
                                  note: (
                                    (messages[i - 1]?.content || "") +
                                    "\n\n" +
                                    m.content
                                  ).slice(0, 3000),
                                });
                                await loadConversations();
                                setNotice(
                                  "已加入错题本，可在“我的错题”中复习。",
                                );
                              })
                            }
                          >
                            <BookOpen size={14} />
                            记入错题本
                          </Button>
                        )}
                      </article>
                    ))
                  )}
                  <div ref={end} />
                </div>
                <form className="composer" onSubmit={send}>
                  <Textarea
                    aria-label="问题或代码"
                    placeholder="输入问题或粘贴代码，描述你已经尝试的步骤…"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={6000}
                    disabled={sending || loadingConversation}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        (e.ctrlKey || e.metaKey) &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <div className="composer-bottom">
                    <span>
                      AI 回复仅作学习参考，请结合教材核验。
                      <small>Ctrl / ⌘ + Enter 发送</small>
                    </span>
                    {sending ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => abort.current?.abort()}
                      >
                        停止生成
                      </Button>
                    ) : (
                      <Button
                        type="submit"
                        disabled={!input.trim() || loadingConversation}
                      >
                        <ArrowUp />
                        发送问题
                      </Button>
                    )}
                  </div>
                </form>
              </section>
            </div>
          </TabsContent>
          <TabsContent value="homework">
            <section className="content-panel homework-panel">
              <div className="section-heading">
                <div>
                  <h2>教师布置的作业</h2>
                  <p>查看 PDF 作业，或下载 Word 文档完成作业。</p>
                </div>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => act(loadHomework)}
                >
                  刷新作业
                </Button>
              </div>
              {user.role === "teacher" && (
                <form
                  className="homework-upload"
                  onSubmit={(e) => act(() => uploadHomework(e))}
                >
                  <Input
                    name="homework-file"
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    required
                  />
                  <Button type="submit" disabled={pending}>
                    上传作业
                  </Button>
                  <small>
                    支持 PDF、DOC、DOCX，单个文件最大 25
                    MB；同名文件会替换旧文件。
                  </small>
                </form>
              )}
              {!homework.length ? (
                <p className="empty-state">
                  教师暂未发布作业。发布后刷新此页面即可查看。
                </p>
              ) : (
                <div className="homework-layout">
                  <div className="homework-list">
                    {homework.map((file) => (
                      <article className="homework-item" key={file.name}>
                        <FileText size={22} />
                        <div>
                          <strong>{file.name}</strong>
                          <small>
                            {file.type.toUpperCase()} ·{" "}
                            {file.size < 1024 * 1024
                              ? `${Math.ceil(file.size / 1024)} KB`
                              : `${(file.size / 1024 / 1024).toFixed(1)} MB`}
                          </small>
                        </div>
                        <span className="homework-actions">
                          {file.type === "pdf" && (
                            <Button
                              variant="outline"
                              onClick={() => setHomeworkPreview(file)}
                            >
                              预览
                            </Button>
                          )}
                          <a
                            className="homework-download"
                            href={file.downloadUrl}
                            download
                          >
                            下载
                          </a>
                          {user.role === "teacher" && (
                            <Button
                              variant="ghost"
                              disabled={pending}
                              onClick={() =>
                                window.confirm(
                                  `确定删除「${file.name}」？学生将无法再查看此作业。`,
                                ) &&
                                act(async () => {
                                  await api("/teacher/homework", "DELETE", {
                                    name: file.name,
                                  });
                                  if (homeworkPreview?.name === file.name)
                                    setHomeworkPreview(null);
                                  await loadHomework();
                                  setNotice("作业已删除。");
                                })
                              }
                            >
                              删除
                            </Button>
                          )}
                        </span>
                      </article>
                    ))}
                  </div>
                  {homeworkPreview && (
                    <div className="homework-preview">
                      <h3>{homeworkPreview.name}</h3>
                      <iframe
                        title={homeworkPreview.name}
                        src={homeworkPreview.url}
                        loading="lazy"
                      />
                    </div>
                  )}
                </div>
              )}
            </section>
          </TabsContent>
          <TabsContent value="code">
            <section className="content-panel code-panel">
              <div className="section-heading">
                <div>
                  <h2>提交 C 语言代码</h2>
                  <p>
                    每次提交都会新增一条记录，系统自动记下日期、学号、姓名和代码；教师可以查看全部提交。
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => act(loadSubmissions)}
                >
                  刷新记录
                </Button>
              </div>
              <form
                className="code-submit"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(submitCode);
                }}
              >
                <Input
                  value={codeTitle}
                  onChange={(e) => setCodeTitle(e.target.value)}
                  maxLength={80}
                  placeholder="请输入题目（多人合作请输入姓名）"
                />
                <Textarea
                  className="code-editor"
                  value={codeText}
                  onChange={(e) => setCodeText(e.target.value)}
                  spellCheck={false}
                  rows={14}
                  placeholder={
                    '#include <stdio.h>\n\nint main(void) {\n    int sum = 0;\n    for (int i = 1; i <= 100; i++) sum += i;\n    printf("%d\\n", sum);\n    return 0;\n}'
                  }
                />
                <div className="code-submit-actions">
                  <Input
                    type="file"
                    accept=".c,.txt,text/plain,c/text/plain"
                    onChange={(e) => readCodeFile(e.target.files?.[0])}
                  />
                  <Button
                    type="submit"
                    disabled={pending || !codeText.trim() || codeLock > 0}
                  >
                    {codeLock > 0 ? `提交代码（${codeLock} 秒）` : "提交代码"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending || !codeText.trim() || codeLock > 0}
                    onClick={() => void act(runCode)}
                  >
                    {codeLock > 0
                      ? `在线编译运行（${codeLock} 秒）`
                      : "在线编译运行"}
                  </Button>
                  <small>
                    可粘贴代码或选 .c / .txt 文件；单条最多 20000
                    字，同名不会覆盖，每次提交都是新记录。“在线编译运行”只检查不入库，运行限时
                    3 秒。
                  </small>
                </div>
                <div className="run-input">
                  <span>
                    运行输入（可选）：程序里 scanf
                    读什么，这里就填什么；多个数按程序要求的格式，如 3,2,9
                  </span>
                  <Textarea
                    id="run-stdin"
                    rows={2}
                    spellCheck={false}
                    value={runInput}
                    onChange={(e) => setRunInput(e.target.value)}
                    placeholder="例如：3,2,9（程序没有 scanf 就留空）"
                  />
                </div>
              </form>
              {runResult && (
                <div className={`run-result ${runResult.ok ? "ok" : "fail"}`}>
                  <h3>
                    {runResult.stage === "编译"
                      ? "编译没有通过"
                      : runResult.ok
                        ? "编译运行完成"
                        : `运行未正常结束（退出码 ${runResult.exit ?? "—"}）`}
                  </h3>
                  {!!runResult.hints?.length && (
                    <ul className="run-hints">
                      {runResult.hints.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  )}
                  {runResult.stdout && <pre>{runResult.stdout}</pre>}
                  {runResult.stderr && (
                    <>
                      <p className="run-raw-title">
                        编译器/程序原始输出（英文）：
                      </p>
                      <pre className="run-error">{runResult.stderr}</pre>
                    </>
                  )}
                  {!runResult.stdout && !runResult.stderr && (
                    <p>程序没有产生任何输出。</p>
                  )}
                </div>
              )}
              {user.role === "teacher" && (
                <div className="submission-filter">
                  <Input
                    value={codeFilter}
                    onChange={(e) => setCodeFilter(e.target.value)}
                    placeholder="按学号、姓名或题目筛选"
                  />
                  <small>共 {submissions.length} 条提交（最新 500 条）</small>
                </div>
              )}
              {!submissions.length ? (
                <p className="empty-state">
                  还没有提交记录。提交后会在这里显示日期、学号、姓名和代码。
                </p>
              ) : (
                <div className="submission-list">
                  {submissions
                    .filter(
                      (s) =>
                        !codeFilter ||
                        (s.user_id + s.name + s.title)
                          .toLowerCase()
                          .includes(codeFilter.toLowerCase()),
                    )
                    .map((s) => (
                      <article className="submission-item" key={s.id}>
                        <div className="submission-meta">
                          <strong>{formatTime(s.created)}</strong>
                          <span>学号 {s.user_id}</span>
                          <span>{s.name}</span>
                          {s.title && <em>{s.title}</em>}
                          <span className="submission-actions">
                            <Button
                              variant="outline"
                              onClick={() =>
                                setOpenCode(openCode === s.id ? 0 : s.id)
                              }
                            >
                              {openCode === s.id ? "收起代码" : "查看代码"}
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() =>
                                void navigator.clipboard
                                  .writeText(s.code)
                                  .then(() => setNotice("代码已复制。"))
                                  .catch(() =>
                                    setError("复制失败，请手动选中代码。"),
                                  )
                              }
                            >
                              复制
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={pending}
                              onClick={() =>
                                window.confirm(
                                  `确定删除 ${s.name}（${s.user_id}）在 ${formatTime(s.created)} 的提交？`,
                                ) &&
                                act(async () => {
                                  await api(`/submissions/${s.id}`, "DELETE");
                                  setSubmissions(
                                    submissions.filter((x) => x.id !== s.id),
                                  );
                                  setNotice("提交记录已删除。");
                                })
                              }
                            >
                              删除
                            </Button>
                          </span>
                        </div>
                        {openCode === s.id && (
                          <pre className="code-block">{s.code}</pre>
                        )}
                      </article>
                    ))}
                </div>
              )}
            </section>
          </TabsContent>
          <TabsContent value="practice">
            <section className="content-panel">
              <div className="section-heading">
                <div>
                  <h2>按知识点练习</h2>
                  <p>
                    连续答对 3 次提升一级；连续答错 2
                    次降低一级。每个知识点单独记录。
                  </p>
                </div>
                <Choice
                  label="知识点"
                  value={practiceChoice}
                  values={topicChoices}
                  onChange={(v) => {
                    setPracticeTopic(v);
                    setQuestion(null);
                    setResult(null);
                  }}
                  disabled={pending}
                />
              </div>
              <p className="muted">
                内置{" "}
                {progress.reduce((n, p) => n + p.bank, 0) || "…"}{" "}
                道原创题，按考纲 22 个知识点编号排列；下拉里只列已录入题库的知识点（共{" "}
                {topicChoices.length} 个），新知识点上线后会自己出现（考纲 1–9
                号知识点基础/提高/挑战三级都有题）：“运算与表达式”每级 8–11
                题，其中 6 道是程序阅读填空题（取自教材项目三）；其余知识点每级
                1–9 题，会重复出现。当前记录用于验证教学流程，不作为正式能力测评。
              </p>
              {!question || question.topic !== practiceChoice ? (
                <Button disabled={pending} onClick={loadQuestion}>
                  开始练习
                </Button>
              ) : (
                <div className="question">
                  <span className="topic-label">
                    {question.topic} · {levels[question.level]} ·{" "}
                    {question.open ? "程序阅读题" : "原创选择题"}
                    {question.repeated ? " · 复习题" : ""}
                  </span>
                  <h3>{question.text}</h3>
                  {question.code ? (
                    <pre className="q-code">{question.code}</pre>
                  ) : null}
                  {question.open ? (
                    <>
                      <Textarea
                        className="answer-input"
                        aria-label="填写程序输出结果"
                        value={answer}
                        rows={2}
                        placeholder="按题目要求写出结果，只写结果（字母大小写照程序输出写，全角逗号也能识别）"
                        onChange={(e) => setAnswer(e.target.value)}
                        disabled={!!result || pending}
                      />
                      <p className="muted">
                        程序阅读题：先在本子上逐个变量推一遍，再把结果填进来。
                      </p>
                    </>
                  ) : (
                    <RadioGroup
                      aria-label="选择答案"
                      value={answer}
                      onValueChange={(v) => setAnswer(String(v))}
                      disabled={!!result || pending}
                    >
                      {question.options.map((o, i) => (
                        <label className="answer-choice" key={o}>
                          <RadioGroupItem value={o} />
                          <span>
                            {String.fromCharCode(65 + i)}. {o}
                          </span>
                        </label>
                      ))}
                    </RadioGroup>
                  )}
                  {!result ? (
                    <Button
                      disabled={!answer || pending}
                      onClick={() =>
                        act(async () => {
                          setResult(
                            await api<Result>("/practice", "POST", {
                              ticket: question.ticket,
                              answer,
                            }),
                          );
                        })
                      }
                    >
                      提交答案
                    </Button>
                  ) : (
                    <div className="result" role="status">
                      <h3>
                        {result.correct ? "回答正确" : "再看一下这个知识点"}
                      </h3>
                      <p>
                        {question.open ? "参考答案：" : "答案："}
                        {result.answer}。{result.explanation}
                      </p>
                      {!result.correct && <p>本题已自动加入错题本。</p>}
                      {result.correct && result.reward && (
                        <p className="notice">
                          CodeWorld 萌宠奖励（{result.reward.reason === "corrected" ? "成功纠错" : result.reward.reason === "review" ? "间隔复习" : levels[result.reward.level ?? question.level] || "分层练习"}）：
                          +{result.reward.coins} 金币
                          {result.reward.energy > 0
                            ? ` · +${result.reward.energy} 体力`
                            : result.reward.energyCapped
                              ? " · 体力已满（100）"
                              : ""}
                          {result.reward.xp > 0 ? ` · +${result.reward.xp} 经验` : ""}
                        </p>
                      )}
                      {result.practiceReview && <p className="muted">复习正确！本题已掌握，成绩照常记录；暂不重复发萌宠金币。</p>}
                      <Button onClick={loadQuestion} disabled={pending}>
                        继续练习
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </TabsContent>
          <TabsContent value="mistakes">
            <section className="content-panel">
              <div className="section-heading">
                <div>
                  <h2>我的错题</h2>
                  <p>留下出错的原因，再用一次独立解答检查自己。</p>
                </div>
                <span>
                  {mistakes.filter((m) => !m.resolved).length} 条待复习
                </span>
              </div>
              {!mistakes.length ? (
                <p className="empty-state">
                  还没有错题。练习中的错答会自动记录，也可以把对话中的解释记在这里。
                </p>
              ) : (
                mistakes.map((m) => (
                  <article
                    className={"mistake " + (m.resolved ? "resolved" : "")}
                    key={m.id}
                  >
                    <div className="section-heading">
                      <span className="topic-label">{m.topic}</span>
                      <Button
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          act(async () => {
                            await api("/mistakes/" + m.id, "PATCH", {
                              resolved: !m.resolved,
                            });
                            await loadMistakes();
                          })
                        }
                      >
                        {m.resolved ? (
                          <>
                            <Check />
                            已掌握 · 标为待复习
                          </>
                        ) : (
                          "标记已掌握"
                        )}
                      </Button>
                    </div>
                    <MessageText text={m.note} />
                  </article>
                ))
              )}
            </section>
          </TabsContent>
          <TabsContent value="progress">
            <section className="content-panel">
              <h2>我的学习记录</h2>
              <p className="muted">
                分层跟随知识点变化，不给学生固定贴标签。以下仅统计内置练习。
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    {["知识点", "当前练习层级", "完成题次", "答对题次"].map(
                      (t) => (
                        <TableHead key={t}>{t}</TableHead>
                      ),
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {progress.map((p) => (
                    <TableRow key={p.topic}>
                      <TableCell>{p.topic}</TableCell>
                      <TableCell>{levels[p.level]}</TableCell>
                      <TableCell>{p.total}</TableCell>
                      <TableCell>{p.correct}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </TabsContent>
          <TabsContent value="rank">
            <section className="content-panel">
              <h2>段位排名</h2>
              <div className="rank-legend">
                <span className="tier-badge tier-青铜">青铜</span>知识点
                1–4（数据表示、运算与表达式、赋值、输入输出） ·
                <span className="tier-badge tier-白银">白银</span>知识点
                5–6（顺序结构、选择结构与条件判断） ·
                <span className="tier-badge tier-黄金">黄金</span>知识点
                7–9（if、选择嵌套、switch） ·
                <span className="tier-badge tier-铂金">铂金</span>知识点
                10–13（while/for 循环、break/continue） ·
                <span className="tier-badge tier-钻石">钻石</span>知识点
                14–16（数组） ·
                <span className="tier-badge tier-星耀">星耀</span>知识点
                17–19（函数定义、调用、递归） ·
                <span className="tier-badge tier-王者">王者</span>知识点
                20–21（作用域、文件打开关闭） ·
                <span className="tier-badge tier-荣耀">荣耀</span>知识点
                22（文件读写，综合应用）
              </div>
              <p className="muted">
                段位按考纲知识点划分：所有学生都从青铜开始，初始星位按站内学习折算（练习判对、提交代码、对话、错题、在线运行），排位赛每胜一场再
                +1 星、失败不扣星，星数不设上限；青铜（低星段位）的排位赛不写代码，而是
                3 道选择题或 2 道填空题的答题局；升段只能打晋级赛——当前段位满 10
                星即可参加，晋级题由 AI 按本段位知识范围**现场出新题**（和你以前晋级赛见过的题不重复；AI 不可用时从本段位题库补齐）——青铜升白银只出 2 道入门题（只需一步计
                算，对 1 题就升段、最多允许错 1 题）；白银升黄金 4 题、黄金升铂金 5
                题，以此类推最多 9
                题，青铜以外的段位答对约三分之二算晋级（白银对 3、铂金对 4、王者对
                6），超出允许错题数当场判失败。照着模板把代码写出来再交，空模板提交不算答错也不扣星。普通排位对局从段位题库抽题（每段位已备至少 20 道 AI 生题，均经服务端真实编译判题验证）。代码通过全部测试用例算答对，晋级成功星数重置为 1
                星，晋级失败扣 1 星。
              </p>
              {user.role === "teacher" && rank?.classes.length ? (
                <Choice
                  label="班级"
                  value={rankClass}
                  values={rank.classes}
                  onChange={(v) => {
                    setRankClass(v);
                    void act(() => loadRank(v));
                  }}
                />
              ) : null}
              {rank ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "名次",
                        "段位",
                        "学号",
                        "姓名",
                        "胜",
                        "负",
                        "总星数",
                      ].map((t) => (
                        <TableHead key={t}>{t}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(() => {
                      const mine =
                        user.role === "student"
                          ? rank.rows.find((r) => r.id === user.id)
                          : null;
                      const ordered = mine
                        ? [mine, ...rank.rows.filter((r) => r.id !== mine.id)]
                        : rank.rows;
                      return ordered.map((r) => (
                        <TableRow
                          key={r.id}
                          className={r.id === user.id ? "rank-me" : ""}
                        >
                          <TableCell>{r.rank}</TableCell>
                          <TableCell>
                            <span className={`tier-badge tier-${r.tier}`}>
                              {r.tier}
                            </span>{" "}
                            {r.stars} 星
                          </TableCell>
                          <TableCell>{r.id}</TableCell>
                          <TableCell>{r.name}</TableCell>
                          <TableCell>{r.wins}</TableCell>
                          <TableCell>{r.losses}</TableCell>
                          <TableCell>{r.stars} 星</TableCell>
                        </TableRow>
                      ));
                    })()}
                  </TableBody>
                </Table>
              ) : null}
              {rank && !rank.rows.length && (
                <p className="empty-state">这个班级还没有学生账号。</p>
              )}
              {user.role === "teacher" && arenaLog && (
                <details className="arena-log">
                  <summary>
                    排位对局存档（最近 {arenaLog.matches.length}{" "}
                    场，题目与代码均已入库）
                  </summary>
                  <ul>
                    {arenaLog.matches.map((m) => (
                      <li key={m.id}>
                        {new Date(m.created).toLocaleString()} · {m.user_a} vs{" "}
                        {m.ai ? "AI 对手" : m.user_b} · 题目 #{m.question_id} ·{" "}
                        {m.status === "over"
                          ? m.winner
                            ? `胜者 ${m.winner}`
                            : "平局/无人过关"
                          : "进行中"}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          </TabsContent>
          {user.role === "student" && (
            <TabsContent value="arena">
              <section className="content-panel">
                <h2>排位赛</h2>
                {arena && (
                  <p className="arena-rank-current">
                    我现在的实力：
                    <span className={`tier-badge tier-${arena.rank.tier}`}>
                      {arena.rank.tier}
                    </span>
                    {arena.rank.stars} 星（{arena.rank.wins} 胜{" "}
                    {arena.rank.losses} 负
                    {arena.rank.top
                      ? "，已是最高段位"
                      : `，满 ${arena?.promotionInfo?.need ?? 10} 星可打晋级赛`}
                    ）
                  </p>
                )}
                <p className="muted">
                  题目范围＝AI工作台里设置的“已学知识点”（未设置时默认到考纲前 4
                  个：数据表示与处理、运算与表达式、赋值语句与赋值表达式、数据输入输出）。
                  青铜低星段位的对局不写代码：系统随机抽
                  <b>3 道选择题</b>或<b>2 道填空题</b>
                  组成答题包，答对题数多者胜、平局比用时，对 AI 要全部答对才赢；
                  同一时刻匹配的人超过 2 人时配实力最接近的两人，一人时约 20
                  秒后派同段位 AI 对手。
                  白银及以上段位写代码，代码通过全部测试用例，或比对手通过比例高，就获胜（+1
                  星），没过只算输、不扣星；两人都实现功能时比用时，用时短的胜。一局限时
                  10
                  分钟，页面上有倒计时；对局进行中学习对话、练习等其他页面暂时禁用，结算后自动恢复。答题选择和代码都会保存（“提交代码”里显示为“排位赛
                  · 题目名”）。另外：当前段位满 10
                  星后可在本页打晋级赛——青铜只出 2 道入门题（对 1
                  题就升一段），其余段位 4–9 题；每题代码通过全部用例算答对，晋级成功星数重置为
                  1 星，晋级失败扣 1 星。空模板直接提交不算答错也不扣星。
                </p>
                {!arena?.match && (
                  <Button
                    onClick={() => void act(joinArena)}
                    disabled={arenaBusy || sending}
                  >
                    参加排位赛
                  </Button>
                )}
                {arena?.match?.status === "wait" && (
                  <div className="notice banner">
                    正在匹配对手……已等{" "}
                    {Math.floor((arena.match.waited || 0) / 1000)}
                    秒，预计再等约 {arena.match.aiLeft ?? 20}
                    秒没人入池就自动出现同段位 AI 对手
                    <Button
                      variant="outline"
                      disabled={arenaBusy}
                      onClick={() => void act(leaveArena)}
                    >
                      取消匹配
                    </Button>
                  </div>
                )}
                {arena?.match?.status === "play" && (
                  <div
                    className={
                      matchLeft <= 60 ? "arena-clock urgent" : "arena-clock"
                    }
                  >
                    答题倒计时{" "}
                    <b>
                      {Math.floor(matchLeft / 60)}:
                      {String(matchLeft % 60).padStart(2, "0")}
                    </b>
                    <span className="muted">
                      （到时按已提交结果自动结算；排位失败不扣星）
                    </span>
                    <Button variant="outline" disabled={arenaBusy} onClick={() => void act(surrenderArena)}>
                      认输
                    </Button>
                  </div>
                )}
                {arena?.match && arena.match.status !== "wait" && (
                  <div className="arena-board">
                    <div className="arena-question">
                      <h3>
                        {arena.match.question.title}{" "}
                        <span className="arena-tag">
                          {arena.match.question.topic}
                        </span>
                        <span className="arena-tag">
                          难度 {arena.match.question.level}
                        </span>
                        <span className="arena-tag">
                          {arena.match.question.kind === "mcq"
                            ? "答题局 · 3 道选择题"
                            : arena.match.question.kind === "blank"
                              ? "答题局 · 2 道填空题"
                              : arena.match.question.source === "AI生题"
                                ? "题库 · AI 生题"
                                : arena.match.question.source === "ai"
                                  ? "AI 即时出题"
                                  : "题库题"}
                        </span>
                        <span className="arena-tag">
                          对手：{arena.match.opponent.name}
                        </span>
                      </h3>
                      <MessageText text={arena.match.question.description} />
                      {arena.match.question.stdin_example ? (
                        <pre>
                          <code>{`输入例：${arena.match.question.stdin_example}\n输出例：${arena.match.question.expected}`}</code>
                        </pre>
                      ) : null}
                    </div>
                    {!arena.match.myAnswer && arena.match.status === "play" && (
                      arena.match.question.kind === "mcq" ? (
                        <div className="quiz-board">
                          {(arena.match.question.items || []).map((it, i) => (
                            <div className="quiz-item" key={i}>
                              <p>
                                <b>{i + 1}. </b>
                                <MessageText text={it.q} />
                              </p>
                              {(it.options || []).map((opt, j) => (
                                <button
                                  key={j}
                                  type="button"
                                  className={`quiz-opt ${quizAnswers[i] === String.fromCharCode(65 + j) ? "sel" : ""}`}
                                  disabled={arenaBusy}
                                  onClick={() =>
                                    setQuizAnswers((prev) =>
                                      prev.map((v, k) =>
                                        k === i
                                          ? String.fromCharCode(65 + j)
                                          : v,
                                      ),
                                    )
                                  }
                                >
                                  {String.fromCharCode(65 + j)}. {opt}
                                </button>
                              ))}
                            </div>
                          ))}
                          <Button
                            onClick={() => void act(submitArena)}
                            disabled={
                              arenaBusy ||
                              (arena.match.question.items || []).some(
                                (_, i) => !quizAnswers[i],
                              )
                            }
                          >
                            提交答案
                          </Button>
                        </div>
                      ) : arena.match.question.kind === "blank" ? (
                        <div className="quiz-board">
                          {(arena.match.question.items || []).map((it, i) => (
                            <div className="quiz-item" key={i}>
                              <p>
                                <b>{i + 1}. </b>
                                <MessageText text={it.q} />
                              </p>
                              <Textarea
                                rows={1}
                                aria-label={`填空 ${i + 1}`}
                                value={quizAnswers[i] ?? ""}
                                onChange={(e) =>
                                  setQuizAnswers((prev) =>
                                    prev.map((v, k) =>
                                      k === i ? e.target.value : v,
                                    ),
                                  )
                                }
                                maxLength={200}
                                disabled={arenaBusy}
                              />
                            </div>
                          ))}
                          <Button
                            onClick={() => void act(submitArena)}
                            disabled={
                              arenaBusy ||
                              (arena.match.question.items || []).some(
                                (_, i) => !(quizAnswers[i] || "").trim(),
                              )
                            }
                          >
                            提交答案
                          </Button>
                        </div>
                      ) : (
                        <>
                          <Textarea
                            aria-label="对战代码"
                            rows={12}
                            value={arenaCode}
                            onChange={(e) => setArenaCode(e.target.value)}
                            maxLength={20000}
                            disabled={arenaBusy}
                          />
                          <Button
                            onClick={() => void act(submitArena)}
                            disabled={arenaBusy || !arenaCode.trim()}
                          >
                            提交代码判定
                          </Button>
                        </>
                      )
                    )}
                    {arena.match.myAnswer && (
                      <p>
                        {arena.match.question.kind === "mcq" ||
                        arena.match.question.kind === "blank"
                          ? `你答对 ${arena.match.myAnswer.passed}/${arena.match.myAnswer.total} 题`
                          : `你的提交已判定：${arena.match.myAnswer.passed}/${arena.match.myAnswer.total} 通过`}
                        ，用时 {" "}
                        {arena.match.myAnswer.used ?? "—"} 秒。
                      </p>
                    )}
                    {arena.match.result?.pending && (
                      <div className="notice banner">
                        等待对手提交，结果将自动刷新。
                      </div>
                    )}
                    {arena.match.judge && (
                      <div className="arena-judge">
                        <p>
                          <b>{arena.match.judge.message}</b>（
                          {arena.match.judge.stage}）
                        </p>
                        <ul className="arena-tests">
                          {arena.match.judge.detail.map((t, i) => (
                            <li key={i} className={t.ok ? "pass" : "fail"}>
                              输入「{t.in}」→ 期望「{t.out}」
                              {t.ok
                                ? " ✓"
                                : ` ✗ ${t.note || ""}${t.actual ? `（你的输出：${t.actual}）` : ""}`}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {arena.match.result?.finished && (
                      <div
                        className={
                          arena.match.result.win
                            ? "arena-outcome win"
                            : "arena-outcome lose"
                        }
                      >
                        <p>
                          <b>
                            {arena.match.result.win
                              ? "胜利！+1 星"
                              : "未获胜（不扣星）"}
                          </b>
                          {arena.match.result.text}
                        </p>
                        {(arena.match.result.myUsed ?? null) !== null ||
                        (arena.match.result.opponentUsed ?? null) !== null ? (
                          <p className="muted">
                            用时对比：你 {arena.match.result.myUsed ?? "未提交"}
                            {" 秒"}
                            ，对手{" "}
                            {arena.match.result.opponentUsed ??
                              (arena.match.ai
                                ? "（AI 按全部通过计）"
                                : "未提交")}
                            {" 秒"}
                            。两人都实现功能时，用时短的获胜。
                          </p>
                        ) : null}
                        {arena.match.result.star && (
                          <p>
                            当前实力：
                            <span
                              className={`tier-badge tier-${arena.match.result.star.tier}`}
                            >
                              {arena.match.result.star.tier}
                            </span>
                            {"★"}
                            {arena.match.result.star.stars} 星
                          </p>
                        )}
                        {arena.match.result.codeworldReward && (
                          <p>
                            CodeWorld 萌宠奖励：+{arena.match.result.codeworldReward.coins} 金币
                            {arena.match.result.codeworldReward.energy > 0
                              ? ` · +${arena.match.result.codeworldReward.energy} 体力`
                              : " · 体力已满"}
                            {arena.match.result.codeworldReward.xp > 0
                              ? ` · +${arena.match.result.codeworldReward.xp} 经验`
                              : ""}
                          </p>
                        )}
                      </div>
                    )}
                    {arena.match.result?.opponentAnswer ? (
                      <details>
                          <summary>
                            查看对手提交的
                            {arena.match.question.kind === "mcq" ||
                            arena.match.question.kind === "blank"
                              ? "答案"
                              : "代码"}
                          </summary>
                        <pre>
                          <code>{arena.match.result.opponentAnswer}</code>
                        </pre>
                      </details>
                    ) : null}
                    {arena.match.status === "over" && (
                      <Button
                        onClick={() => void act(joinArena)}
                        disabled={arenaBusy}
                      >
                        再来一局
                      </Button>
                    )}
                  </div>
                )}
                {arena?.promotionInfo && !arena?.match ? (
                  <div className="arena-board promotion">
                    <h3>
                      晋级赛{" "}
                      {!arena.promotionInfo.top ? (
                        <span className="arena-tag">
                          {arena.rank.tier} →{" "}
                          {arena.promotionInfo.nextTier ||
                            TIERS_LABEL[
                              Math.min(
                                7,
                                arena.rank.tierIndex + 1,
                              )
                            ]}
                        </span>
                      ) : (
                        <span className="arena-tag">已是最高段位</span>
                      )}
                      {promoView && promoView.status === "play" ? (
                        <span className="arena-tag">
                          第 {promoView.index + 1}/{promoView.total} 题 · 对{" "}
                          {promoView.correct} 题、错 {promoView.wrong} 题（答对{" "}
                          {promoView.need} 题晋级，错满 {promoView.need}{" "}
                          题失败）
                        </span>
                      ) : null}
                    </h3>
                    {promoView ? (
                      <>
                        {promoView.status === "play" && promoView.question ? (
                          <div className="arena-question">
                            <h3>
                              {promoView.question.title}{" "}
                              <span className="arena-tag">
                                {promoView.question.topic}
                              </span>
                              <span className="arena-tag">
                                难度 {promoView.question.level}
                              </span>
                              <span className="arena-tag">
                                {String(promoView.question.source || "").startsWith(
                                  "AI",
                                )
                                  ? "AI 生题（本场新题）"
                                  : "题库补齐"}
                              </span>
                            </h3>
                            <MessageText
                              text={promoView.question.description}
                            />
                            <pre>
                              <code>{`输入例：${promoView.question.stdin_example}\n输出例：${promoView.question.expected}`}</code>
                            </pre>
                          </div>
                        ) : null}
                        {promoView.status === "over" ? (
                          <div
                            className={
                              promoView.promoted
                                ? "arena-outcome win"
                                : "arena-outcome lose"
                            }
                          >
                            <p>
                              <b>
                                {promoView.promoted
                                  ? `晋级成功：升为 ${promoView.newTier}，星数重置为 1 星。`
                                  : "晋级失败，扣 1 星。"}
                              </b>
                              {promoView.result}
                            </p>
                            {promoView.promoted && promoView.codeworldReward && (
                              <p>
                                CodeWorld 萌宠晋级奖励：+{promoView.codeworldReward.coins} 金币
                                {promoView.codeworldReward.energy > 0
                                  ? ` · +${promoView.codeworldReward.energy} 体力`
                                  : " · 体力已满"}
                                {promoView.codeworldReward.xp > 0
                                  ? ` · +${promoView.codeworldReward.xp} 经验`
                                  : ""}
                              </p>
                            )}
                          </div>
                        ) : null}
                        {promoView.judge ? (
                          <div className="arena-judge">
                            <p>
                              <b>{promoView.judge.message}</b>（
                              {promoView.judge.stage}）
                            </p>
                            <ul className="arena-tests">
                              {promoView.judge.detail.map((t, i) => (
                                <li key={i} className={t.ok ? "pass" : "fail"}>
                                  输入「{t.in}」→ 期望「{t.out}」
                                  {t.ok
                                    ? " ✓"
                                    : ` ✗ ${t.note || ""}${t.actual ? `（你的输出：${t.actual}）` : ""}`}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {promoView.status === "play" && promoView.question ? (
                          <>
                            <Textarea
                              aria-label="晋级赛代码"
                              rows={12}
                              value={promoCode}
                              onChange={(e) => setPromoCode(e.target.value)}
                              maxLength={20000}
                              disabled={arenaBusy}
                            />
                            <Button
                              onClick={() => void act(submitPromotion)}
                              disabled={arenaBusy || !promoCode.trim()}
                            >
                              提交本题
                            </Button>
                            <Button
                              variant="outline"
                              onClick={() => void act(leavePromotion)}
                              disabled={arenaBusy}
                            >
                              放弃晋级赛
                            </Button>
                            <p className="muted">
                              每题只交一次，代码通过全部测试用例才算答对；空模板直接交不算答错也不扣星。
                              {promoView.idleLeft
                                ? ` 本题作答时间还剩 ${Math.floor(
                                    promoView.idleLeft / 60,
                                  )} 分 ${String(promoView.idleLeft % 60).padStart(2, "0")} 秒，超时未交自动放弃扣 1 星。`
                                : ""}
                            </p>
                          </>
                        ) : null}
                      </>
                    ) : arena.promotionInfo.canStart ? (
                      <Button
                        onClick={() => void act(startPromotion)}
                        disabled={arenaBusy}
                      >
                        开始晋级赛
                      </Button>
                    ) : arena.promotionInfo.top ? (
                      <p className="muted">已达到最高段位（荣耀）。</p>
                    ) : (
                      <p className="muted">
                        还差{" "}
                        {Math.max(
                          0,
                          arena.promotionInfo.need - arena.promotionInfo.stars,
                        )}
                        {" 星"}：当前 {arena.promotionInfo.stars} 星，满{" "}
                        {arena.promotionInfo.need}
                        星才能开始晋级赛。打排位赛攒星（每胜一场 +1 星）。
                      </p>
                    )}
                    {!promoView &&
                    arena.promotionInfo.last &&
                    arena.promotionInfo.last.status === "over" ? (
                      <p className="muted">
                        上一场晋级赛：{arena.promotionInfo.last.result}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            </TabsContent>
          )}
          <TabsContent value="teacher">
            <section className="content-panel">
              <div className="section-heading">
                <div>
                  <h2>课堂学习概览</h2>
                  <p>
                    真实练习记录，不推断或预设教学效果。当前版本按整个平台统计。
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    act(async () =>
                      setRecords(await api<Records>("/teacher/records")),
                    )
                  }
                >
                  刷新记录
                </Button>
              </div>
              {records && (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {[
                          "学号",
                          "姓名",
                          "班级",
                          "对话数",
                          "练习题次",
                          "答对题次",
                          "待复习错题",
                          "提交代码",
                          "在线运行",
                          "运行出错",
                        ].map((t) => (
                          <TableHead key={t}>{t}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {records.students.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell>{s.id}</TableCell>
                          <TableCell>{s.name}</TableCell>
                          <TableCell>{s.class}</TableCell>
                          <TableCell>{s.conversations}</TableCell>
                          <TableCell>{s.attempts}</TableCell>
                          <TableCell>{s.correct}</TableCell>
                          <TableCell>{s.mistakes}</TableCell>
                          <TableCell>{s.submissions}</TableCell>
                          <TableCell>{s.runs}</TableCell>
                          <TableCell>{s.run_errors}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {!records.students.length && (
                    <p className="empty-state">
                      尚未创建学生账号，请在 Mac
                      上通过账号管理命令创建或批量导入。
                    </p>
                  )}
                  <h3 className="subheading">待复习错题分布</h3>
                  {records.topics.length ? (
                    records.topics.map((t) => (
                      <p key={t.topic}>
                        {t.topic}：{t.count} 条
                      </p>
                    ))
                  ) : (
                    <p className="muted">暂无错题记录。</p>
                  )}
                  <h3 className="subheading">
                    在线编译运行出错分布（按知识点，便于针对性出题）
                  </h3>
                  {records.runTopics.length ? (
                    records.runTopics.map((t) => (
                      <p key={t.topic}>
                        {t.topic}：{t.count} 次
                      </p>
                    ))
                  ) : (
                    <p className="muted">
                      暂无在线运行错误。学生使用“在线编译运行”后，这里会按知识点统计。
                    </p>
                  )}
                  <h3 className="subheading">最近在线运行错误明细</h3>
                  {records.runLogs.some((r) => !r.ok || r.hints) ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {["时间", "学号", "阶段", "知识点", "提示"].map(
                            (t) => (
                              <TableHead key={t}>{t}</TableHead>
                            ),
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {records.runLogs
                          .filter((r) => !r.ok || r.hints)
                          .slice(0, 20)
                          .map((r) => (
                            <TableRow key={r.id}>
                              <TableCell>{formatTime(r.created)}</TableCell>
                              <TableCell>{r.user_id}</TableCell>
                              <TableCell>{r.stage}</TableCell>
                              <TableCell>{r.topics || "—"}</TableCell>
                              <TableCell>
                                {r.hints.split("\n")[0] ||
                                  `${r.stage}失败（无提示）`}
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <p className="muted">最近没有在线运行错误。</p>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob([JSON.stringify(records, null, 2)], {
                          type: "application/json",
                        }),
                      );
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "课堂学习记录.json";
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  >
                    导出学习记录 JSON
                  </Button>
                </>
              )}
            </section>
          </TabsContent>
          {user.role === "teacher" && (
            <TabsContent value="students">
              <section className="content-panel">
                <div className="section-heading">
                  <div>
                    <h2>管理学生</h2>
                    <p>
                      查看学生账号，忘记密码时可一键重置为 1234567890（会退出该学生当前所有登录会话）。
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    disabled={pending || resettingId !== ""}
                    onClick={() => act(loadStudents)}
                  >
                    刷新列表
                  </Button>
                </div>
                <div className="submission-filter">
                  <Input
                    value={studentFilter}
                    onChange={(e) => setStudentFilter(e.target.value)}
                    placeholder="按学号、姓名或班级筛选"
                  />
                  <small>共 {managedStudents.length} 名学生</small>
                </div>
                {(() => {
                  const kw = studentFilter.trim().toLowerCase();
                  const visible = kw
                    ? managedStudents.filter((s) =>
                        `${s.id} ${s.name} ${s.class}`
                          .toLowerCase()
                          .includes(kw),
                      )
                    : managedStudents;
                  if (!managedStudents.length)
                    return (
                      <p className="empty-state">
                        尚未创建学生账号，请在 Mac 上通过账号管理命令创建或批量导入。
                      </p>
                    );
                  if (!visible.length)
                    return (
                      <p className="empty-state">没有匹配筛选条件的学生。</p>
                    );
                  return (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {["学号", "姓名", "班级", "在线会话", "操作"].map(
                            (t) => (
                              <TableHead key={t}>{t}</TableHead>
                            ),
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visible.map((s) => (
                          <TableRow key={s.id}>
                            <TableCell>{s.id}</TableCell>
                            <TableCell>{s.name}</TableCell>
                            <TableCell>{s.class || "—"}</TableCell>
                            <TableCell>{s.sessions}</TableCell>
                            <TableCell>
                              <Button
                                variant="outline"
                                disabled={pending || resettingId !== ""}
                                onClick={() => void resetStudentPassword(s)}
                              >
                                {resettingId === s.id
                                  ? "重置中…"
                                  : "重置密码为 1234567890"}
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  );
                })()}
              </section>
            </TabsContent>
          )}
          {user.role === "teacher" && (
            <TabsContent value="exams">
              <section className="content-panel">
                <h2>成绩分析</h2>
                <div className="exam-toolbar">
                  <input
                    ref={examFile}
                    type="file"
                    accept=".xlsx"
                    hidden
                    aria-label="选择成绩 Excel"
                    onChange={(e) => {
                      void act(() => onExamFile(e.target.files?.[0]));
                      e.target.value = "";
                    }}
                  />
                  <Button
                    onClick={() => examFile.current?.click()}
                    disabled={examBusy}
                  >
                    导入成绩 Excel
                  </Button>
                  <Button
                    onClick={() => void act(runClassAnalyze)}
                    disabled={examBusy || !examsData?.exams.length}
                  >
                    全班 AI 分析
                  </Button>
                  {examBusy && <span className="muted">处理中…</span>}
                </div>
                <p className="muted">
                  Excel 格式：表头行需含“学号”“姓名”，成绩列的列名就是考试名（例：“11月2日月考成绩”）；
                  一列一场考试，可多列一起导入。同名考试重复导入会覆盖更新；学号对不上的行会跳过并提醒。
                  成绩变化绿色为进步、红色为退步。
                </p>
                {examsData && !examsData.exams.length && (
                  <p>还没有成绩记录，点上方“导入成绩 Excel”选择表格。</p>
                )}
                {examsData && examsData.exams.length > 0 && (
                  <>
                    <div className="exam-chart">
                      <h3>全班历次考试均分</h3>
                      <ResponsiveContainer width="100%" height={220}>
                        <LineChart
                          data={examsData.exams.map((e) => ({
                            name: e.name,
                            平均分: e.avg,
                            最高分: e.max,
                            最低分: e.min,
                          }))}
                        >
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="name" />
                          <YAxis />
                          <Tooltip />
                          <Line
                            type="monotone"
                            dataKey="平均分"
                            stroke="#2563eb"
                            strokeWidth={2}
                          />
                          <Line
                            type="monotone"
                            dataKey="最高分"
                            stroke="#16a34a"
                          />
                          <Line
                            type="monotone"
                            dataKey="最低分"
                            stroke="#dc2626"
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    {examSel === "__class__" && examsData.classAi && (
                      <div className="arena-judge">
                        <h3>全班 AI 分析</h3>
                        <MessageText text={examsData.classAi.analysis} />
                        <p className="muted">
                          分析时间：{" "}
                          {new Date(examsData.classAi.created).toLocaleString(
                            "zh-CN",
                          )}
                          （点“全班 AI 分析”可重新生成）
                        </p>
                      </div>
                    )}
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>学号</TableHead>
                          <TableHead>姓名</TableHead>
                          {examsData.exams.map((e) => (
                            <TableHead key={e.id}>
                              {e.name}{" "}
                              <button
                                type="button"
                                className="exam-del"
                                title={`删除这场考试（均分 ${e.avg}，${e.count} 人）`}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `确定删除考试“${e.name}”及其全部成绩吗？`,
                                    )
                                  )
                                    void act(async () => {
                                      await api(
                                        "/teacher/exams/remove",
                                        "POST",
                                        { id: e.id },
                                      );
                                      await loadExams();
                                    });
                                }}
                              >
                                ×
                              </button>
                            </TableHead>
                          ))}
                          <TableHead>星数/胜场</TableHead>
                          <TableHead>近 30 天活跃</TableHead>
                          <TableHead>AI 分析</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {examsData.rows.map((r) => (
                          <TableRow key={r.id}>
                            <TableCell>{r.id}</TableCell>
                            <TableCell>{r.name}</TableCell>
                            {examsData.exams.map((e) => (
                              <TableCell key={e.id}>
                                {examCellView(r.cells[e.id])}
                              </TableCell>
                            ))}
                            <TableCell>
                              ★ {r.stars} / {r.wins} 胜
                            </TableCell>
                            <TableCell>
                              {r.activeDays} 天
                              {r.lastActive
                                ? `（最近 ${r.lastActive}）`
                                : "（从未）"}
                            </TableCell>
                            <TableCell>
                              <Button
                                onClick={() => pickStudent(r.id)}
                                disabled={examBusy}
                              >
                                {examsData.studentAi[r.id]
                                  ? "查看分析"
                                  : "AI 分析"}
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {examSel &&
                      examSel !== "__class__" &&
                      (() => {
                        const row = examsData.rows.find(
                          (r) => r.id === examSel,
                        );
                        const ai = examsData.studentAi[examSel];
                        const st = ai?.stats ?? null;
                        if (!row) return null;
                        return (
                          <div className="arena-question">
                            <h3>
                              AI 学情画像 · {row.name}（{row.id}）{" "}
                              {examBusy && (
                                <span className="muted">分析中…</span>
                              )}
                            </h3>
                            {st && (
                              <div className="exam-charts">
                                <div>
                                  <h4>历次考试成绩</h4>
                                  <ResponsiveContainer
                                    width="100%"
                                    height={200}
                                  >
                                    <LineChart
                                      data={(st.exams || []).map((e) => ({
                                        name: e.name,
                                        分数: e.score,
                                        班均: e.classAvg,
                                      }))}
                                    >
                                      <CartesianGrid strokeDasharray="3 3" />
                                      <XAxis dataKey="name" />
                                      <YAxis />
                                      <Tooltip />
                                      <Line
                                        type="monotone"
                                        dataKey="分数"
                                        stroke="#2563eb"
                                        strokeWidth={2}
                                      />
                                      <Line
                                        type="monotone"
                                        dataKey="班均"
                                        stroke="#9ca3af"
                                        strokeDasharray="4 4"
                                      />
                                    </LineChart>
                                  </ResponsiveContainer>
                                </div>
                                <div>
                                  <h4>平台学习数据</h4>
                                  <ResponsiveContainer
                                    width="100%"
                                    height={200}
                                  >
                                    <BarChart
                                      data={[
                                        {
                                          项目: "练习做对",
                                          数量: st.practice?.correct ?? 0,
                                        },
                                        {
                                          项目: "练习总数",
                                          数量: st.practice?.total ?? 0,
                                        },
                                        {
                                          项目: "提交代码",
                                          数量: st.submissions?.total ?? 0,
                                        },
                                        {
                                          项目: "排位场次",
                                          数量: st.arena?.games ?? 0,
                                        },
                                        {
                                          项目: "排位胜场",
                                          数量: st.arena?.wins ?? 0,
                                        },
                                        {
                                          项目: "提问数",
                                          数量: st.chatMessages ?? 0,
                                        },
                                        {
                                          项目: "未解决错题",
                                          数量: st.mistakes?.open ?? 0,
                                        },
                                        {
                                          项目: "活跃天数",
                                          数量: st.activity?.activeDays30 ?? 0,
                                        },
                                      ]}
                                    >
                                      <CartesianGrid strokeDasharray="3 3" />
                                      <XAxis dataKey="项目" />
                                      <YAxis allowDecimals={false} />
                                      <Tooltip />
                                      <Bar dataKey="数量" fill="#2563eb" />
                                    </BarChart>
                                  </ResponsiveContainer>
                                </div>
                              </div>
                            )}
                            {st && (st.practice?.wrongTopics?.length ?? 0) > 0 && (
                              <p>
                                练习易错知识点：
                                {st.practice!.wrongTopics.map((t) => (
                                  <span className="arena-tag" key={t.topic}>
                                    {t.topic} ×{t.c}
                                  </span>
                                ))}
                              </p>
                            )}
                            {ai ? (
                              <>
                                <div className="arena-judge">
                                  <MessageText text={ai.analysis} />
                                </div>
                                <p className="muted">
                                  上次分析：{" "}
                                  {new Date(ai.created).toLocaleString("zh-CN")}
                                </p>
                              </>
                            ) : (
                              <p>模型分析中，稍等几秒…</p>
                            )}
                            <div className="exam-toolbar">
                              <Button
                                onClick={() =>
                                  void act(() => runAnalyze(examSel))
                                }
                                disabled={examBusy}
                              >
                                重新 AI 分析
                              </Button>
                              <Button
                                className="ghost"
                                onClick={() => setExamSel("")}
                              >
                                收起
                              </Button>
                            </div>
                          </div>
                        );
                      })()}
                  </>
                )}
              </section>
            </TabsContent>
          )}
          <TabsContent value="ai">
            <div className="chat-layout">
              <section className="history-panel">
                <h2>已学知识点</h2>
                <p className="muted">
                  按班级和课程保存；代理出题、追问时会使用“最近学的知识点”。勾选后，可直接对代理说“AI生成最新知识点题目抽一名学生回答”。
                </p>
                {kb?.classes.length ? (
                  <Choice
                    label="班级"
                    value={wbClass}
                    values={kb.classes}
                    onChange={(v) => {
                      setWbClass(v);
                      void act(() => loadKnowledge(v));
                    }}
                    disabled={wbSending}
                  />
                ) : null}
                <div className="choice">
                  <span>课程</span>
                  <Input
                    aria-label="课程"
                    value={wbCourse}
                    maxLength={60}
                    onChange={(e) => setWbCourse(e.target.value)}
                    onBlur={() => act(() => loadKnowledge(wbClass))}
                  />
                </div>
                <div className="knowledge-list">
                  {(
                    kb?.items ??
                    topics.map((t) => ({
                      topic: t,
                      learned: false,
                      updated: 0,
                    }))
                  ).map((item) => (
                    <label className="knowledge-item" key={item.topic}>
                      <input
                        type="checkbox"
                        checked={item.learned}
                        onChange={(e) =>
                          act(() =>
                            toggleKnowledge(item.topic, e.target.checked),
                          )
                        }
                        disabled={pending || wbSending}
                      />
                      <span>{item.topic}</span>
                      <small>
                        {item.learned && item.updated
                          ? formatTime(item.updated)
                          : item.learned
                            ? "已学"
                            : "未学"}
                      </small>
                    </label>
                  ))}
                </div>
              </section>
              <section className="content-panel">
                <h2>与代理对话</h2>
                <div className="wb-messages">
                  {!wbMessages.length && (
                    <p className="empty-state">
                      可以这样命令代理：“随机抽一名学生”“AI生成最新知识点题目抽一名学生回答”“已学知识点有哪些”“今天讲了
                      for 语句，标记为已学”。
                    </p>
                  )}
                  {wbMessages.map((m) => (
                    <article
                      className={
                        "message " + (m.role === "user" ? "user" : "assistant")
                      }
                      key={m.id}
                    >
                      <div className="message-label">
                        {m.role === "user" ? "我" : "AI工作台"} ·{" "}
                        {formatTime(m.created)}
                      </div>
                      <MessageText text={m.content} />
                      {m.role === "assistant"
                        ? parseActions(m.detail).map((action, i) => (
                            <WorkbenchCard action={action} key={i} />
                          ))
                        : null}
                    </article>
                  ))}
                  {wbSending && (
                    <article className="message assistant">
                      <div className="message-label">AI工作台</div>
                      <MessageText text="正在思考 / 执行动作……" />
                    </article>
                  )}
                </div>
                <form className="composer" onSubmit={sendWorkbench}>
                  <Textarea
                    aria-label="对代理说"
                    placeholder="例如：随机抽一名学生；AI生成最新知识点题目抽一名学生回答…"
                    value={wbInput}
                    onChange={(e) => setWbInput(e.target.value)}
                    maxLength={2000}
                    disabled={wbSending}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        (e.ctrlKey || e.metaKey) &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <div className="composer-bottom">
                    <span>
                      代理只能调用抽人、出题等白名单动作，不会修改任何代码。
                      <small>Ctrl / ⌘ + Enter 发送</small>
                    </span>
                    <Button
                      type="submit"
                      disabled={!wbInput.trim() || wbSending}
                    >
                      {wbSending ? "执行中…" : <ArrowUp />}
                      {wbSending ? "" : "发送"}
                    </Button>
                  </div>
                </form>
              </section>
            </div>
          </TabsContent>
          <TabsContent value="codeworld">
            {tab === "codeworld" && (
              <Suspense fallback={<output>正在载入 CodeWorld…</output>}>
                <CodeWorld user={user}
                  onPractice={(selected) => { setPracticeTopic(selected); setQuestion(null); setResult(null); setAnswer(""); setTab("practice"); }}
                  onArena={() => setTab("arena")}
                />
              </Suspense>
            )}
          </TabsContent>
          <TabsContent value="settings">
            {user.role === "teacher" && (
              <section className="content-panel">
                <h2>模型 API 配置</h2>
                <p className="muted">
                  可保存多个 OpenAI 兼容 API，设为默认后新对话将使用该配置。
                </p>
                <form
                  className="password-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    act(async () => {
                      await api("/teacher/models", "POST", {
                        name: f.get("model-name"),
                        baseUrl: f.get("base-url"),
                        apiKey: f.get("api-key"),
                        model: f.get("model-id"),
                        isDefault: f.get("default") === "on",
                      });
                      (e.target as HTMLFormElement).reset();
                      await loadModelConfigs();
                      await checkModel();
                      setNotice("模型 API 配置已保存。");
                    });
                  }}
                >
                  <label>
                    配置名称
                    <Input
                      name="model-name"
                      required
                      placeholder="例如：本机 oMLX"
                    />
                  </label>
                  <label>
                    API 地址
                    <Input
                      name="base-url"
                      required
                      placeholder="http://127.0.0.1:11434/v1"
                    />
                  </label>
                  <label>
                    API Key
                    <Input
                      name="api-key"
                      type="password"
                      autoComplete="off"
                      placeholder="可留空"
                    />
                  </label>
                  <label>
                    模型 ID
                    <Input
                      name="model-id"
                      required
                      placeholder="从模型列表复制精确 ID"
                    />
                  </label>
                  <label>
                    <input name="default" type="checkbox" /> 保存为默认配置
                  </label>
                  <Button type="submit" disabled={pending}>
                    保存模型配置
                  </Button>
                </form>
                {modelConfigs.map((m) => (
                  <div className="section-heading" key={m.id}>
                    <span>
                      <strong>{m.name}</strong> · {m.model}
                      <small>{m.base_url}</small>
                    </span>
                    <span>
                      {m.is_default ? (
                        "当前默认"
                      ) : (
                        <Button
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            act(async () => {
                              await api("/teacher/models/" + m.id, "PATCH", {
                                isDefault: true,
                              });
                              await loadModelConfigs();
                              await checkModel();
                            })
                          }
                        >
                          设为默认
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        disabled={pending}
                        onClick={() =>
                          act(async () => {
                            await api("/teacher/models/" + m.id, "DELETE");
                            await loadModelConfigs();
                            await checkModel();
                          })
                        }
                      >
                        删除
                      </Button>
                    </span>
                  </div>
                ))}
              </section>
            )}
            <section className="content-panel">
              <h2>修改密码</h2>
              <p className="muted">
                设置至少 10 位的新密码。保存后会退出此账号的所有登录。
              </p>
              <form
                className="password-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  act(async () => {
                    if (f.get("new") !== f.get("confirm"))
                      throw Error("两次输入的新密码不同。");
                    await api("/password", "POST", {
                      oldPassword: f.get("old"),
                      newPassword: f.get("new"),
                    });
                    clearUser();
                    setError("密码已更新，请重新登录。");
                  });
                }}
              >
                <label>
                  原密码
                  <Input
                    name="old"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={128}
                  />
                </label>
                <label>
                  新密码
                  <Input
                    name="new"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={10}
                    maxLength={128}
                  />
                </label>
                <label>
                  确认新密码
                  <Input
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={10}
                    maxLength={128}
                  />
                </label>
                <Button type="submit" disabled={pending}>
                  保存新密码
                </Button>
              </form>
            </section>
          </TabsContent>
        </Tabs>
        <footer className="workspace-footer">
          教师主导教学，AI 辅助思考。
          <span>数据存储在本地 Mac · 不执行学生代码</span>
        </footer>
      </div>
    </main>
  );
}
