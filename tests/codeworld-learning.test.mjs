import { test } from "node:test";
import assert from "node:assert/strict";
import { PATHS, SKILLS, REVIEW_MS, practiceRewardKind, learningView } from "../lib/codeworld/learning.mjs";
import { TASKS } from "../lib/codeworld/tasks.mjs";
import { questions } from "../server/questions.mjs";
import { POSES } from "../app/codeworld/petSprite.mjs";

test("奖励只认首次正确或七天间隔复习，答错不能刷额外奖励", () => {
  const now = 20 * REVIEW_MS;
  assert.equal(practiceRewardKind(null, false, now), "first");
  assert.equal(practiceRewardKind(null, true, now), "corrected");
  assert.equal(practiceRewardKind(now - 1, true, now), "repeat");
  assert.equal(practiceRewardKind(now - REVIEW_MS + 1, false, now), "repeat");
  assert.equal(practiceRewardKind(now - REVIEW_MS, true, now), "review");
});
test("所有技能的证据存在于当前课程，基础题量足够，路线不改变解锁标准", () => {
  for (const s of SKILLS) {
    for (const [topic, required] of s.practice) assert.ok(questions.filter(q => q.topic === topic).length >= required, topic);
    for (const id of s.tasks) assert.ok(TASKS.some(t => t.id === id), id);
    assert.ok(POSES.includes(s.pose));
  }
  const counts = { "数据表示与处理": 2, "赋值语句与赋值表达式": 2, "运算与表达式": 3 };
  const passed = new Set(["cw-if-01","cw-if-02","cw-if-03","cw-if-04","cw-if-09"]);
  for (const p of PATHS) {
    const v = learningView({ path:p.id, counts, passed, taskList:TASKS,
      access:{classroomMode:true,maxOrder:4}, evidenceTotals:{uniqueCorrect:7,corrected:0,passedTasks:5} });
    assert.equal(v.path,p.id);
    assert.deepEqual(v.skills.filter(s=>s.unlocked).map(s=>s.id).sort(),["if","variables"]);
    assert.equal(v.skills.find(s=>s.id==="switch").nextTask,null);
    assert.equal(v.goal.taskId,"cw-if-04");
    assert.equal(v.goal.completed,true);
    assert.equal(v.upcoming.length,2);
    assert.ok(v.paths.every(route=>POSES.includes(route.capstone.pose)));
    assert.ok(v.paths.every(route=>!route.capstone.unlocked));
  }
});
test("新增基础题与答案合法、题号唯一、不提前开放循环", () => {
  const added = questions.filter(q => /^cw-.*(?:-\d+|\d+q)$/.test(q.id));
  assert.equal(added.length,15);
  for (const q of added) {
    assert.ok(q.options.includes(q.answer));
    assert.equal(new Set(q.options).size, q.options.length);
    assert.ok(!/循环/.test(q.topic));
  }
});

test("三路线专属技能按真实基础技能不同组合解锁，切换方向不消耗证据", () => {
  const counts = {"数据输入输出":3,"顺序结构":2};
  const passed = new Set(["cw-if-01","cw-if-02","cw-if-03","cw-if-04","cw-if-09"]);
  const opts={counts,passed,taskList:TASKS,access:{classroomMode:false,maxOrder:0},evidenceTotals:{uniqueCorrect:5,corrected:0,passedTasks:5}};
  for(const p of PATHS) {
    const view=learningView({...opts,path:p.id});
    assert.deepEqual(view.paths.filter(r=>r.capstone.unlocked).map(r=>r.id),["keeper"]);
  }
});
