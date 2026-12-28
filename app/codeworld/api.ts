// CodeWorld 前端调用helper（不含 UI，UI 在第 3 段接）。
// 只走同源 /api/codeworld/*：身份来自现有会话 Cookie，学生不传 studentId、奖励或测试输入。
// 类型对齐 server/codeworld.mjs 的实际返回；服务端改了结构，这里就要跟着改（tsc 会报错）。

export type ExecStatus = "ok" | "static" | "runtime" | "limit";

export interface ScenarioInput {
  vars?: Record<string, number>;
  actions?: (string | { action: string; args?: number[] })[];
}

export interface CaseExpect {
  status?: ExecStatus;
  actions?: string[];
  output?: string;
  vars?: Record<string, number>;
  conditions?: number;
  errorIncludes?: string;
}

export interface PublicCase {
  name: string;
  inputs: ScenarioInput;
  expect: CaseExpect;
}

export interface CwTask {
  id: string;
  order: number;
  kind: "observe" | "predict" | "edit" | "blank" | "compose" | "free";
  topic: string;
  title: string;
  skills: string[];
  brief: string;
  scenario: string;
  starter: string;
  pieces: string[];
  reward: { coins: number; xp: number };
  locked: boolean;
  cases: PublicCase[];
  progress: {
    attempts: number;
    passed: boolean;
    passedCases: number;
    totalCases: number;
    taskRev: string;
    firstPassed: number;
    lastAttempt: number;
    stale?: boolean;
  } | null;
}

export interface CwSpecies {
  id: string;
  name: string;
  element: string;
  tagline: string;
  base: { hunger: number; mood: number; energy: number };
  stages: string[];
  evolve: { level: number; coins: number }[];
  starter: { coins: number; items: Record<string, number> };
}

export interface LearningSkill {
  id: string; name: string; topic: string; icon: string;
  pose: string; done: number; total: number; unlocked: boolean;
  requirements: { label: string; current: number; required: number; taskId: string | null; open: boolean }[];
  nextTask: string | null; nextPractice: string | null;
}
export interface LearningView {
  path: string | null;
  paths: { id: string; name: string; icon: string; note: string; capstone: { name: string; pose: string; requires: string[]; unlocked: boolean } }[];
  skills: LearningSkill[];
  uniqueCorrect: number; corrected: number; passedTasks: number;
  goal: { taskId: string; title: string; order: number; completed: boolean } | null;
  upcoming: string[];
}

export interface CwSave {
  learning?: LearningView | null;
  skin?: { unlockLevel: number; unlocked: boolean; updated: number | null };
  care?: Record<string, { blocked: string | null; effects: Record<string, number>; xp: number; usedItem: string | null }> | null;
  species: string;
  speciesName: string;
  element: string;
  stage: number;
  stageName: string;
  stageNames: string[];
  hatched: boolean;
  petName: string;
  state: "awake" | "sleeping";
  sleepAvailableAt: number | null;
  hunger: number;
  mood: number;
  energy: number;
  level: number;
  xp: number;
  xpToNext: number | null;
  coins: number;
  house: string;
  houseName: string;
  nextStage: { level: number; coins: number } | null;
  canEvolve: boolean;
  inventory: Record<string, number>;
  created: number;
  updated: number;
  lastSeen: number;
}

export interface CwConfig {
  language: string;
  taskRev: string;
  enabled: boolean;
  classroomMode: boolean;
  maxOrder: number;
  taskCount: number;
  limits: Record<string, number>;
  hasSave: boolean;
  role: "student" | "teacher";
  species: CwSpecies[];
  shop: { id: string; name: string; price: number; kind: string; note: string }[];
  houses: { id: string; name: string; price: number; rewardRate: number; note: string }[];
  actions: { id: string; name: string; item: string | null; needs: Record<string, number> }[];
  rewards: {
    practice: { level: number; label: string; coins: number; energy: number; xp: number }[];
    arena: { coins: number; energy: number; xp: number };
    promotion: { coins: number; energy: number; xp: number };
    taskCare?: { energy: number; food: number };
  };
}

export interface CwCaseResult {
  name: string;
  public: boolean;
  passed: boolean;
  status: ExecStatus;
  inputs?: ScenarioInput;
  expect?: CaseExpect;
  got?: {
    actions: string[];
    output: string;
    conditions: number;
    error: string | null;
    line: number | null;
  };
  misses?: { field: string; want: unknown; got: unknown }[];
  steps: number;
  elapsedMs: number;
}

export interface CwSubmitView {
  result: {
    passed: boolean;
    passedCases: number;
    totalCases: number;
    taskRev: string;
    language: string;
    judgedBy: string;
    reason: string | null;
    missingPieces: string[];
    cases: CwCaseResult[];
  };
  progress: {
    attempts: number;
    passed: boolean;
    passedCases: number;
    totalCases: number;
    taskRev: string;
    firstPassed: number;
    lastAttempt: number;
  };
  rewarded: boolean;
  reward: {
    coins: number;
    xp: number;
    energy: number;
    energyCapped?: boolean;
    energyAfter?: number;
    items?: Record<string, number>;
    key: string;
  } | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, {
    credentials: "same-origin",
    method: init?.method,
    body: init?.body,
    headers: {
      "Content-Type": "application/json",
      "X-Classroom-Request": "1",
    },
  });
  const body = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(body.error ?? `请求失败（${r.status}）`);
  return body;
}

const post = <T>(path: string, data: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(data) });

export const codeworldApi = {
  config: () => request<CwConfig>("/api/codeworld/config"),
  save: () => request<{ save: CwSave | null }>("/api/codeworld/save"),
  egg: (species: string) => post<{ save: CwSave }>("/api/codeworld/save/egg", { species }),
  hatch: (name: string) => post<{ save: CwSave }>("/api/codeworld/save/hatch", { name }),
  act: (action: string) =>
    post<{ save: CwSave; delta: { hunger: number; mood: number; energy: number }; xpGained: number }>(
      "/api/codeworld/pet/act",
      { action },
    ),
  evolve: () => post<{ save: CwSave }>("/api/codeworld/pet/evolve", {}),
  learningPath: (path: string) => post<{ save: CwSave }>("/api/codeworld/pet/learning-path", { path }),
  skin: () => request<{ png: string | null }>("/api/codeworld/pet/skin"),
  uploadSkin: (png: string) => post<{ save: CwSave; png: string }>("/api/codeworld/pet/skin", { png }),
  removeSkin: () => post<{ save: CwSave; png: null }>("/api/codeworld/pet/skin/remove", {}),
  buy: (item: string, qty: number) => post<{ save: CwSave }>("/api/codeworld/shop/buy", { item, qty }),
  buyHouse: (house: string) => post<{ save: CwSave }>("/api/codeworld/house/buy", { house }),
  tasks: () => request<{ tasks: CwTask[] }>("/api/codeworld/tasks"),
  task: (taskId: string) => request<{ task: CwTask }>(`/api/codeworld/tasks/${taskId}`),
  submit: (taskId: string, code: string) =>
    post<CwSubmitView>("/api/codeworld/tasks/submit", { taskId, code }),
  teacherClasses: () => request<{ classes: TeacherClass[] }>("/api/codeworld/teacher/classes"),
  setClass: (data: { class: string; enabled: boolean; classroomMode?: boolean; maxOrder?: number }) =>
    post<TeacherClass>("/api/codeworld/teacher/classes", data),
  teacherSummary: (klass: string) =>
    request<{ access: TeacherClass; students: TeacherStudent[]; taskRev: string }>(
      `/api/codeworld/teacher/summary?class=${encodeURIComponent(klass)}`,
    ),
  teacherSubmissions: (klass: string, taskId?: string, userId?: string) =>
    request<TeacherSubmission[]>(
      `/api/codeworld/teacher/submissions?class=${encodeURIComponent(klass)}${
        taskId ? `&taskId=${taskId}` : ""
      }${userId ? `&userId=${userId}` : ""}`,
    ),
  teacherAudit: (klass: string) =>
    request<TeacherAuditRow[]>(`/api/codeworld/teacher/audit?class=${encodeURIComponent(klass)}`),
  rejudge: (userId: string, taskId: string) =>
    post<RejudgeView>("/api/codeworld/teacher/rejudge", { userId, taskId }),
};

export interface TeacherClass {
  class: string;
  students: number;
  saves: number;
  enabled: number;
  classroomMode: number;
  maxOrder: number;
  updated: number;
  updatedBy: string;
  taskCount?: number;
}

export interface TeacherStudent {
  id: string;
  name: string;
  submissions: number;
  passed_tasks: number;
  has_save: number;
  stage: number | null;
  level: number | null;
  coins: number | null;
}

export interface TeacherSubmission {
  id: number;
  user_id: string;
  name: string;
  task_id: string;
  task_rev: string;
  passed: number;
  passed_cases: number;
  total_cases: number;
  status: string;
  created: number;
  code: string;
}

export interface TeacherAuditRow {
  key: string;
  kind: "task" | "practice" | "hatch" | "arena" | "promotion";
  ref: string;
  coins: number;
  xp: number;
  energy: number;
  created: number;
  name: string;
}

export interface RejudgeView {
  submission: { id: number; taskRev: string; code: string; created: number };
  result: {
    passed: boolean;
    passedCases?: number;
    totalCases?: number;
    taskRev?: string;
    judgedBy: string;
    cases?: { name: string; public: boolean; passed: boolean }[];
    reason?: string;
    missingPieces?: string[];
  };
  progress: {
    attempts: number;
    passed: number;
    passed_cases: number;
    total_cases: number;
    task_rev: string;
  } | null;
  rewardHint: string;
}

export type CwApi = typeof codeworldApi;
