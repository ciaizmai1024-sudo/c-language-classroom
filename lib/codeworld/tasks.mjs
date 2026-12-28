// CodeWorld 正式任务表（服务端持有，学生只提交「官方任务ID + 代码」）。
// 判题输入与期望都在这张表里：学生不传测试输入、不传成绩、不传奖励。
// 语言子集与事件语义见 docs/codeworld-language.md；接口见 docs/codeworld-backend.md。
// 注：保留 TASK_SET_VERSION='cw-if-v1' 以免已上线班级 1~24 课的进度被标成待重做；
// 本次仅完善题目说明并追加 25~30 课 switch/case 任务，原有 1~24 课用例与判分标准不变。

export const TASK_SET_VERSION = 'cw-if-v1';
export const TASK_TOPIC = 'if语句';
export const SWITCH_TOPIC = 'switch多分支选择结构';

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
const SWITCH_SHELL = 'int main(void) {\n  // 在这里写 switch / case 判断\n  return 0;\n}';

export const TASKS = [
  {
    id: 'cw-if-01',
    order: 1,
    kind: 'observe',
    topic: TASK_TOPIC,
    title: '饿了才吃饭',
    skills: ['if 单分支', '只读场景变量'],
    brief:
      '你在照顾一只宠物。游戏用整数 food 表示它现在的饱食度，数字越小越饿。请写一个 if：当 food 小于 3（不包含 3）时，调用 feed(); 喂它一次；当 food 等于 3 或大于 3 时，什么也不做。',
    scenario:
      '【变量】food 由游戏直接给出（只读，不用声明也不要给它赋值）。【知识点复习】单分支 if (条件) 语句; 条件成立才执行，不成立直接跳过；feed(); 是游戏提供的动作，括号里不填东西，末尾必须写分号。main 上方的 void feed(void); 只是声明“有这个函数”，本身不会喂食。【自测提示】依次点“有点饿（food = 2）”和“刚到边界（food = 3）”预览，看哪一次执行了 feed();。',
    starter:
      '// 游戏提供的喂食函数：这里只声明，不会喂食。\nvoid feed(void);\n\nint main(void) {\n  // 在这里写 if：够饿时调用 feed();\n  return 0;\n}',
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
    topic: TASK_TOPIC,
    title: '边界值 3 也要吃',
    skills: ['边界', '< 与 <='],
    brief:
      '这次改规则了：饱食度 food 小于或等于 3（包含 3 本身，负数也算）时，调用 feed(); 喂食；food 大于 3 时，什么也不做。',
    scenario:
      '【变量】food 为只读整数，直接拿来比较。【知识点复习】比较运算符里，< 表示“严格小于”（不含边界），<= 表示“小于或等于”（含边界）。对比上一课，看看多出的一个 = 改变了哪一格用例。【自测提示】重点预览“刚好 3”和“比 3 小”。',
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
    topic: TASK_TOPIC,
    title: '心情不好才陪它玩',
    skills: ['if 单分支', '边界', '负数比较'],
    brief:
      '宠物心情用整数 mood 表示（可能是负数，数字越小越不开心）。只有当 mood 是负数（小于 0，不包含 0）时，调用 play(); 陪它玩；mood 等于 0 或正数时，什么也不做。',
    scenario:
      '【变量】mood 为只读整数。【知识点复习】在 C 语言里判断“是不是负数”要写 mood < 0，而不是 mood <= 0；0 既不是正数也不是负数。【自测提示】对比预览“心情差（mood = -1）”和“刚好 0”。',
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
    topic: TASK_TOPIC,
    title: '体力分三档',
    skills: ['else if 链', '排他', '边界'],
    brief:
      '根据体力 energy 安排一个活动（三选一，只会执行一个）：① energy 大于或等于 60 → train(); 训练；② energy 在 30 到 59 之间（含 30 和 59）→ play(); 陪玩；③ energy 小于 30（不含 30）→ sleep(); 睡觉。',
    scenario:
      '【变量】energy 为只读整数。【知识点复习】if / else if / else 从上往下逐条判断，一旦某一条成立，后面的分支全部跳过（不会同时做两个动作）。先判大范围 >= 60，再判 >= 30，最后用 else 兜底。【自测提示】注意边界 60 和 30 分别落哪一档，先预览三个公开用例。',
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
    topic: TASK_TOPIC,
    title: '陪过就不重复陪',
    skills: ['&& 短路', '场景动作序列', '两个条件'],
    brief:
      '必须同时满足两个条件才调用 play();：① played 等于 0（这一轮还没陪过）；② mood 小于 5（心情不够好）。如果已经陪过（played 为 1）或心情已经够好（mood >= 5），就什么也不做。',
    scenario:
      '【变量】played 和 mood 均为只读整数（played 取 0 表示没陪过，取 1 表示已经陪过）。【知识点复习】逻辑与 && 表示“并且”，只有左右两边都为真，整体才为真；判断是否相等要用两个等号 ==。另外如果左边 played == 0 为假，右边不会再计算（短路求值）。【自测提示】预览“没陪过且心情差”和“已经陪过”。',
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
    topic: TASK_TOPIC,
    title: '先算再预测输出',
    skills: ['算术优先级', '预测输出', 'printf'],
    brief:
      '先读懂下面的代码，不要改条件和 printf 的结构，只把两处 ??? 换成程序真正应该打印的单词：当 a 大于 6 时打印 go，否则打印 stay。',
    scenario:
      '【变量】food 为只读整数，a 是代码里新算出的整数（food * 2）。【知识点复习】先算赋值号右边的表达式 food * 2 存进 a，再用 a 跟 6 比较。特别留意：food = 3 时 a 刚好等于 6，“6 > 6”是假，所以会走 else！',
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
    topic: TASK_TOPIC,
    title: '== 才是比较',
    skills: ['== 与 =', '预测输出'],
    brief:
      '读懂代码，只把两处 ??? 换成正确的输出单词：当 mood 刚好等于 0 时打印 flat；只要 mood 不等于 0（不管是正数还是负数）就打印 up。',
    scenario:
      '【变量】mood 为只读整数。【知识点复习】C 语言高频易错点：一个等号 = 是“赋值”（把右边存进左边），两个等号 == 才是“判断相等”。这里写的是 if (mood == 0)，只有 mood 为 0 时才走第一行 printf。',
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
    topic: TASK_TOPIC,
    title: '嵌套里的三种输出',
    skills: ['嵌套 if', '预测输出'],
    brief:
      '读懂嵌套 if 的三条路径，把三处 ??? 换成对应单词：① food > 0 且 mood > 0 → happy；② food > 0 但 mood <= 0 → need；③ food <= 0（不管 mood 是多少）→ hungry。',
    scenario:
      '【变量】food、mood 均为只读整数。【知识点复习】嵌套 if 要由外往里看：先看外层 food > 0 是否成立，成立了才会看内层 mood > 0；外层不成立就直接跳到最外面的 else。缩进和 { } 可以帮你一眼看出每个 else 跟着哪个 if。',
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
    topic: TASK_TOPIC,
    title: '改一个符号：3 也要吃',
    skills: ['边界', '改值'],
    brief:
      '下面的程序有个边界 bug：饱食度 food 刚好等于 3 时，它漏掉了喂食！请只修改一个比较符号，让 food 小于或等于 3 时都调用 feed();，大于 3 时不喂。',
    scenario:
      '【变量】food 为只读整数。【知识点复习】这是做题和考试里最常见的“差一错误”（off-by-one）：题面说“3 也要吃”，条件就必须包含边界 3（把 < 改成 <=）。【自测提示】先原样预览“刚好 3”，看到没动作后再改。',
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
    topic: TASK_TOPIC,
    title: '改一个符号：20 体力就能训练',
    skills: ['边界', '> 与 >='],
    brief:
      '规则要求：体力 energy 达到 20（包含 20）就可以调用 train(); 训练，低于 20 不训练。现在代码把 20 漏掉了，请只改一个比较符号修好它。',
    scenario:
      '【变量】energy 为只读整数。【知识点复习】“达到/不少于/至少 20”对应数学里的 ≥，在 C 语言里写作 >=；> 表示“严格大于 20”（20 本身不算）。',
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
    topic: TASK_TOPIC,
    title: '把不该发生的动作关进 else',
    skills: ['else 排他', '未选中分支不执行'],
    brief:
      '现在的程序有 bug：clean(); 写在 if 外面，所以心情好时会先 cheer(); 再多做一次 clean();！请加上 else，让它二选一：mood 大于 5 时只执行 cheer();；否则只执行 clean();。',
    scenario:
      '【变量】mood 为只读整数。【知识点复习】没有 else 的语句属于顺序结构，不管上面的 if 成不成立都会继续执行。想让两段动作“互斥二选一”，一定要在第二句前面写上 else。',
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
    topic: TASK_TOPIC,
    title: '变量出了花括号就没了',
    skills: ['块作用域', '声明位置'],
    brief:
      '下面的代码会报错，因为 bonus 声明在 if 的 { } 里面，出了花括号后面的句子就找不到它了。请把 int bonus = 1; 移到 if 的外面（前面），保证不管 food 是多少，最后都打印出 food + 1。',
    scenario:
      '【变量】food 为只读整数；bonus 是你自己声明的 int 变量。【知识点复习】块作用域规则：在某个 { } 里面声明的局部变量，只能在这个花括号里面使用；一旦离开 }，这个变量就失效了。想在 if 后面继续用它，就要把声明挪到 if 之前。',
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
    topic: TASK_TOPIC,
    title: '填条件：累或者心情差',
    skills: ['|| 或', '两个条件'],
    brief:
      '把代码里的 <填条件> 换成 C 语言条件表达式：只要满足“体力 energy 小于 20”或者“心情 mood 小于 0”中的任意一条（或两条都满足），就调用 sleep(); 睡觉；否则不睡。',
    scenario:
      '【变量】energy、mood 均为只读整数。【知识点复习】逻辑或 || 表示“或者”，只要左右两边有一个为真，整体就为真；对比 &&（必须两边都真），这里写反就会导致只累或只心情差时不睡觉。',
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
    topic: TASK_TOPIC,
    title: '填条件：两个都够才走',
    skills: ['&& 与', '边界', '带参数动作'],
    brief:
      '把 <填条件> 换成条件表达式：必须同时满足“food 大于 3（不含 3）”并且“energy 大于 30（不含 30）”，才调用 walk(3); 散步 3 步；任意一项不够就不动。',
    scenario:
      '【变量】food、energy 均为只读整数。【知识点复习】“并且/同时满足”用逻辑与 &&；另外 walk(3) 是带 1 个整数参数的动作，括号里的 3 表示走 3 步，不用改它，只需要补齐 if 括号里的条件。',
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
    topic: TASK_TOPIC,
    title: '填空分支里的输出',
    skills: ['printf %d', '填分支内容', 'else'],
    brief:
      '把 ??? 换成正确的提示文字：当 food 刚好等于 0 时，输出 no food（注意中间有一个空格，全小写）；否则按第二行代码用 %d 输出 food - 1 的数值。',
    scenario:
      '【变量】food 为只读整数。【知识点复习】printf("no food") 直接打印双引号里的原文；printf("%d", food - 1) 里的 %d 是整数占位符，会被后面算式 food - 1 的结果替换掉（不用改第二行）。',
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
    topic: TASK_TOPIC,
    title: '填嵌套里的条件',
    skills: ['嵌套 if', 'else 排他', '边界'],
    brief:
      '外层已经写好了 food > 2。请补上内层的 <填条件>：有食物时，如果体力 energy 大于等于 21（也就是 20 算不够、21 算够），就调用 train();；否则调用 play();。',
    scenario:
      '【变量】food、energy 均为只读整数。【知识点复习】整数里“大于 20”和“大于等于 21”是等价的（energy > 20 或 energy >= 21 都行）。当外层 food > 2 不成立时，内层整段都会被跳过，不会执行任何动作。',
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
    topic: TASK_TOPIC,
    title: '把四块拼成一条规则',
    skills: ['声明在前', 'if 块', '顺序'],
    brief:
      '把注释里的 A、B、C、D 四句代码按正确执行顺序写下来（删掉“在这里按顺序写下来”这行文字，四句都要原样保留）：先定义整数 need = 3，再判断如果 food 小于 need，就调用 feed();。',
    scenario:
      '【变量】food 为只读整数；need 是你声明的局部变量。【知识点复习】C 语言里变量必须“先声明，后使用”！如果把 if (food < need) 写在 int need = 3; 前面，程序直接报变量未声明。别忘了用 { 和 } 配对包住 if 里的语句。',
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
    topic: TASK_TOPIC,
    title: '拼一条 else if 链',
    skills: ['else if 链', '排他'],
    brief:
      '把注释里的 A、B、C 三句按正确顺序写下来（删掉“在这里按顺序写下来”这行文字，三句都要原样保留），实现：mood >= 60 时 cheer();；30 <= mood < 60 时 play();；小于 30 时 clean();。',
    scenario:
      '【变量】mood 为只读整数。【知识点复习】多分支选择一定以 if 开头，中间写 else if，最后用 else 收尾。如果把 else if 放第一行会语法报错；如果先判 >= 30 再判 >= 60，高心情也会被第一个分支抢走！',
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
    topic: TASK_TOPIC,
    title: '自己写三档安排',
    skills: ['else if 链', '&& 与', '边界'],
    brief:
      '自己从头写出完整程序（三选一）：① 如果体力 energy >= 50 并且饱食度 hunger >= 30 → train();；② 否则，只要体力 energy >= 20 → play();；③ 再否则 → sleep();。',
    scenario:
      '【变量】energy（体力）、hunger（饱食度）均为只读整数。【知识点复习】综合运用 &&（并且）和 else if 互斥链：注意“体力够 50 但很饿（hunger = 29）”时第一条不成立，会顺着 else if 落到第二条去陪玩，而不是直接睡觉。',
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
    topic: TASK_TOPIC,
    title: '自己写嵌套加排他',
    skills: ['嵌套 if', 'else 排他', '带参数动作'],
    brief:
      '自己写出完整程序：先判断有没有食物（food > 0）。如果有食物：心情 mood > 0 时调用 cheer();，否则（mood <= 0）调用 play();。如果没有食物（food <= 0）：不管心情多少，调用 walk(-1);（退一步找食物）。',
    scenario:
      '【变量】food、mood 均为只读整数。【知识点复习】外层 if 后面建议用 { } 把内层 if / else 包住，这样最外面的 else 才不会误配给内层的 if（经典的“悬挂 else”问题！）。walk(-1) 里的负数表示往回走 1 步。',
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
    topic: TASK_TOPIC,
    title: '别让除 0 炸掉',
    skills: ['&& 短路', '除 0', '整数除法'],
    brief:
      '有 total 份零食要平均分给 group 只宠物。自己写程序：当 group 不为 0，并且每人至少分到 3 份（total / group >= 3）时，调用 cheer();；否则（包括 group 为 0 的情况）调用 clean();，不能因为除以 0 报错！',
    scenario:
      '【变量】total（总数）、group（份数）均为只读整数。【知识点复习】① && 有“短路保护”：必须把 group != 0 写在 && 的左边！这样 group 为 0 时左边已经是假，右边 total / group 根本不会执行，就不会除 0 崩溃；② 整数除法会直接舍弃小数部分（例如 5 / 2 得 2，不够 3）。',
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
    topic: TASK_TOPIC,
    title: '别改场景变量，自己存',
    skills: ['只读场景变量', '块作用域', '变量快照'],
    brief:
      '吃完这一份后还剩多少食物？请先在 if 外面自己声明一个变量 int left = food - 1;，然后判断：如果 left 大于 0 → 调用 feed();；否则 → 调用 clean();。不要试图修改 food 本身。',
    scenario:
      '【变量】food 为只读整数（判题时会检查程序结束时 food 没被改、并且你声明的 left 值等于 food - 1）。【知识点复习】① 当输入数据不能被破坏时，用自己的新变量存计算结果；② left 写在 main 的顶层作用域里，if 结束后仍然存在（如果写进 if 的 { } 里，结束就看不到了）。',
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
    topic: TASK_TOPIC,
    title: '能不能进化',
    skills: ['嵌套与 &&', 'else if 链', '边界'],
    brief:
      '判断宠物下一步干什么（三选一）：① 等级 level >= 8 且金币 coins >= 150 → 调用 cheer();（可以进化啦）；② 否则，只要 level >= 4 → 调用 train();（继续练）；③ 再否则 → 调用 walk(1);（出门攒经验）。',
    scenario:
      '【变量】level（等级）、coins（金币）均为只读整数。【知识点复习】用 && 把进化所需的两个条件绑在一起，缺一不可（比如 8 级但只有 149 金币，不能进第一档，会继续走 else if 落到 train()）。注意三个分支从严格到宽松排列。',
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
    topic: TASK_TOPIC,
    title: '动作和输出必须配套',
    skills: ['else 排他', 'printf', '未选中分支不执行'],
    brief:
      '当一个分支要做不止一件事（既做动作又打印文字）时，要用 { } 把它们括成一组！请实现：① mood 小于 20 → 执行 play(); 并且 printf("play");；② 否则（mood >= 20）→ 执行 cheer(); 并且 printf("cheer");。',
    scenario:
      '【变量】mood 为只读整数。【知识点复习】if / else 不加 { } 时只管紧跟的那一条语句，第二句会漏到分支外面变成每次都执行！另外注意动作和 printf 的文字必须严格对应，大小写全小写。',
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

  // ------------------------------------------------------------ switch / case（25~30）
  {
    id: 'cw-sw-01',
    order: 25,
    kind: 'observe',
    topic: SWITCH_TOPIC,
    title: '按指令编号选动作（switch 入门）',
    skills: ['switch / case', 'break 防贯穿', 'default'],
    requireKeywords: ['switch', 'case'],
    brief:
      '宠物接收到一个整数指令 cmd，请用 switch (cmd) 实现多分支选择：cmd 为 1 → feed(); 喂食；为 2 → play(); 陪玩；为 3 → sleep(); 睡觉；其他任何数字（default）→ clean(); 清洁。每个分支只能执行自己的那一个动作。',
    scenario:
      '【变量】cmd 为只读整数。【知识点复习】switch 适合拿“同一个整数变量”和“多个固定常量”做相等比较。每个 case 后面是冒号 :（不是分号！），每个分支末尾通常要写 break; 才能跳出 switch，不然会继续往下执行下一个分支。【自测提示】依次预览 cmd = 1、2 和 9，观察灰显的跳过分支。',
    starter:
      'int main(void) {\n  switch (cmd) {\n    case 1:\n      // 补上动作和 break;\n    case 2:\n      // 补上动作和 break;\n    case 3:\n      // 补上动作和 break;\n    default:\n      // 其他情况：清洁并 break;\n  }\n  return 0;\n}',
    reward: { coins: 26, xp: 36 },
    cases: [
      { name: '指令 1（喂食）', public: true, inputs: { vars: { cmd: 1 } }, expect: { actions: ['feed()'] } },
      { name: '指令 2（陪玩）', public: true, inputs: { vars: { cmd: 2 } }, expect: { actions: ['play()'] } },
      { name: '指令 3（睡觉）', inputs: { vars: { cmd: 3 } }, expect: { actions: ['sleep()'] } },
      { name: '其他指令 9', public: true, inputs: { vars: { cmd: 9 } }, expect: { actions: ['clean()'] } },
      { name: '其他指令 0', inputs: { vars: { cmd: 0 } }, expect: { actions: ['clean()'] } },
    ],
    solution:
      'int main(void) {\n  switch (cmd) {\n    case 1:\n      feed();\n      break;\n    case 2:\n      play();\n      break;\n    case 3:\n      sleep();\n      break;\n    default:\n      clean();\n      break;\n  }\n  return 0;\n}',
    anti:
      'int main(void) {\n  switch (cmd) {\n    case 1:\n      feed();\n      break;\n    case 2:\n      play();\n    case 3:\n      sleep();\n      break;\n    default:\n      clean();\n      break;\n  }\n  return 0;\n}',
  },
  {
    id: 'cw-sw-02',
    order: 26,
    kind: 'edit',
    topic: SWITCH_TOPIC,
    title: '补回漏写的 break（防止贯穿）',
    skills: ['switch / case', 'break 防贯穿', '改错'],
    requireKeywords: ['switch', 'case'],
    brief:
      '下面的 switch 漏写了 break;，导致 mode 为 1 时会一口气连做 feed()、play()、train() 三个动作！请补上合适的 break;，让 mode 为 1 只 feed();、为 2 只 play();、为 3 只 train();、其他只 wake();。',
    scenario:
      '【变量】mode 为只读整数。【知识点复习】这是 switch 最常考的“贯穿（fall-through）”陷阱：匹配到某个 case 后，如果没有遇到 break; 或 }，程序会直接掉进下面的 case 继续执行，而且不再判断下一个 case 的数字！【自测提示】先原样预览 mode = 1，看看发生了几个动作。',
    starter:
      'int main(void) {\n  switch (mode) {\n    case 1:\n      feed();\n    case 2:\n      play();\n    case 3:\n      train();\n    default:\n      wake();\n  }\n  return 0;\n}',
    reward: { coins: 28, xp: 38 },
    cases: [
      { name: '模式 1', public: true, inputs: { vars: { mode: 1 } }, expect: { actions: ['feed()'] } },
      { name: '模式 2', public: true, inputs: { vars: { mode: 2 } }, expect: { actions: ['play()'] } },
      { name: '模式 3', inputs: { vars: { mode: 3 } }, expect: { actions: ['train()'] } },
      { name: '其他模式 0', inputs: { vars: { mode: 0 } }, expect: { actions: ['wake()'] } },
    ],
    solution:
      'int main(void) {\n  switch (mode) {\n    case 1:\n      feed();\n      break;\n    case 2:\n      play();\n      break;\n    case 3:\n      train();\n      break;\n    default:\n      wake();\n      break;\n  }\n  return 0;\n}',
    anti:
      'int main(void) {\n  switch (mode) {\n    case 1:\n      feed();\n    case 2:\n      play();\n    case 3:\n      train();\n    default:\n      wake();\n  }\n  return 0;\n}',
  },
  {
    id: 'cw-sw-03',
    order: 27,
    kind: 'blank',
    topic: SWITCH_TOPIC,
    title: '补全 switch 的常量与 default',
    skills: ['switch / case', 'default', 'printf'],
    requireKeywords: ['switch', 'case'],
    brief:
      '把模板里的三处占位符补齐，让动作和输出一一配套：day 为 1 → train(); 并输出 train；为 2 → play(); 并输出 play；为 3 → sleep(); 并输出 sleep；其他任何值（default）→ cheer(); 并输出 rest。',
    scenario:
      '【变量】day 为只读整数。【知识点复习】case 后面必须是整数常量（不能写变量或比较表达式，也不能重复）；当所有 case 都没匹配上时，就会执行 default: 分支。别忘了动作和 printf("...") 都要放进对应分支，并以 break; 结尾。',
    starter:
      'int main(void) {\n  switch (day) {\n    case <填数字>:\n      train();\n      printf("train");\n      break;\n    case 2:\n      play();\n      printf("play");\n      break;\n    case <填数字>:\n      sleep();\n      printf("sleep");\n      break;\n    <填关键字>:\n      cheer();\n      printf("rest");\n      break;\n  }\n  return 0;\n}',
    reward: { coins: 30, xp: 40 },
    cases: [
      { name: '第 1 天', public: true, inputs: { vars: { day: 1 } }, expect: { actions: ['train()'], output: 'train' } },
      { name: '第 2 天', inputs: { vars: { day: 2 } }, expect: { actions: ['play()'], output: 'play' } },
      { name: '第 3 天', public: true, inputs: { vars: { day: 3 } }, expect: { actions: ['sleep()'], output: 'sleep' } },
      { name: '第 4 天（default）', public: true, inputs: { vars: { day: 4 } }, expect: { actions: ['cheer()'], output: 'rest' } },
      { name: '第 7 天（default）', inputs: { vars: { day: 7 } }, expect: { actions: ['cheer()'], output: 'rest' } },
    ],
    solution:
      'int main(void) {\n  switch (day) {\n    case 1:\n      train();\n      printf("train");\n      break;\n    case 2:\n      play();\n      printf("play");\n      break;\n    case 3:\n      sleep();\n      printf("sleep");\n      break;\n    default:\n      cheer();\n      printf("rest");\n      break;\n  }\n  return 0;\n}',
    anti:
      'int main(void) {\n  switch (day) {\n    case 1:\n      train();\n      printf("train");\n      break;\n    case 2:\n      play();\n      printf("play");\n      break;\n    case 3:\n      sleep();\n      printf("sleep");\n      break;\n    default:\n      cheer();\n      printf("cheer");\n      break;\n  }\n  return 0;\n}',
  },
  {
    id: 'cw-sw-04',
    order: 28,
    kind: 'observe',
    topic: SWITCH_TOPIC,
    title: '合并 case：工作日与周末',
    skills: ['switch / case', '多 case 合并', 'default'],
    requireKeywords: ['switch', 'case'],
    brief:
      '用 switch (day) 安排宠物一周计划：1 到 5（周一到周五）都执行 train(); 训练；6 和 7（周六、周日）都执行 play(); 陪玩；其他数字（如 0 或 8）执行 clean(); 清洁。',
    scenario:
      '【变量】day 为只读整数。【知识点复习】多个取值要做同一件事时，可以巧妙利用贯穿把 case 叠在一起写：case 1: case 2: case 3: case 4: case 5: train(); break; —— 这样不用重复写 5 遍同样的代码，又清晰又不容易写错！',
    starter:
      'int main(void) {\n  switch (day) {\n    case 1:\n    case 2:\n    case 3:\n    case 4:\n    case 5:\n      train();\n      break;\n    // 补上周末（6 和 7）与 default 分支\n  }\n  return 0;\n}',
    reward: { coins: 32, xp: 42 },
    cases: [
      { name: '周一', public: true, inputs: { vars: { day: 1 } }, expect: { actions: ['train()'] } },
      { name: '周三', inputs: { vars: { day: 3 } }, expect: { actions: ['train()'] } },
      { name: '周五', inputs: { vars: { day: 5 } }, expect: { actions: ['train()'] } },
      { name: '周六', public: true, inputs: { vars: { day: 6 } }, expect: { actions: ['play()'] } },
      { name: '周日', inputs: { vars: { day: 7 } }, expect: { actions: ['play()'] } },
      { name: '非法数字 8', public: true, inputs: { vars: { day: 8 } }, expect: { actions: ['clean()'] } },
      { name: '非法数字 0', inputs: { vars: { day: 0 } }, expect: { actions: ['clean()'] } },
    ],
    solution:
      'int main(void) {\n  switch (day) {\n    case 1:\n    case 2:\n    case 3:\n    case 4:\n    case 5:\n      train();\n      break;\n    case 6:\n    case 7:\n      play();\n      break;\n    default:\n      clean();\n      break;\n  }\n  return 0;\n}',
    anti:
      'int main(void) {\n  switch (day) {\n    case 1:\n    case 2:\n    case 3:\n    case 4:\n    case 5:\n      train();\n      break;\n    case 7:\n      play();\n      break;\n    default:\n      clean();\n      break;\n  }\n  return 0;\n}',
  },
  {
    id: 'cw-sw-05',
    order: 29,
    kind: 'predict',
    topic: SWITCH_TOPIC,
    title: '整数除法 + switch 评等级',
    skills: ['switch / case', '整数除法', '多 case 合并', '预测输出'],
    requireKeywords: ['switch', 'case'],
    brief:
      '职教高考经典题型！先用 energy / 10 把 0~100 的体力分成档位 band，再用 switch (band) 评级。请把三处 ??? 换成正确等级字母：90~100 输出 S；70~89 输出 A；其他输出 B。',
    scenario:
      '【变量】energy 为只读整数（0~100）。【知识点复习】C 语言两个整数相除会舍弃小数部分：例如 95 / 10 得 9，100 / 10 得 10，89 / 10 得 8，69 / 10 得 6。先把连续分数段“压”成整数档位，就能用 switch 干净地处理区间！',
    starter:
      'int band = energy / 10;\nswitch (band) {\n  case 10:\n  case 9:\n    printf("???");\n    break;\n  case 8:\n  case 7:\n    printf("???");\n    break;\n  default:\n    printf("???");\n    break;\n}',
    reward: { coins: 34, xp: 46 },
    cases: [
      { name: '满分 100', public: true, inputs: { vars: { energy: 100 } }, expect: { output: 'S' } },
      { name: '95 分（band=9）', inputs: { vars: { energy: 95 } }, expect: { output: 'S' } },
      { name: '89 分（band=8）', public: true, inputs: { vars: { energy: 89 } }, expect: { output: 'A' } },
      { name: '70 分（band=7）', inputs: { vars: { energy: 70 } }, expect: { output: 'A' } },
      { name: '69 分（band=6）', public: true, inputs: { vars: { energy: 69 } }, expect: { output: 'B' } },
      { name: '20 分（band=2）', inputs: { vars: { energy: 20 } }, expect: { output: 'B' } },
    ],
    solution:
      'int band = energy / 10;\nswitch (band) {\n  case 10:\n  case 9:\n    printf("S");\n    break;\n  case 8:\n  case 7:\n    printf("A");\n    break;\n  default:\n    printf("B");\n    break;\n}',
    anti:
      'int band = energy / 10;\nswitch (band) {\n  case 10:\n  case 9:\n    printf("S");\n  case 8:\n  case 7:\n    printf("A");\n    break;\n  default:\n    printf("B");\n    break;\n}',
  },
  {
    id: 'cw-sw-06',
    order: 30,
    kind: 'free',
    topic: SWITCH_TOPIC,
    title: '求余 % + switch 排循环日程',
    skills: ['switch / case', '求余 %', 'default', 'printf'],
    requireKeywords: ['switch', 'case'],
    brief:
      '自己从头写出完整程序：先计算 int r = day % 3;，再用 switch (r) 每三天轮换一次宠物日程：① r 为 0 → feed(); 并输出 feed；② r 为 1 → play(); 并输出 play；③ r 为 2 → train(); 并输出 train；④ 其他（例如 day 为负数导致余数是 -1 或 -2）→ clean(); 并输出 clean。',
    scenario:
      '【变量】day 为只读整数（可能是负数）。【知识点复习】① 求余运算符 % 得到整数相除后的余数（如 4 % 3 = 1，5 % 3 = 2，6 % 3 = 0）；② 在 C 语言里负数求余会保留被除数的符号（-1 % 3 = -1），所以不能只写 0/1/2，一定要加上 default: 分支兜底，且每个分支末尾都要写 break;。',
    starter: SWITCH_SHELL,
    reward: { coins: 38, xp: 56 },
    cases: [
      { name: '第 0 天（余 0）', public: true, inputs: { vars: { day: 0 } }, expect: { actions: ['feed()'], output: 'feed' } },
      { name: '第 4 天（余 1）', public: true, inputs: { vars: { day: 4 } }, expect: { actions: ['play()'], output: 'play' } },
      { name: '第 5 天（余 2）', public: true, inputs: { vars: { day: 5 } }, expect: { actions: ['train()'], output: 'train' } },
      { name: '第 9 天（余 0）', inputs: { vars: { day: 9 } }, expect: { actions: ['feed()'], output: 'feed' } },
      { name: '第 10 天（余 1）', inputs: { vars: { day: 10 } }, expect: { actions: ['play()'], output: 'play' } },
      { name: '负数第 -1 天（default）', public: true, inputs: { vars: { day: -1 } }, expect: { actions: ['clean()'], output: 'clean' } },
      { name: '负数第 -2 天（default）', inputs: { vars: { day: -2 } }, expect: { actions: ['clean()'], output: 'clean' } },
    ],
    solution:
      'int main(void) {\n  int r = day % 3;\n  switch (r) {\n    case 0:\n      feed();\n      printf("feed");\n      break;\n    case 1:\n      play();\n      printf("play");\n      break;\n    case 2:\n      train();\n      printf("train");\n      break;\n    default:\n      clean();\n      printf("clean");\n      break;\n  }\n  return 0;\n}',
    anti:
      'int main(void) {\n  int r = day % 3;\n  switch (r) {\n    case 0:\n      feed();\n      printf("feed");\n      break;\n    case 1:\n      play();\n      printf("play");\n      break;\n    case 2:\n      train();\n      printf("train");\n      break;\n  }\n  return 0;\n}',
  },
].map((t) => ({ ...t, topic: t.topic ?? TASK_TOPIC, language: 'codeworld-c-subset/1' }));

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
    if (!/^cw-(if|sw)-\d{2}$/.test(t.id))
      problems.push(`${t.id}: 任务ID 不是官方格式 cw-if-NN 或 cw-sw-NN`);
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
