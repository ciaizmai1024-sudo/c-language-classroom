// Learning achievements are separate from cosmetic XP, and never decay.
// All evidence comes from server-graded questions or formal CodeWorld tasks.
export const REVIEW_MS = 7 * 24 * 60 * 60 * 1000;
export const REVIEW_REWARD = Object.freeze({ coins: 2, xp: 3, energy: 2 });
export const PATHS = Object.freeze([
  { id: "keeper", name: "治愈伙伴", note: "照顾宠物、输入输出和条件判断", icon: "🌿", capstone: { name: "治愈光环", pose: "happy", requires: ["io","if"] }, order: ["io", "variables", "if", "nested", "switch"] },
  { id: "explorer", name: "探索伙伴", note: "变量运算、判断与探索", icon: "🧭", capstone: { name: "寻宝之眼", pose: "walk", requires: ["variables","nested"] }, order: ["variables", "if", "io", "nested", "switch"] },
  { id: "strategist", name: "策略伙伴", note: "分支决策和指令技能", icon: "⚡", capstone: { name: "策略闪光", pose: "evolve", requires: ["if","switch"] }, order: ["if", "switch", "nested", "variables", "io"] },
]);
export const SKILLS = Object.freeze([
  { id: "variables", name: "能量计算", topic: "变量与运算", icon: "🔢", pose: "train",
    practice: [["数据表示与处理", 2], ["赋值语句与赋值表达式", 2], ["运算与表达式", 3]], tasks: [] },
  { id: "io", name: "沟通之声", topic: "输入输出与顺序结构", icon: "💬", pose: "happy",
    practice: [["数据输入输出", 3], ["顺序结构", 2]], tasks: [] },
  { id: "if", name: "智慧照料", topic: "if 条件选择", icon: "🍎", pose: "eat",
    practice: [], tasks: ["cw-if-01", "cw-if-02", "cw-if-03", "cw-if-04", "cw-if-09"] },
  { id: "nested", name: "双重判断", topic: "嵌套 if", icon: "🛡️", pose: "train",
    practice: [], tasks: ["cw-if-08", "cw-if-16", "cw-if-20"] },
  { id: "switch", name: "指令选择", topic: "switch / case", icon: "✨", pose: "evolve",
    practice: [], tasks: ["cw-sw-01", "cw-sw-02", "cw-sw-03", "cw-sw-06"] },
]);
// Judge before inserting the current attempt. Wrong answers never create eligibility
// for a larger reward; already mastered questions earn only spaced-review rewards.
export function practiceRewardKind(priorCorrectAt, hadWrong, now) {
  if (priorCorrectAt == null) return hadWrong ? "corrected" : "first";
  return now - priorCorrectAt >= REVIEW_MS ? "review" : "repeat";
}
export function learningView({ path, counts, passed, taskList, access, evidenceTotals }) {
  const selected = PATHS.find(p => p.id === path) ?? null;
  const open = t => !!t && (!access.classroomMode || t.order <= access.maxOrder);
  const byId = new Map(taskList.map(t => [t.id, t]));
  const skillList = SKILLS.map(s => {
    const requirements = [
      ...s.practice.map(([topic, required]) => ({
        label: topic, current: Math.min(required, counts[topic] ?? 0), required, taskId: null, open: true,
      })),
      ...s.tasks.map(id => {
        const task = byId.get(id);
        return { label: task?.title ?? id, current: passed.has(id) ? 1 : 0, required: 1, taskId: id, open: open(task) };
      }),
    ];
    const done = requirements.reduce((n, r) => n + r.current, 0);
    const total = requirements.reduce((n, r) => n + r.required, 0);
    const next = requirements.find(r => r.current < r.required && r.open);
    return {
      id: s.id, name: s.name, topic: s.topic, icon: s.icon, pose: s.pose,
      done, total, unlocked: done === total, requirements,
      nextTask: next?.taskId ?? null,
      nextPractice: next && !next.taskId ? next.label : null,
    };
  });
  if (selected) skillList.sort((a,b) => selected.order.indexOf(a.id) - selected.order.indexOf(b.id));
  const goal = access.classroomMode ? taskList.find(t => t.order === access.maxOrder) : null;
  const unlocked = new Set(skillList.filter(s => s.unlocked).map(s => s.id));
  return { path: selected?.id ?? null, paths: PATHS.map(({ id, name, note, icon, capstone }) => ({
    id, name, note, icon, capstone: {
      name: capstone.name, pose: capstone.pose,
      requires: capstone.requires.map(key => skillList.find(s => s.id === key).name),
      unlocked: capstone.requires.every(key => unlocked.has(key)),
    },
  })),
    skills: skillList, ...evidenceTotals,
    goal: goal ? { taskId: goal.id, title: goal.title, order: goal.order, completed: passed.has(goal.id) } : null,
    upcoming: ["while / do-while", "for 循环"],
  };
}
