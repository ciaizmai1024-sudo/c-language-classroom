// 课程表与判题表自检：任务数量、多用例、公开/隐藏用例、参考解与常见错解、
// 以及「判题必须用服务端持有的输入重跑」这条边界。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GRADE_LIMITS,
  SWITCH_TOPIC,
  TASKS,
  TASK_SET_VERSION,
  TASK_TOPIC,
  publicTask,
  validateTaskTable,
} from "../lib/codeworld/tasks.mjs";
import { LANGUAGE_TAG, gradeSubmission, verifyTaskTable } from "../lib/codeworld/grader.mjs";
import { runProgram } from "../lib/codeworld/interpreter.mjs";

test("任务表：20+ 个 if 任务 + switch/case 任务、序号连续、多种任务形态", () => {
  assert.deepEqual(validateTaskTable(), []);
  assert.ok(TASKS.length >= 26, `任务太少：${TASKS.length}`);
  const swTasks = TASKS.filter((t) => t.topic === SWITCH_TOPIC);
  assert.ok(swTasks.length >= 6, `switch 任务太少：${swTasks.length}`);
  const kinds = new Set(TASKS.map((t) => t.kind));
  for (const k of ["observe", "predict", "edit", "blank", "compose", "free"])
    assert.ok(kinds.has(k), `缺任务形态 ${k}`);
  assert.ok(TASKS.reduce((n, t) => n + t.cases.length, 0) >= 60, "用例总数太少");
  // 覆盖点：边界、==、else 排他、嵌套、作用域、短路、只读场景变量、switch/case
  const text = TASKS.map((t) => t.skills.join(" ")).join(" ");
  for (const skill of [
    "边界",
    "== ",
    "else 排他",
    "嵌套",
    "作用域",
    "短路",
    "只读场景变量",
    "switch / case",
    "break 防贯穿",
    "多 case 合并",
    "整数除法",
    "求余 %",
  ])
    assert.ok(text.includes(skill), `技能覆盖缺少：${skill}`);
  assert.ok(
    TASKS.every(
      (t) =>
        (t.topic === TASK_TOPIC || t.topic === SWITCH_TOPIC) &&
        t.language === LANGUAGE_TAG,
    ),
  );
  // 题目说明应包含变量/知识点/动作指引，方便学生读懂
  assert.ok(TASKS.every((t) => t.scenario.includes("【变量】") && t.scenario.includes("【知识点复习】")));
});

test("switch 任务必须使用 switch/case 语法（用 if 绕过会被判未通过）", () => {
  const bypass = `int main(void) {
    if (cmd == 1) feed();
    else if (cmd == 2) play();
    else if (cmd == 3) sleep();
    else clean();
    return 0;
  }`;
  const r = gradeSubmission("cw-sw-01", bypass);
  assert.equal(r.passed, false);
  assert.equal(r.reason, "missing-keywords");
  assert.deepEqual(r.missingPieces, ["switch", "case"]);
  // 注释或字符串里写 switch 也不算数
  const fake = `// switch case\nint main(void) { if (cmd == 1) feed(); else if (cmd == 2) play(); else if (cmd == 3) sleep(); else clean(); printf("switch case"); return 0; }`;
  assert.equal(gradeSubmission("cw-sw-01", fake).reason, "missing-keywords");
});

test("每个任务都有多个服务端用例，且至少有隐藏用例防背答案", () => {
  for (const t of TASKS) {
    assert.ok(t.cases.length >= 3, `${t.id} 用例不足`);
    assert.ok(t.cases.some((c) => !c.public), `${t.id} 没有隐藏用例`);
    for (const c of t.cases) {
      assert.ok(Object.keys(c.inputs.vars ?? {}).length > 0 || c.inputs.actions?.length, `${t.id}/${c.name} 没有场景输入`);
      for (const v of Object.values(c.inputs.vars ?? {}))
        assert.ok(Number.isInteger(v), `${t.id}/${c.name} 场景变量必须是整数`);
    }
    // 每个任务的用例之间必须真的能区分（至少两例期望不同）
    const sigs = new Set(
      t.cases.map((c) => JSON.stringify([c.expect.actions, c.expect.output, c.expect.vars, c.expect.status])),
    );
    assert.ok(sigs.size >= 2, `${t.id} 的用例期望全都一样，测不出差别`);
  }
});

test("判题表自检：参考解全过、常见错解至少挂一个用例", () => {
  assert.deepEqual(verifyTaskTable(), []);
});

test("判题用的是服务端持有的输入，学生代码只能读不能改", () => {
  const t = TASKS.find((x) => x.id === "cw-if-01");
  const hidden = t.cases.find((c) => !c.public);
  const r = gradeSubmission(t.id, t.solution);
  assert.equal(r.ok, true);
  assert.equal(r.taskRev, TASK_SET_VERSION);
  assert.equal(r.language, LANGUAGE_TAG);
  assert.equal(r.totalCases, t.cases.length);
  // 隐藏用例不把期望细节回传（只回是否通过）
  const shown = r.cases.find((c) => !c.public);
  assert.equal(shown.expect, undefined);
  assert.equal(shown.inputs, undefined);
  assert.equal(shown.passed, true);
  assert.ok(hidden);
  // 学生试图给场景变量赋值 → 运行时报错，那一格用例不通过
  const assign = gradeSubmission(t.id, 'int main(void) {\n  if (food < 3) feed();\n  food = 0;\n  return 0;\n}');
  assert.equal(assign.passed, false);
  const caseWithErr = assign.cases.find((c) => c.public && c.got.error);
  assert.match(caseWithErr.got.error, /只读/);
});

test("判题结果会指出哪一格没过（公开用例回传跑出来的事实）", () => {
  const t = TASKS.find((x) => x.id === "cw-if-09");
  const r = gradeSubmission(t.id, t.anti);
  assert.equal(r.passed, false);
  const failed = r.cases.filter((c) => !c.passed);
  assert.ok(failed.length >= 1);
  const publicFail = failed.find((c) => c.public);
  assert.ok(publicFail.misses.length >= 1);
  assert.ok(publicFail.got.actions.length >= 0);
  assert.ok(publicFail.inputs.vars, "公开用例要回传场景输入，方便学生改");
});

test("判题预算比预览更紧，超限按失败处理", () => {
  const t = TASKS[0];
  assert.ok(GRADE_LIMITS.maxSourceChars < 6000 && GRADE_LIMITS.maxSteps <= 20000);
  const fat = `int v = 0;\n${Array.from({ length: 300 }, () => "  v = v + 1;").join("\n")}\n  if (v > 3) feed();`;
  const r = gradeSubmission(t.id, fat);
  assert.equal(r.passed, false);
  assert.ok(r.cases.some((c) => !c.passed && (c.status === "static" || c.status === "limit")));
  // 预览（同一解释器）用默认预算能跑，判题用紧预算挡住 → 客户端结果不可信
  const preview = runProgram(fat, { inputs: t.cases[0].inputs });
  assert.equal(preview.status, "ok");
});

test("学生视图不下发参考解、错解和隐藏期望", () => {
  for (const t of TASKS) {
    const view = publicTask(t);
    assert.equal(view.solution, undefined);
    assert.equal(view.anti, undefined);
    assert.equal(view.cases.length, t.cases.filter((c) => c.public).length);
    for (const c of view.cases) assert.ok(c.expect, "公开用例的期望要给学生看");
    const locked = publicTask(t, { classroomMode: true, maxOrder: 2 });
    assert.equal(locked.locked, t.order > 2);
  }
});
