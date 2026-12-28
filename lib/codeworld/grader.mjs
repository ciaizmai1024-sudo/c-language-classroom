// CodeWorld 正式判题（服务端专用）：用同一份受限解释器重跑学生代码，
// 测试输入与期望都来自 lib/codeworld/tasks.mjs，客户端只交「任务ID + 代码」。
// 客户端预览结果一律不采信；判题预算比预览更紧。
import { runProgram } from './interpreter.mjs';
import { LANGUAGE_ID, LANGUAGE_VERSION, ACTIONS } from './interpreter.mjs';
import { GRADE_LIMITS, TASKS, TASK_BY_ID, TASK_SET_VERSION } from './tasks.mjs';

export const LANGUAGE_TAG = `${LANGUAGE_ID}/${LANGUAGE_VERSION}`;

const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
const compact = (s) => stripComments(s).replace(/\s+/g, '');

export function normalizeAction(e) {
  return e.args?.length ? `${e.action}(${e.args.join(',')})` : `${e.action}()`;
}

/** 拼接类任务：要求题目给的每一块都被原样使用（忽略空白与注释）。 */
function missingPieces(task, code) {
  if (!task.pieces?.length) return [];
  const body = compact(code);
  return task.pieces.filter((p) => !body.includes(compact(p)));
}

/** 语法要求检查：剥离注释和字符串字面量后按单词边界匹配，确保练习到指定语法。 */
function missingKeywords(task, code) {
  if (!task.requireKeywords?.length) return [];
  const cleaned = stripComments(code).replace(/"(?:\\.|[^"\\])*"/g, '""');
  return task.requireKeywords.filter(
    (kw) => !new RegExp(`\\b${kw}\\b`).test(cleaned),
  );
}

function compare(expect, got) {
  const misses = [];
  if (expect.status !== undefined && expect.status !== got.status)
    misses.push({ field: 'status', want: expect.status, got: got.status });
  else if (expect.status === undefined && got.status !== 'ok')
    misses.push({ field: 'status', want: 'ok', got: got.status });
  if (expect.actions !== undefined && expect.actions.join('|') !== got.actions.join('|'))
    misses.push({
      field: 'actions',
      want: expect.actions.join(' '),
      got: got.actions.join(' ') || '（没有动作）',
    });
  if (expect.output !== undefined && expect.output !== got.output)
    misses.push({ field: 'output', want: expect.output, got: got.output });
  if (expect.vars)
    for (const [name, want] of Object.entries(expect.vars))
      if (got.vars[name] !== want)
        misses.push({ field: `变量 ${name}`, want, got: got.vars[name] ?? null });
  if (expect.conditions !== undefined && got.conditions !== expect.conditions)
    misses.push({
      field: '判断次数',
      want: expect.conditions,
      got: got.conditions,
    });
  if (expect.errorIncludes && !got.errorText.includes(expect.errorIncludes))
    misses.push({ field: '错误信息', want: expect.errorIncludes, got: got.errorText });
  return misses;
}

/**
 * 判一份提交。返回值只含判题事实（不含奖励）：
 * { ok, passed, taskRev, language, cases: [...], missingPieces, reason }
 */
export function gradeSubmission(taskId, code, options = {}) {
  const task = TASK_BY_ID.get(taskId);
  if (!task) return { ok: false, reason: 'unknown-task', cases: [] };
  if (typeof code !== 'string' || !code.trim())
    return {
      ok: false,
      reason: 'empty-code',
      cases: [],
      passed: false,
      passedCases: 0,
      totalCases: task.cases.length,
      taskRev: TASK_SET_VERSION,
      language: LANGUAGE_TAG,
      missingPieces: [],
    };
  const limits = { ...GRADE_LIMITS, ...task.limits, ...options.limits };
  const missing = missingPieces(task, code);
  if (missing.length)
    return {
      ok: false,
      reason: 'missing-pieces',
      missing,
      taskRev: TASK_SET_VERSION,
      language: LANGUAGE_TAG,
      passed: false,
      passedCases: 0,
      totalCases: task.cases.length,
      cases: [],
      missingPieces: missing,
    };
  const missingKw = missingKeywords(task, code);
  if (missingKw.length)
    return {
      ok: false,
      reason: 'missing-keywords',
      missing: missingKw,
      taskRev: TASK_SET_VERSION,
      language: LANGUAGE_TAG,
      passed: false,
      passedCases: 0,
      totalCases: task.cases.length,
      cases: [],
      missingPieces: missingKw,
    };
  const cases = task.cases.map((c) => {
    const result = runProgram(code, { inputs: c.inputs, limits });
    const got = {
      status: result.status,
      actions: result.events
        .filter((e) => e.type === 'action' && e.origin === 'program')
        .map(normalizeAction),
      output: result.output,
      vars: result.vars,
      conditions: result.events.filter((e) => e.type === 'condition').length,
      errorText: result.error?.message ?? '',
      errorLine: result.error?.line ?? 0,
    };
    const misses = compare(c.expect ?? {}, got);
    return {
      name: c.name,
      public: !!c.public,
      passed: misses.length === 0,
      status: got.status,
      // 公开用例把"跑出来的是什么"给学生看；隐藏用例只回是否通过，避免背答案。
      ...(c.public
        ? {
            inputs: c.inputs,
            got: {
              actions: got.actions,
              output: got.output,
              conditions: got.conditions,
              error: got.errorText || null,
              line: got.errorLine || null,
            },
            expect: c.expect,
            misses,
          }
        : { misses }),
      steps: result.steps,
      elapsedMs: result.elapsedMs,
    };
  });
  const passedCases = cases.filter((c) => c.passed).length;
  return {
    ok: true,
    passed: passedCases === cases.length,
    reason: passedCases === cases.length ? null : 'cases-failed',
    taskId,
    taskRev: TASK_SET_VERSION,
    language: LANGUAGE_TAG,
    totalCases: cases.length,
    passedCases,
    cases,
    missingPieces: [],
    maxElapsedMs: Math.max(0, ...cases.map((c) => c.elapsedMs ?? 0)),
    maxSteps: Math.max(0, ...cases.map((c) => c.steps ?? 0)),
  };
}

/** 表自检：每条参考解必须全过，每条"常见错解"必须至少挂一个用例。 */
export function verifyTaskTable() {
  const problems = [];
  for (const task of TASKS) {
    const good = gradeSubmission(task.id, task.solution);
    if (!good.ok || !good.passed)
      problems.push(
        `${task.id} 参考解没过：${JSON.stringify(
          good.cases.filter((c) => !c.passed).map((c) => c.name),
        )}`,
      );
    const bad = gradeSubmission(task.id, task.anti);
    if (bad.ok && bad.passed) problems.push(`${task.id} 常见错解竟然全过`);
  }
  return problems;
}

export const ACTION_WHITELIST = Object.keys(ACTIONS);
