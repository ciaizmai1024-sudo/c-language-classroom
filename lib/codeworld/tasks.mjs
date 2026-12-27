// CodeWorld 正式任务表（服务端持有，学生只提交「官方任务ID + 代码」）。
// 判题输入与期望都在这张表里：学生不传测试输入、不传成绩、不传奖励。
// 语言子集与事件语义见 docs/codeworld-language.md；接口见 docs/codeworld-backend.md。

export const TASK_SET_VERSION = 'cw-if-v1';
export const TASK_TOPIC = 'if语句';

/** 正式判题的紧预算：宿主只能收紧，不能放宽（见 interpreter §6）。 */
export const GRADE_LIMITS = Object.freeze({
  maxSourceChars: 1600,
  maxTokens: 1200,
  maxStatements: 120,
  maxDeclPerFunction: 30,
  maxDepth: 10,
  maxExprDepth: 24,
  maxSteps: 4000,
  maxEvents: 4000,
  maxOutputChars: 400,
  maxPrintCalls: 40,
  maxWallClockMs: 1500,
});

const SHELL = 'int main(void) {\n  // 在这里写下你的判断\n  return 0;\n}';

export const TASKS = [
  {
    id: 'cw-if-01',
    order: 1,
    kind: 'observe',
    title: '饿了才吃饭',
    skills: ['if 单分支', '只读场景变量'],
    brief:
      '你在照顾一只宠物。游戏用整数 food 表示它现在吃得有多饱，数字越小越饿。food 小于 3 时喂它一次；等于 3 或大于 3 时什么也不做。请在 main 里写一个 if，条件成立时调用内置的喂食函数 feed();（括号里不填东西，末尾要写分号）。',
    scenario: 'food 由游戏给出，直接读，不用声明也不要修改。main 上方的 void feed(void); 是函数声明，表示游戏已经提供了喂食功能；只有程序执行到 feed(); 才会喂食。先预览 food 为 2 和 3 的用例，看看哪里会喂、哪里会跳过。',
    starter: '// 游戏提供的喂食函数：这里只声明，不会喂食。\nvoid feed(void);\n\nint main(void) {\n  // 在这里写 if：够饿时调用 feed();\n  return 0;\n}',
    reward: { coins: 20, xp: 25 },
    cases: [
      { name: '有点饿（food = 2）', public: true, inputs: { vars: { food: 2 } }, expect: { actions: ['feed()'] } },
      { name: '非常饿', inputs: { vars: { food: 0 } }, expect: { actions: ['feed()'] } },
      { name: '刚到边界（food = 3）', public: true, inputs: { vars: { food: 3 } }, expect: { actions: [] } },
      { name: '吃得很饱', inputs: { vars: { food: 7 } }, expect: { actions: [] } },
    ],
    solution: 'void feed(void);\n\nint main(void) {\n  if (food < 3) feed();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (food <= 3) feed();\n  return 0;\n}',
  },
  {
    id: 'cw-if-02',
    order: 2,
    kind: 'observe',
    title: '边界值 3 也要吃',
    skills: ['边界', '< 与 <='],
    brief:
      '观察记录：饱食度 3 是"该吃"的边界，3 和比 3 小的都要吃，比 3 大的不吃。注意边界这一格。',
    scenario: 'food 只读。',
    starter: SHELL,
    reward: { coins: 22, xp: 28 },
    cases: [
      { name: '刚好 3', public: true, inputs: { vars: { food: 3 } }, expect: { actions: ['feed()'] } },
      { name: '比 3 小', public: true, inputs: { vars: { food: 2 } }, expect: { actions: ['feed()'] } },
      { name: '比 3 大', inputs: { vars: { food: 4 } }, expect: { actions: [] } },
      { name: '负数也吃', inputs: { vars: { food: -9 } }, expect: { actions: ['feed()'] } },
    ],
    solution: 'int main(void) {\n  if (food <= 3) feed();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (food < 3) feed();\n  return 0;\n}',
  },
  {
    id: 'cw-if-03',
    order: 3,
    kind: 'observe',
    title: '心情不好才陪它玩',
    skills: ['if 单分支', '边界', '负数比较'],
    brief: '观察记录：心情是负数才去陪玩，0 和正数都不用陪。',
    scenario: 'mood 只读，可能是负数。',
    starter: SHELL,
    reward: { coins: 22, xp: 30 },
    cases: [
      { name: '心情差', public: true, inputs: { vars: { mood: -1 } }, expect: { actions: ['play()'] } },
      { name: '刚好 0', public: true, inputs: { vars: { mood: 0 } }, expect: { actions: [] } },
      { name: '心情很差', inputs: { vars: { mood: -100 } }, expect: { actions: ['play()'] } },
      { name: '心情很好', inputs: { vars: { mood: 30 } }, expect: { actions: [] } },
    ],
    solution: 'int main(void) {\n  if (mood < 0) play();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (mood <= 0) play();\n  return 0;\n}',
  },
  {
    id: 'cw-if-04',
    order: 4,
    kind: 'observe',
    title: '体力分三档',
    skills: ['else if 链', '排他', '边界'],
    brief:
      '观察记录：体力 60 以上训练；30 到 59 陪玩；30 以下睡觉。三个动作只会发生一个。',
    scenario: 'energy 只读。',
    starter: SHELL,
    reward: { coins: 24, xp: 32 },
    cases: [
      { name: '精神好', public: true, inputs: { vars: { energy: 80 } }, expect: { actions: ['train()'] } },
      { name: '一般', public: true, inputs: { vars: { energy: 45 } }, expect: { actions: ['play()'] } },
      { name: '累坏了', public: true, inputs: { vars: { energy: 10 } }, expect: { actions: ['sleep()'] } },
      { name: '刚好 60', inputs: { vars: { energy: 60 } }, expect: { actions: ['train()'] } },
      { name: '刚好 30', inputs: { vars: { energy: 30 } }, expect: { actions: ['play()'] } },
      { name: '差一点 30', inputs: { vars: { energy: 29 } }, expect: { actions: ['sleep()'] } },
    ],
    solution:
      'int main(void) {\n  if (energy >= 60) train();\n  else if (energy >= 30) play();\n  else sleep();\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (energy > 60) train();\n  else if (energy > 30) play();\n  else sleep();\n  return 0;\n}',
  },
  {
    id: 'cw-if-05',
    order: 5,
    kind: 'observe',
    title: '陪过就不重复陪',
    skills: ['&& 短路', '场景动作序列', '两个条件'],
    brief:
      '观察记录：心情低于 5 才陪玩，但这一轮已经陪过的（played 是 1）就不要再陪。已发生的动作会作为场景动作序列给到你。',
    scenario: 'mood、played 只读；inputs.actions 是本轮已发生的动作。',
    starter: SHELL,
    reward: { coins: 26, xp: 34 },
    cases: [
      {
        name: '没陪过且心情差',
        public: true,
        inputs: { vars: { played: 0, mood: 1 } },
        expect: { actions: ['play()'] },
      },
      {
        name: '已经陪过',
        public: true,
        inputs: { vars: { played: 1, mood: 1 }, actions: ['play'] },
        expect: { actions: [] },
      },
      {
        name: '心情好',
        inputs: { vars: { played: 0, mood: 9 } },
        expect: { actions: [] },
      },
      {
        name: '陪过且心情好',
        inputs: { vars: { played: 1, mood: 9 }, actions: ['play', 'feed'] },
        expect: { actions: [] },
      },
    ],
    solution: 'int main(void) {\n  if (played == 0 && mood < 5) play();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (mood < 5) play();\n  return 0;\n}',
  },
  {
    id: 'cw-if-06',
    order: 6,
    kind: 'predict',
    title: '先算再预测输出',
    skills: ['算术优先级', '预测输出', 'printf'],
    brief: '程序先把 food 翻倍，再按 a 是否大于 6 输出 go 或 stay。把两个 ??? 换成真正会打印的文字。',
    scenario: 'food 只读。a 是本地 int。',
    starter:
      'int a = food * 2;\nif (a > 6) printf("???");\nelse printf("???");',
    reward: { coins: 24, xp: 34 },
    cases: [
      { name: 'food 4', public: true, inputs: { vars: { food: 4 } }, expect: { output: 'go' } },
      { name: 'food 3（a 刚好 6）', public: true, inputs: { vars: { food: 3 } }, expect: { output: 'stay' } },
      { name: 'food 8', inputs: { vars: { food: 8 } }, expect: { output: 'go' } },
      { name: 'food 0', inputs: { vars: { food: 0 } }, expect: { output: 'stay' } },
    ],
    solution: 'int a = food * 2;\nif (a > 6) printf("go");\nelse printf("stay");',
    anti: 'int a = food * 2;\nif (a >= 6) printf("go");\nelse printf("stay");',
  },
  {
    id: 'cw-if-07',
    order: 7,
    kind: 'predict',
    title: '== 才是比较',
    skills: ['== 与 =', '预测输出'],
    brief: '程序判断 mood 是否刚好等于 0：等于 0 输出 flat，否则输出 up。把 ??? 填成对应文字。',
    scenario: 'mood 只读。',
    starter: 'if (mood == 0) printf("???");\nelse printf("???");',
    reward: { coins: 24, xp: 34 },
    cases: [
      { name: 'mood 0', public: true, inputs: { vars: { mood: 0 } }, expect: { output: 'flat' } },
      { name: 'mood 1', public: true, inputs: { vars: { mood: 1 } }, expect: { output: 'up' } },
      { name: 'mood -1', inputs: { vars: { mood: -1 } }, expect: { output: 'up' } },
      { name: 'mood 100', inputs: { vars: { mood: 100 } }, expect: { output: 'up' } },
    ],
    solution: 'if (mood == 0) printf("flat");\nelse printf("up");',
    anti: 'if (mood >= 0) printf("flat");\nelse printf("up");',
  },
  {
    id: 'cw-if-08',
    order: 8,
    kind: 'predict',
    title: '嵌套里的三种输出',
    skills: ['嵌套 if', '预测输出'],
    brief:
      '先看外层：food 大于 0 才进内层。内层 mood 大于 0 输出 happy，否则 need；外层不满足输出 hungry。',
    scenario: 'food、mood 只读。',
    starter:
      'if (food > 0) {\n  if (mood > 0) printf("???");\n  else printf("???");\n} else printf("???");',
    reward: { coins: 26, xp: 36 },
    cases: [
      { name: '有食物心情好', public: true, inputs: { vars: { food: 2, mood: 3 } }, expect: { output: 'happy' } },
      { name: '有食物心情差', public: true, inputs: { vars: { food: 2, mood: -1 } }, expect: { output: 'need' } },
      { name: '没食物', public: true, inputs: { vars: { food: 0, mood: 5 } }, expect: { output: 'hungry' } },
      { name: 'mood 刚好 0', inputs: { vars: { food: 1, mood: 0 } }, expect: { output: 'need' } },
      { name: 'food 是负数', inputs: { vars: { food: -1, mood: 9 } }, expect: { output: 'hungry' } },
    ],
    solution:
      'if (food > 0) {\n  if (mood > 0) printf("happy");\n  else printf("need");\n} else printf("hungry");',
    anti:
      'if (food >= 0) {\n  if (mood > 0) printf("happy");\n  else printf("need");\n} else printf("hungry");',
  },
  {
    id: 'cw-if-09',
    order: 9,
    kind: 'edit',
    title: '改一个符号：3 也要吃',
    skills: ['边界', '改值'],
    brief: '下面这条规则漏掉了饱食度刚好等于 3 的情况，只改一个比较符号让它符合观察记录。',
    scenario: 'food 只读。',
    starter: 'int main(void) {\n  if (food < 3) feed();\n  return 0;\n}',
    reward: { coins: 24, xp: 34 },
    cases: [
      { name: '刚好 3', public: true, inputs: { vars: { food: 3 } }, expect: { actions: ['feed()'] } },
      { name: '比 3 小', public: true, inputs: { vars: { food: 1 } }, expect: { actions: ['feed()'] } },
      { name: '比 3 大', inputs: { vars: { food: 4 } }, expect: { actions: [] } },
      { name: '很饱', inputs: { vars: { food: 50 } }, expect: { actions: [] } },
    ],
    solution: 'int main(void) {\n  if (food <= 3) feed();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (food < 3) feed();\n  return 0;\n}',
  },
  {
    id: 'cw-if-10',
    order: 10,
    kind: 'edit',
    title: '改一个符号：20 体力就能训练',
    skills: ['边界', '> 与 >='],
    brief: '规则要求体力达到 20 就可以训练，现在 20 被漏掉了。只改一个比较符号。',
    scenario: 'energy 只读。',
    starter: 'int main(void) {\n  if (energy > 20) train();\n  return 0;\n}',
    reward: { coins: 24, xp: 34 },
    cases: [
      { name: '刚好 20', public: true, inputs: { vars: { energy: 20 } }, expect: { actions: ['train()'] } },
      { name: '体力足', public: true, inputs: { vars: { energy: 25 } }, expect: { actions: ['train()'] } },
      { name: '差一点', inputs: { vars: { energy: 19 } }, expect: { actions: [] } },
      { name: '累瘫', inputs: { vars: { energy: 0 } }, expect: { actions: [] } },
    ],
    solution: 'int main(void) {\n  if (energy >= 20) train();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (energy > 20) train();\n  return 0;\n}',
  },
  {
    id: 'cw-if-11',
    order: 11,
    kind: 'edit',
    title: '把不该发生的动作关进 else',
    skills: ['else 排他', '未选中分支不执行'],
    brief:
      '现在无论心情好坏都会 clean()，心情好的时候还多做一个 cheer()。观察记录要求：心情大于 5 只 cheer，否则只 clean。',
    scenario: 'mood 只读。',
    starter: 'int main(void) {\n  if (mood > 5) cheer();\n  clean();\n  return 0;\n}',
    reward: { coins: 26, xp: 36 },
    cases: [
      { name: '心情好', public: true, inputs: { vars: { mood: 9 } }, expect: { actions: ['cheer()'] } },
      { name: '心情差', public: true, inputs: { vars: { mood: 2 } }, expect: { actions: ['clean()'] } },
      { name: '刚好 5', inputs: { vars: { mood: 5 } }, expect: { actions: ['clean()'] } },
      { name: '心情很差', inputs: { vars: { mood: -4 } }, expect: { actions: ['clean()'] } },
    ],
    solution: 'int main(void) {\n  if (mood > 5) cheer();\n  else clean();\n  return 0;\n}',
    anti: 'int main(void) {\n  if (mood > 5) cheer();\n  clean();\n  return 0;\n}',
  },
  {
    id: 'cw-if-12',
    order: 12,
    kind: 'edit',
    title: '变量出了花括号就没了',
    skills: ['块作用域', '声明位置'],
    brief:
      'bonus 声明在 if 的花括号里，出了块就找不到它，程序直接报错。把声明放到合适位置，让所有情况都能打印 food + 1。',
    scenario: 'food 只读；bonus 必须是你自己声明的 int。',
    starter:
      'if (food > 2) {\n  int bonus = 1;\n}\nbonus = bonus + food;\nprintf("%d", bonus);',
    reward: { coins: 28, xp: 38 },
    cases: [
      { name: 'food 5', public: true, inputs: { vars: { food: 5 } }, expect: { output: '6' } },
      { name: 'food 2', public: true, inputs: { vars: { food: 2 } }, expect: { output: '3' } },
      { name: 'food 0', inputs: { vars: { food: 0 } }, expect: { output: '1' } },
      { name: 'food -3', inputs: { vars: { food: -3 } }, expect: { output: '-2' } },
    ],
    solution: 'int bonus = 1;\nif (food > 2) {\n  bonus = 1;\n}\nbonus = bonus + food;\nprintf("%d", bonus);',
    anti:
      'if (food > 2) {\n  int bonus = 1;\n}\nbonus = bonus + food;\nprintf("%d", bonus);',
  },
  {
    id: 'cw-if-13',
    order: 13,
    kind: 'blank',
    title: '填条件：累或者心情差',
    skills: ['|| 或', '两个条件'],
    brief: '观察记录：体力低于 20，或者心情是负数，就要睡觉。把 <填条件> 换成一个条件表达式。',
    scenario: 'energy、mood 只读。',
    starter: 'if (<填条件>) sleep();',
    reward: { coins: 26, xp: 36 },
    cases: [
      { name: '体力低', public: true, inputs: { vars: { energy: 10, mood: 50 } }, expect: { actions: ['sleep()'] } },
      { name: '心情差', public: true, inputs: { vars: { energy: 80, mood: -3 } }, expect: { actions: ['sleep()'] } },
      { name: '两项都好', public: true, inputs: { vars: { energy: 80, mood: 50 } }, expect: { actions: [] } },
      { name: '刚好 20 且心情 0', inputs: { vars: { energy: 20, mood: 0 } }, expect: { actions: [] } },
      { name: '19 且心情 0', inputs: { vars: { energy: 19, mood: 0 } }, expect: { actions: ['sleep()'] } },
    ],
    solution: 'if (energy < 20 || mood < 0) sleep();',
    anti: 'if (energy < 20 && mood < 0) sleep();',
  },
  {
    id: 'cw-if-14',
    order: 14,
    kind: 'blank',
    title: '填条件：两个都够才走',
    skills: ['&& 与', '边界', '带参数动作'],
    brief: '观察记录：饱食度大于 3 并且体力大于 30 才走 3 步（walk(3)），否则不动。',
    scenario: 'food、energy 只读；walk(n) 的 n 是步数。',
    starter: 'if (<填条件>) walk(3);',
    reward: { coins: 26, xp: 36 },
    cases: [
      { name: '都够', public: true, inputs: { vars: { food: 5, energy: 40 } }, expect: { actions: ['walk(3)'] } },
      { name: '体力刚好 30', public: true, inputs: { vars: { food: 5, energy: 30 } }, expect: { actions: [] } },
      { name: '饱食度刚好 3', inputs: { vars: { food: 3, energy: 40 } }, expect: { actions: [] } },
      { name: '都刚好超一点', inputs: { vars: { food: 4, energy: 31 } }, expect: { actions: ['walk(3)'] } },
      { name: '都很高', inputs: { vars: { food: 100, energy: 100 } }, expect: { actions: ['walk(3)'] } },
    ],
    solution: 'if (food > 3 && energy > 30) walk(3);',
    anti: 'if (food > 3 || energy > 30) walk(3);',
  },
  {
    id: 'cw-if-15',
    order: 15,
    kind: 'blank',
    title: '填空分支里的输出',
    skills: ['printf %d', '填分支内容', 'else'],
    brief:
      'food 刚好等于 0 时要输出 no food；否则输出 food 减 1 的结果（用 %d）。把 ??? 换掉。',
    scenario: 'food 只读。',
    starter: 'if (food == 0) printf("???");\nelse printf("%d", food - 1);',
    reward: { coins: 26, xp: 38 },
    cases: [
      { name: '没有食物', public: true, inputs: { vars: { food: 0 } }, expect: { output: 'no food' } },
      { name: '5 份', public: true, inputs: { vars: { food: 5 } }, expect: { output: '4' } },
      { name: '1 份', inputs: { vars: { food: 1 } }, expect: { output: '0' } },
      { name: '负数', inputs: { vars: { food: -2 } }, expect: { output: '-3' } },
    ],
    solution: 'if (food == 0) printf("no food");\nelse printf("%d", food - 1);',
    anti: 'if (food == 0) printf("no food");\nelse printf("%d", food);',
  },
  {
    id: 'cw-if-16',
    order: 16,
    kind: 'blank',
    title: '填嵌套里的条件',
    skills: ['嵌套 if', 'else 排他', '边界'],
    brief: '有食物（food 大于 2）时才进内层：体力足够就训练，否则陪玩。把内层的 <填条件> 补上，让 20 体力算不够、21 算够。',
    scenario: 'food、energy 只读。',
    starter:
      'if (food > 2) {\n  if (<填条件>) train();\n  else play();\n}',
    reward: { coins: 28, xp: 40 },
    cases: [
      { name: '有食物体力足', public: true, inputs: { vars: { food: 5, energy: 60 } }, expect: { actions: ['train()'] } },
      { name: '有食物体力差', public: true, inputs: { vars: { food: 5, energy: 10 } }, expect: { actions: ['play()'] } },
      { name: '没食物', public: true, inputs: { vars: { food: 1, energy: 90 } }, expect: { actions: [] } },
      { name: '体力刚好 21', inputs: { vars: { food: 3, energy: 21 } }, expect: { actions: ['train()'] } },
      { name: '体力刚好 20', inputs: { vars: { food: 3, energy: 20 } }, expect: { actions: ['play()'] } },
    ],
    solution: 'if (food > 2) {\n  if (energy >= 21) train();\n  else play();\n}',
    anti: 'if (food > 2) {\n  if (energy >= 20) train();\n  else play();\n}',
  },
  {
    id: 'cw-if-17',
    order: 17,
    kind: 'compose',
    title: '把四块拼成一条规则',
    skills: ['声明在前', 'if 块', '顺序'],
    brief:
      '下面四块被排乱了，把它们按正确顺序拼成完整程序（四块都要用到，内容不要改）。饱食度小于 need 就喂。',
    scenario: 'food 只读；need 是你声明的 int，等于 3。',
    starter:
      '// A: if (food < need) {\n// B: int need = 3;\n// C: feed();\n// D: }\n\n在这里按顺序写下来',
    pieces: ['int need = 3;', 'if (food < need) {', 'feed();', '}'],
    reward: { coins: 28, xp: 40 },
    cases: [
      { name: '饥饿', public: true, inputs: { vars: { food: 1 } }, expect: { actions: ['feed()'] } },
      { name: '刚好 need', public: true, inputs: { vars: { food: 3 } }, expect: { actions: [] } },
      { name: '差一点', inputs: { vars: { food: 2 } }, expect: { actions: ['feed()'] } },
      { name: '很饱', inputs: { vars: { food: 9 } }, expect: { actions: [] } },
    ],
    solution: 'int need = 3;\nif (food < need) {\n  feed();\n}',
    anti: 'if (food < need) {\n  feed();\n}\nint need = 3;',
  },
  {
    id: 'cw-if-18',
    order: 18,
    kind: 'compose',
    title: '拼一条 else if 链',
    skills: ['else if 链', '排他'],
    brief: '把三块拼成一条完整的 else if 链（三块都要用到，内容不要改）：60 以上 cheer，30 以上 play，否则 clean。',
    scenario: 'mood 只读。',
    starter:
      '// A: else if (mood >= 30) play();\n// B: if (mood >= 60) cheer();\n// C: else clean();\n\n在这里按顺序写下来',
    pieces: ['if (mood >= 60) cheer();', 'else if (mood >= 30) play();', 'else clean();'],
    reward: { coins: 30, xp: 42 },
    cases: [
      { name: '心情很好', public: true, inputs: { vars: { mood: 80 } }, expect: { actions: ['cheer()'] } },
      { name: '心情一般', public: true, inputs: { vars: { mood: 45 } }, expect: { actions: ['play()'] } },
      { name: '心情差', public: true, inputs: { vars: { mood: 5 } }, expect: { actions: ['clean()'] } },
      { name: '刚好 60', inputs: { vars: { mood: 60 } }, expect: { actions: ['cheer()'] } },
      { name: '刚好 30', inputs: { vars: { mood: 30 } }, expect: { actions: ['play()'] } },
      { name: '差一点 30', inputs: { vars: { mood: 29 } }, expect: { actions: ['clean()'] } },
    ],
    solution: 'if (mood >= 60) cheer();\nelse if (mood >= 30) play();\nelse clean();',
    anti: 'else if (mood >= 30) play();\nif (mood >= 60) cheer();\nelse clean();',
  },
  {
    id: 'cw-if-19',
    order: 19,
    kind: 'free',
    title: '自己写三档安排',
    skills: ['else if 链', '&& 与', '边界'],
    brief:
      '自己写完整程序：体力大于等于 50 且饱食度大于等于 30 就训练；否则体力大于等于 20 就陪玩；否则睡觉。',
    scenario: 'energy、hunger 只读（hunger 是饱食度）。',
    starter: SHELL,
    reward: { coins: 32, xp: 44 },
    cases: [
      { name: '能训练', public: true, inputs: { vars: { energy: 80, hunger: 60 } }, expect: { actions: ['train()'] } },
      { name: '只能陪玩', public: true, inputs: { vars: { energy: 40, hunger: 60 } }, expect: { actions: ['play()'] } },
      { name: '只能睡', public: true, inputs: { vars: { energy: 10, hunger: 60 } }, expect: { actions: ['sleep()'] } },
      { name: '体力够但饿', inputs: { vars: { energy: 50, hunger: 29 } }, expect: { actions: ['play()'] } },
      { name: '刚好 20 体力', inputs: { vars: { energy: 20, hunger: 0 } }, expect: { actions: ['play()'] } },
      { name: '差一点 20', inputs: { vars: { energy: 19, hunger: 90 } }, expect: { actions: ['sleep()'] } },
    ],
    solution:
      'int main(void) {\n  if (energy >= 50 && hunger >= 30) train();\n  else if (energy >= 20) play();\n  else sleep();\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (energy >= 50) train();\n  else if (energy >= 20) play();\n  else sleep();\n  return 0;\n}',
  },
  {
    id: 'cw-if-20',
    order: 20,
    kind: 'free',
    title: '自己写嵌套加排他',
    skills: ['嵌套 if', 'else 排他', '带参数动作'],
    brief:
      '自己写完整程序：先看有没有食物（food 大于 0）。有食物时：心情大于 0 就 cheer，否则 play；没有食物时走 -1 步（walk(-1)，表示退一步找食物）。',
    scenario: 'food、mood 只读。',
    starter: SHELL,
    reward: { coins: 32, xp: 46 },
    cases: [
      { name: '有食物心情好', public: true, inputs: { vars: { food: 3, mood: 4 } }, expect: { actions: ['cheer()'] } },
      { name: '有食物心情差', public: true, inputs: { vars: { food: 3, mood: -2 } }, expect: { actions: ['play()'] } },
      { name: '没食物', public: true, inputs: { vars: { food: 0, mood: 9 } }, expect: { actions: ['walk(-1)'] } },
      { name: '心情刚好 0', inputs: { vars: { food: 1, mood: 0 } }, expect: { actions: ['play()'] } },
      { name: '食物是负数', inputs: { vars: { food: -1, mood: 0 } }, expect: { actions: ['walk(-1)'] } },
    ],
    solution:
      'int main(void) {\n  if (food > 0) {\n    if (mood > 0) cheer();\n    else play();\n  } else walk(-1);\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (food > 0) {\n    if (mood >= 0) cheer();\n    else play();\n  } else walk(-1);\n  return 0;\n}',
  },
  {
    id: 'cw-if-21',
    order: 21,
    kind: 'free',
    title: '别让除 0 炸掉',
    skills: ['&& 短路', '除 0', '整数除法'],
    brief:
      '自己写完整程序：每组人数 group 不为 0，并且 total / group 大于等于 3 就 cheer()，否则 clean()。group 是 0 时不能报错，按"否则"处理。',
    scenario: 'total、group 只读。',
    starter: SHELL,
    reward: { coins: 34, xp: 48 },
    cases: [
      { name: 'group 是 0', public: true, inputs: { vars: { total: 5, group: 0 } }, expect: { actions: ['clean()'] } },
      { name: '每人 3 个', public: true, inputs: { vars: { total: 9, group: 3 } }, expect: { actions: ['cheer()'] } },
      { name: '每人不够 3', public: true, inputs: { vars: { total: 5, group: 2 } }, expect: { actions: ['clean()'] } },
      { name: '刚好整除', inputs: { vars: { total: 8, group: 2 } }, expect: { actions: ['cheer()'] } },
      { name: '都是 0', inputs: { vars: { total: 0, group: 0 } }, expect: { actions: ['clean()'] } },
      { name: '每人 1 个', inputs: { vars: { total: 2, group: 2 } }, expect: { actions: ['clean()'] } },
    ],
    solution:
      'int main(void) {\n  if (group != 0 && total / group >= 3) cheer();\n  else clean();\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (total / group >= 3) cheer();\n  else clean();\n  return 0;\n}',
  },
  {
    id: 'cw-if-22',
    order: 22,
    kind: 'free',
    title: '别改场景变量，自己存',
    skills: ['只读场景变量', '块作用域', '变量快照'],
    brief:
      '场景变量 food 只读，不能赋值。自己声明 int left = food - 1; 然后：left 大于 0 就 feed()，否则 clean()。两种情况都要能跑到结束。',
    scenario: 'food 只读；left 必须是你声明的 int，最后要还看得见（写在 if 外面）。',
    starter: SHELL,
    reward: { coins: 34, xp: 50 },
    cases: [
      {
        name: '剩两份',
        public: true,
        inputs: { vars: { food: 3 } },
        expect: { actions: ['feed()'], vars: { left: 2, food: 3 } },
      },
      {
        name: '只剩一份',
        public: true,
        inputs: { vars: { food: 1 } },
        expect: { actions: ['clean()'], vars: { left: 0 } },
      },
      {
        name: '没有剩',
        inputs: { vars: { food: 0 } },
        expect: { actions: ['clean()'], vars: { left: -1 } },
      },
    ],
    solution:
      'int main(void) {\n  int left = food - 1;\n  if (left > 0) feed();\n  else clean();\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (food > 1) feed();\n  else clean();\n  food = food - 1;\n  return 0;\n}',
  },
  {
    id: 'cw-if-23',
    order: 23,
    kind: 'free',
    title: '能不能进化',
    skills: ['嵌套与 &&', 'else if 链', '边界'],
    brief:
      '自己写完整程序：等级 level 大于等于 8 且金币 coins 大于等于 150 时 cheer()（可以进化）；否则 level 大于等于 4 就 train()；再否则走 1 步 walk(1)。',
    scenario: 'level、coins 只读。',
    starter: SHELL,
    reward: { coins: 36, xp: 52 },
    cases: [
      { name: '够条件', public: true, inputs: { vars: { level: 9, coins: 200 } }, expect: { actions: ['cheer()'] } },
      { name: '还在练', public: true, inputs: { vars: { level: 5, coins: 10 } }, expect: { actions: ['train()'] } },
      { name: '等级太低', public: true, inputs: { vars: { level: 2, coins: 500 } }, expect: { actions: ['walk(1)'] } },
      { name: '金币差一点', inputs: { vars: { level: 8, coins: 149 } }, expect: { actions: ['train()'] } },
      { name: '刚好都够', inputs: { vars: { level: 8, coins: 150 } }, expect: { actions: ['cheer()'] } },
      { name: '刚好 level 4', inputs: { vars: { level: 4, coins: 0 } }, expect: { actions: ['train()'] } },
      { name: '差一点 level 4', inputs: { vars: { level: 3, coins: 999 } }, expect: { actions: ['walk(1)'] } },
    ],
    solution:
      'int main(void) {\n  if (level >= 8 && coins >= 150) cheer();\n  else if (level >= 4) train();\n  else walk(1);\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (level >= 8) cheer();\n  else if (level >= 4) train();\n  else walk(1);\n  return 0;\n}',
  },
  {
    id: 'cw-if-24',
    order: 24,
    kind: 'free',
    title: '动作和输出必须配套',
    skills: ['else 排他', 'printf', '未选中分支不执行'],
    brief:
      '自己写完整程序：心情小于 20 时 play() 并输出 play；否则 cheer() 并输出 cheer。没选中的那一支既不能做动作也不能输出。',
    scenario: 'mood 只读。',
    starter: SHELL,
    reward: { coins: 36, xp: 54 },
    cases: [
      { name: '需要陪', public: true, inputs: { vars: { mood: 5 } }, expect: { actions: ['play()'], output: 'play' } },
      { name: '状态好', public: true, inputs: { vars: { mood: 20 } }, expect: { actions: ['cheer()'], output: 'cheer' } },
      { name: '差一点 20', inputs: { vars: { mood: 19 } }, expect: { actions: ['play()'], output: 'play' } },
      { name: '心情很高', inputs: { vars: { mood: 1000 } }, expect: { actions: ['cheer()'], output: 'cheer' } },
    ],
    solution:
      'int main(void) {\n  if (mood < 20) {\n    play();\n    printf("play");\n  } else {\n    cheer();\n    printf("cheer");\n  }\n  return 0;\n}',
    anti:
      'int main(void) {\n  if (mood < 20) {\n    play();\n    printf("play");\n  } else {\n    printf("cheer");\n  }\n  return 0;\n}',
  },
].map((t) => ({ ...t, topic: TASK_TOPIC, language: 'codeworld-c-subset/1' }));

export const TASK_BY_ID = new Map(TASKS.map((t) => [t.id, t]));
export const TASK_COUNT = TASKS.length;

/** 学生看到的任务（不含 solution / anti / 隐藏用例的期望）。 */
export function publicTask(task, { classroomMode = false, maxOrder = 0 } = {}) {
  const locked = classroomMode && maxOrder > 0 && task.order > maxOrder;
  return {
    id: task.id,
    order: task.order,
    kind: task.kind,
    topic: task.topic,
    title: task.title,
    skills: task.skills,
    brief: task.brief,
    scenario: task.scenario,
    starter: task.starter,
    pieces: task.pieces ?? [],
    reward: task.reward,
    locked,
    cases: task.cases
      .filter((c) => c.public)
      .map((c) => ({ name: c.name, inputs: c.inputs, expect: c.expect })),
  };
}

/** 任务表自检（表结构错误要立刻发现，不能等到判题时）。 */
export function validateTaskTable() {
  const problems = [];
  const ids = new Set();
  const orders = new Set();
  const KINDS = new Set(['observe', 'predict', 'edit', 'blank', 'compose', 'free']);
  for (const t of TASKS) {
    if (!/^cw-if-\d{2}$/.test(t.id)) problems.push(`${t.id}: 任务ID 不是官方格式 cw-if-NN`);
    if (ids.has(t.id)) problems.push(`${t.id}: 任务ID 重复`);
    ids.add(t.id);
    if (orders.has(t.order)) problems.push(`${t.id}: order ${t.order} 重复`);
    orders.add(t.order);
    if (!KINDS.has(t.kind)) problems.push(`${t.id}: kind ${t.kind} 未知`);
    if (!t.title || !t.brief || !t.scenario || !t.starter)
      problems.push(`${t.id}: 缺 title/brief/scenario/starter`);
    if (!t.reward || !Number.isInteger(t.reward.coins) || !Number.isInteger(t.reward.xp))
      problems.push(`${t.id}: 奖励必须是整数金币与经验`);
    if (!Array.isArray(t.cases) || t.cases.length < 3)
      problems.push(`${t.id}: 至少 3 个正式用例`);
    if (!t.cases.some((c) => c.public)) problems.push(`${t.id}: 没有公开用例`);
    if (!t.cases.some((c) => !c.public)) problems.push(`${t.id}: 没有隐藏用例（防背答案）`);
    const names = new Set();
    for (const c of t.cases) {
      if (names.has(c.name)) problems.push(`${t.id}: 用例名 ${c.name} 重复`);
      names.add(c.name);
      if (!c.inputs?.vars || !Object.values(c.inputs.vars).every((v) => Number.isInteger(v)))
        problems.push(`${t.id}/${c.name}: 场景变量必须是整数`);
      const e = c.expect ?? {};
      if (
        e.actions === undefined &&
        e.output === undefined &&
        e.vars === undefined &&
        e.status === undefined
      )
        problems.push(`${t.id}/${c.name}: 期望里至少要断言 actions/output/vars/status`);
    }
    if (!t.solution || !t.anti) problems.push(`${t.id}: 缺 solution/anti`);
  }
  for (let i = 1; i <= TASKS.length; i++)
    if (!orders.has(i)) problems.push(`order ${i} 缺失（任务序号必须连续）`);
  return problems;
}
