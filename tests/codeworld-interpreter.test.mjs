// CodeWorld 教学解释器单测：语法、语义、事件契约、限制与 Worker 预览通道。
// 约定：任何“未选中分支”都不得产生 action / output 事件。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  ACTIONS,
  DEFAULT_LIMITS,
  CodeWorldError,
  analyze,
  runProgram,
} from '../lib/codeworld/interpreter.mjs';

const actionsOf = (result) =>
  result.events
    .filter((e) => e.type === 'action' && e.origin === 'program')
    .map((e) =>
      e.args?.length ? `${e.action}(${e.args.join(',')})` : `${e.action}()`,
    );
const typesOf = (result) => result.events.map((e) => e.type);
const evOf = (result, type) => result.events.filter((e) => e.type === type);

test('顺序结构：声明、赋值、算术优先级', () => {
  const r = runProgram('int a = 2 + 3 * 4; a = a - 10 / 4; printf("%d", a);');
  assert.equal(r.status, 'ok');
  assert.equal(r.output, '12');
  assert.deepEqual(evOf(r, 'assign')[0], {
    seq: evOf(r, 'assign')[0].seq,
    type: 'assign',
    line: 1,
    column: 20,
    offset: 19,
    end: 34,
    depth: 1,
    var: 'a',
    value: 12,
    source: 'a = a - 10 / 4;',
    vars: { a: 12 },
  });
  assert.equal(r.vars.a, 12);
});

test('整数除法向零截断、取余符号与 C 一致', () => {
  const r = runProgram('printf("%d %d %d %d", 7 / 2, -7 / 2, 7 / -2, -7 % 2);');
  assert.equal(r.status, 'ok');
  assert.equal(r.output, '3 -3 -3 -1');
});

test('除数为 0 是运行时错误，且错误后不再执行后续动作', () => {
  const r = runProgram('int a = 0; int b = 10 / a; walk(b);');
  assert.equal(r.status, 'runtime');
  assert.match(r.error.message, /除数为 0/);
  assert.equal(r.error.line, 1);
  assert.deepEqual(actionsOf(r), []);
  assert.equal(r.events.at(-1).type, 'program_error');
});

test('整数溢出直接拒绝，不做静默回绕', () => {
  const r = runProgram('int big = 2000000000; int x = big + big; cheer();');
  assert.equal(r.status, 'runtime');
  assert.match(r.error.message, /超出 int 范围/);
  assert.deepEqual(actionsOf(r), []);
});

test('比较、逻辑与 && / || 短路', () => {
  const guard = runProgram(
    'int a = 0; if (a != 0 && 10 / a > 1) { play(); } else { cheer(); }',
  );
  assert.equal(guard.status, 'ok');
  assert.deepEqual(actionsOf(guard), ['cheer()']);
  const orShort = runProgram(
    'int a = 1; if (a == 1 || 5 / 0 == 1) { feed(); }',
  );
  assert.equal(orShort.status, 'ok');
  assert.deepEqual(actionsOf(orShort), ['feed()']);
  const not = runProgram(
    'int a = 3; if (!(a > 5) && -a < 0 && +a == 3) { train(); }',
  );
  assert.equal(not.status, 'ok');
  assert.deepEqual(actionsOf(not), ['train()']);
});

test('printf 只支持 %d 与 %%，参数个数必须匹配', () => {
  assert.equal(
    runProgram('printf("进度 100%%，共 %d 步\\n", 7);').output,
    '进度 100%，共 7 步\n',
  );
  const tooFew = runProgram('printf("%d 与 %d", 1);');
  assert.equal(tooFew.status, 'static');
  assert.match(tooFew.error.message, /有 2 个 %d，但提供了 1 个参数/);
  const badFmt = runProgram('printf("%s", 1);');
  assert.equal(badFmt.status, 'static');
  assert.match(badFmt.error.message, /只支持 %d 和 %%/);
  const strArg = runProgram('printf("hi");');
  assert.equal(strArg.status, 'ok');
  assert.equal(strArg.output, 'hi');
});

test('if / else if / else：只有被选中的分支产生动作，未选中分支发 skip 事件', () => {
  const cases = [
    { steps: 5, expected: ['walk(5)'] },
    { steps: 2, expected: ['play()'] },
    { steps: 1, expected: ['sleep()', 'wake()'] },
  ];
  for (const { steps, expected } of cases) {
    const src = [
      `int steps = ${steps};`,
      'if (steps > 3) { walk(steps); }',
      'else if (steps == 2) { play(); }',
      'else { sleep(); wake(); }',
    ].join(' ');
    const r = runProgram(src);
    assert.equal(r.status, 'ok');
    assert.deepEqual(actionsOf(r), expected, src);
    const conditions = evOf(r, 'condition');
    assert.equal(conditions[0].result, steps > 3 ? 'true' : 'false');
    assert.equal(conditions[0].source, 'steps > 3');
    const skips = evOf(r, 'skip').map((e) => e.branch);
    if (steps === 5) assert.deepEqual(skips, []);
    else assert.ok(skips.includes('then'));
    for (const branch of evOf(r, 'branch')) {
      if (!branch.taken)
        assert.ok(evOf(r, 'skip').some((s) => s.branch === branch.branch));
    }
  }
});

test('嵌套 if：depth 与 line 递增可定位，未选中内层分支不触发动作', () => {
  const src =
    'int a = 1;\nint b = 0;\nif (a > 0) {\n  if (b > 0) {\n    walk(1);\n  } else {\n    turn(1);\n  }\n} else {\n  cheer();\n}';
  const r = runProgram(src);
  assert.equal(r.status, 'ok');
  assert.deepEqual(actionsOf(r), ['turn(1)']);
  assert.deepEqual(
    evOf(r, 'action').map((e) => [e.line, e.depth]),
    [[7, 3]],
  );
  const inner = evOf(r, 'condition')[1];
  assert.equal(inner.line, 4);
  assert.equal(inner.depth, 2);
  assert.deepEqual(
    evOf(r, 'block_enter').map((e) => e.depth),
    [2, 3],
  );
  assert.deepEqual(
    evOf(r, 'skip').map((e) => e.branch),
    ['then'],
  );
});

test('块作用域：内层声明出块后不可见；同名重复声明被静态拒绝', () => {
  const leak = runProgram('if (1) { int inner = 2; } printf("%d", inner);');
  assert.equal(leak.status, 'static');
  assert.match(leak.error.message, /变量 "inner" 没有声明/);
  const shadow = runProgram('int a = 1; if (1) { int a = 2; }');
  assert.equal(shadow.status, 'static');
  assert.match(shadow.error.message, /已声明，不能重复声明/);
  const scoped = runProgram(
    'int a = 1; if (a) { int b = a + 1; printf("%d", b); } printf("%d", a);',
  );
  assert.equal(scoped.status, 'ok');
  assert.equal(scoped.output, '21');
});

test('main 前可以声明内置 feed；声明本身不会触发动作', () => {
  const source = 'void feed(void);\nint main(void) { if (food < 3) feed(); return 0; }';
  for (const [food, expected] of [[2, ['feed']], [3, []]]) {
    const result = runProgram(source, { inputs: { vars: { food } } });
    assert.equal(result.status, 'ok');
    const actions = evOf(result, 'action');
    assert.deepEqual(actions.map((event) => event.action), expected);
    assert.ok(actions.every((event) => event.line === 2));
  }
  for (const invalid of [
    'void feed(void) {} int main(void) {}',
    'void feed(int amount); int main(void) {}',
    'void play(void); int main(void) {}',
    'void feed(void); feed();',
  ]) assert.equal(runProgram(invalid).status, 'static');
});

test('可选 int main(void) 壳：return 结束执行，之后的动作不再发生', () => {
  const withShell = runProgram(
    'int main(void) { int a = 1; if (a > 0) { return 0; } walk(1); return 1; }',
  );
  assert.equal(withShell.status, 'ok');
  assert.deepEqual(actionsOf(withShell), []);
  assert.equal(analyze('int a = 1;').hasMainShell, false);
  assert.equal(analyze('int main(void) { }').hasMainShell, true);
  const noReturn = runProgram('int main(void) { cheer(); }');
  assert.equal(noReturn.status, 'ok');
  assert.deepEqual(actionsOf(noReturn), ['cheer()']);
  assert.deepEqual(typesOf(noReturn).slice(-2), ['return', 'program_end']);
  assert.equal(evOf(noReturn, 'return')[0].implicit, true);
  assert.equal(runProgram('int helper(void) { return 0; }').status, 'static');
  assert.match(
    runProgram('void main(void) { }').error.message,
    /main 请写成 int main\(void\)/,
  );
  assert.match(
    runProgram('int main(int argc) { }').error.message,
    /暂不支持带参数的函数/,
  );
});

test('白名单动作：arity 固定，未知函数与 scanf 被静态拒绝', () => {
  assert.deepEqual(Object.keys(ACTIONS).sort(), [
    'cheer',
    'clean',
    'feed',
    'play',
    'sleep',
    'train',
    'turn',
    'wake',
    'walk',
  ]);
  assert.equal(
    runProgram(
      'walk(2); turn(-1); feed(); play(); train(); sleep(); wake(); cheer(); clean();',
    ).status,
    'ok',
  );
  const noArg = runProgram('walk();');
  assert.equal(noArg.status, 'static');
  assert.match(noArg.error.message, /walk\(\) 需要 1 个参数/);
  const extraArg = runProgram('feed(1);');
  assert.equal(extraArg.status, 'static');
  assert.match(extraArg.error.message, /feed\(\) 不接受参数/);
  const unknown = runProgram('dance();');
  assert.equal(unknown.status, 'static');
  assert.match(unknown.error.message, /白名单动作只有/);
  const scan = runProgram('int a = 0; scanf("%d", a);');
  assert.equal(scan.status, 'static');
  assert.match(scan.error.message, /scanf/);
});

test('switch / case / default / break：匹配、贯穿、合并、负数常量、default 在前与嵌套', () => {
  const basic = (v) =>
    runProgram(
      `switch (x) {
        case 1: feed(); break;
        case 2:
        case 3: play(); break;
        case -1: sleep(); break;
        default: clean(); break;
      }`,
      { inputs: { vars: { x: v } } },
    );
  assert.deepEqual(actionsOf(basic(1)), ['feed()']);
  assert.deepEqual(actionsOf(basic(2)), ['play()']);
  assert.deepEqual(actionsOf(basic(3)), ['play()']);
  assert.deepEqual(actionsOf(basic(-1)), ['sleep()']);
  assert.deepEqual(actionsOf(basic(9)), ['clean()']);
  assert.equal(evOf(basic(1), 'condition')[0].result, 'case 1');
  assert.ok(evOf(basic(1), 'skip').length >= 1, '未命中的分支应发 skip');

  // 贯穿（fall-through）：没有 break 会继续往下执行后续 case
  const fall = runProgram(
    'switch (x) { case 1: printf("A"); case 2: printf("B"); break; default: printf("C"); }',
    { inputs: { vars: { x: 1 } } },
  );
  assert.equal(fall.status, 'ok');
  assert.equal(fall.output, 'AB');

  // default 放在前面时，仍先匹配所有 case，都不匹配才走 default（且可贯穿）
  const defFirst = (v) =>
    runProgram(
      'switch (x) { default: printf("D"); case 1: printf("1"); break; case 2: printf("2"); break; }',
      { inputs: { vars: { x: v } } },
    );
  assert.equal(defFirst(1).output, '1');
  assert.equal(defFirst(2).output, '2');
  assert.equal(defFirst(9).output, 'D1');

  // 嵌套 switch：内层 break 不退出外层 switch；if 内 break 退出当前 switch
  const nested = runProgram(
    `switch (a) {
      case 1:
        switch (b) {
          case 10: if (a == 1) break; walk(1);
          default: play(); break;
        }
        cheer();
        break;
      default: clean();
    }`,
    { inputs: { vars: { a: 1, b: 10 } } },
  );
  assert.equal(nested.status, 'ok');
  assert.deepEqual(actionsOf(nested), ['cheer()']);

  // switch 内的 return 结束整段程序；空 switch 合法；无 default 不匹配时不做动作
  const ret = runProgram(
    'switch (x) { case 1: feed(); return 0; default: break; } cheer();',
    { inputs: { vars: { x: 1 } } },
  );
  assert.deepEqual(actionsOf(ret), ['feed()']);
  const noMatch = runProgram('switch (x) { case 1: feed(); break; }', {
    inputs: { vars: { x: 2 } },
  });
  assert.equal(noMatch.status, 'ok');
  assert.deepEqual(actionsOf(noMatch), []);
  assert.equal(runProgram('switch (1) { }').status, 'ok');
  // case 内用 { } 包裹声明变量合法
  const scopedCase = runProgram(
    'switch (x) { case 1: { int v = 5; printf("%d", v); } break; }',
    { inputs: { vars: { x: 1 } } },
  );
  assert.equal(scopedCase.status, 'ok');
  assert.equal(scopedCase.output, '5');
});

test('task inputs：场景变量只读可参与判断，非法 inputs 被拒绝', () => {
  const r = runProgram(
    'if (food > 0) { feed(); } else { cheer(); } printf("%d", food);',
    {
      inputs: { vars: { food: 3, mood: -2 } },
    },
  );
  assert.equal(r.status, 'ok');
  assert.deepEqual(actionsOf(r), ['feed()']);
  assert.equal(r.output, '3');
  assert.deepEqual(r.scenarioVars, { food: 3, mood: -2 });
  const write = runProgram('food = 9;', { inputs: { vars: { food: 3 } } });
  assert.equal(write.status, 'runtime');
  assert.match(write.error.message, /只读/);
  const double = runProgram('int food = 1;', { inputs: { vars: { food: 3 } } });
  assert.equal(double.status, 'static');
  assert.match(double.error.message, /已声明/);
  const unknownVar = runProgram('printf("%d", missing);');
  assert.equal(unknownVar.status, 'static');
  assert.match(unknownVar.error.message, /没有声明/);
  for (const inputs of [
    { vars: { food: 1.5 } },
    { vars: { '9food': 1 } },
    { vars: { int: 1 } },
    { actions: ['dance'] },
    { actions: 'feed' },
  ]) {
    assert.notEqual(
      runProgram('feed();', { inputs }).status,
      'ok',
      JSON.stringify(inputs),
    );
  }
});

test('task inputs：游戏动作序列回放为 scenario 事件，不参与程序执行', () => {
  const r = runProgram('walk(1);', {
    inputs: { actions: ['feed', { action: 'walk', args: [4] }] },
  });
  assert.equal(r.status, 'ok');
  const scenario = r.events.filter((e) => e.origin === 'scenario');
  assert.deepEqual(
    scenario.map((e) => [e.action, e.args, e.index, e.line, e.depth]),
    [
      ['feed', [], 0, 0, 1],
      ['walk', [4], 1, 0, 1],
    ],
  );
  assert.deepEqual(r.scenarioActions, ['feed', 'walk']);
  assert.deepEqual(actionsOf(r), ['walk(1)']);
});

test('静态拒绝包含未执行分支里的语法', () => {
  const cases = [
    ['if (0) { scanf("%d", &x); }', /无法识别的字符 "&"/],
    [
      'if (0) { for (int i = 0; i < 2; i = i + 1) { walk(1); } }',
      /暂不支持 for 循环/,
    ],
    ['if (1) { walk(1); } else { dance(); }', /白名单动作/],
    ['if (0) { int y = zz + 1; }', /变量 "zz" 没有声明/],
    ['int a = 1; a + 1;', /不能只写变量名/],
    ['int a = 1 a;', /需要/],
    ['int a = 1; while (a > 0) { a = a - 1; }', /暂不支持 while 循环/],
    ['int a = 1; break;', /break 只能写在 switch/],
    ['case 1: feed();', /case \/ default 必须写在 switch/],
    ['int a = 1; switch (a) { case a: feed(); }', /case 后面必须是整数常量/],
    ['int a = 1; switch (a) { case 1: feed(); case 1: play(); }', /重复的 case 常量 1/],
    ['int a = 1; switch (a) { default: feed(); default: play(); }', /只能有一个 default/],
    ['int a = 1; switch (a) { feed(); case 1: play(); }', /要先写 case 常量: 或 default:/],
    ['int a = 1; switch (a) { case 1: int x = 1; break; }', /用 \{ \} 包起来/],
    ['int a = 1; switch (a) { case 1 feed(); }', /冒号 :/],
    ['int a[2];', /无法识别的字符 "\["/],
    ['int a = 1; a += 1;', /写法不完整/],
    ['int a = 01.5;', /只支持整数常量/],
    ['int a = 99999999999;', /超出 int 范围/],
    ['int a = 1; if (a) { }', null],
  ];
  for (const [src, pattern] of cases) {
    const r = runProgram(src);
    if (pattern === null) {
      assert.equal(r.status, 'ok', src);
      continue;
    }
    assert.equal(r.status, 'static', src);
    assert.match(r.error.message, pattern, src);
  }
});

test('事件契约：offset/end 能还原源码片段，line/depth 连续，快照可读', () => {
  const src = 'int steps = 2;\nif (steps >= 2) {\n  walk(steps);\n}';
  const r = runProgram(src);
  assert.equal(r.status, 'ok');
  assert.deepEqual(typesOf(r).slice(0, 3), [
    'program_start',
    'declare',
    'condition',
  ]);
  const action = evOf(r, 'action')[0];
  assert.deepEqual(
    [action.line, action.depth, action.args, action.action],
    [3, 2, [2], 'walk'],
  );
  assert.equal(src.slice(action.offset, action.end), 'walk(steps);');
  assert.deepEqual(action.vars, { steps: 2 });
  const blocks = evOf(r, 'block_enter').concat(evOf(r, 'block_exit'));
  for (const block of blocks) {
    assert.ok(block.depth >= 1);
    assert.equal(src.slice(block.offset, block.end).startsWith('{'), true);
  }
  assert.deepEqual(
    r.events.map((e) => e.seq),
    r.events.map((_, i) => i),
  );
  const start = r.events[0];
  assert.deepEqual(
    [start.type, start.hasMainShell, start.language],
    ['program_start', false, 'codeworld-c-subset/1'],
  );
});

test('执行墙钟超过上限会停止，不依赖测试机器速度', (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => (now += 10));
  const slow = runProgram('feed();'.repeat(400), { limits: { maxWallClockMs: 1 } });
  assert.equal(slow.status, 'limit');
  assert.match(slow.error.message, /执行超时/);
});

test('限制：源代码、语句、嵌套、输出、printf 次数、步数与事件都有硬上限', () => {
  const tooLong = runProgram('a'.repeat(DEFAULT_LIMITS.maxSourceChars + 1));
  assert.equal(tooLong.status, 'limit');
  assert.match(tooLong.error.message, /源代码过长/);

  const deep = runProgram(
    `${'if (1) { '.repeat(DEFAULT_LIMITS.maxDepth + 1)}walk(1);${' }'.repeat(DEFAULT_LIMITS.maxDepth + 1)}`,
  );
  assert.equal(deep.status, 'limit');
  assert.match(deep.error.message, /嵌套层数过多/);

  const manyStatements = runProgram(
    'feed();'.repeat(DEFAULT_LIMITS.maxStatements + 1),
  );
  assert.equal(manyStatements.status, 'limit');
  assert.match(manyStatements.error.message, /语句数量过多/);

  assert.equal(DEFAULT_LIMITS.maxOutputChars, 4000);
  const tooMuchOutput = runProgram('printf("0123456789");'.repeat(10), {
    limits: { maxOutputChars: 30 },
  });
  assert.equal(tooMuchOutput.status, 'limit');
  assert.match(tooMuchOutput.error.message, /输出过长/);
  assert.ok(tooMuchOutput.output.length <= 30);
  assert.equal(tooMuchOutput.truncated, true);
  assert.ok(evOf(tooMuchOutput, 'output').some((e) => e.truncated));

  const tooManyPrints = runProgram('printf("x");'.repeat(300), {
    limits: { maxPrintCalls: 100 },
  });
  assert.equal(tooManyPrints.status, 'limit');
  assert.match(tooManyPrints.error.message, /printf 调用次数过多/);

  const tooManyEvents = runProgram('feed();'.repeat(200), {
    limits: { maxEvents: 30 },
  });
  assert.equal(tooManyEvents.status, 'limit');
  assert.match(tooManyEvents.error.message, /事件数量过多/);
  assert.ok(tooManyEvents.events.length <= 31);

  const deepExpr = runProgram(`int a = ${'('.repeat(40)}1${')'.repeat(40)};`);
  assert.equal(deepExpr.status, 'limit');
  assert.match(deepExpr.error.message, /表达式过于复杂/);

  const stepLimit = runProgram('if (1) { printf("%d", 1); }'.repeat(100), {
    limits: { maxSteps: 60 },
  });
  assert.equal(stepLimit.status, 'limit');
  assert.match(stepLimit.error.message, /执行步数过多/);
  assert.ok(stepLimit.steps <= 61);
});

test('limits 只允许收紧；写错项名或非法值直接抛出（宿主配置错误）', () => {
  assert.throws(
    () => runProgram('feed();', { limits: { maxSteps: 5, bogusLimit: 1 } }),
    CodeWorldError,
  );
  assert.throws(
    () => runProgram('feed();', { limits: { maxSteps: 0 } }),
    /必须是正数/,
  );
  const tighter = runProgram('feed();'.repeat(50), {
    limits: { maxStatements: 999999 },
  });
  assert.equal(tighter.limits.maxStatements, DEFAULT_LIMITS.maxStatements);
});

test('analyze 只做静态检查，不产生任何动作或输出', () => {
  const src = 'int a = 1;\nif (a) { walk(a); }\n';
  const stats = analyze(src, { inputs: { vars: { food: 0 } } });
  assert.ok(stats.tokens > 10 && stats.tokens < 40);
  assert.deepEqual(stats, {
    ok: true,
    language: 'codeworld-c-subset/1',
    statements: 3,
    tokens: stats.tokens,
    sourceChars: src.length,
    hasMainShell: false,
  });
  assert.throws(() => analyze('dance();'), CodeWorldError);
  assert.equal(analyze('int a = 1; /* 注释 */ // 行尾\nwalk(a);').ok, true);
});

test('注释、空语句、无花括号单语句分支、无壳程序都可执行', () => {
  const r = runProgram(
    '// 头部注释\nint a = 0; /* 块\n注释 */ if (a == 0) walk(1); else play(); ;',
  );
  assert.equal(r.status, 'ok');
  assert.deepEqual(actionsOf(r), ['walk(1)']);
  assert.equal(runProgram('/* 未闭合', {}).status, 'static');
  assert.match(runProgram('/* 未闭合').error.message, /没有结束标记/);
  assert.equal(runProgram('').status, 'ok');
  assert.equal(runProgram('   \n\n').status, 'ok');
  assert.deepEqual(
    runProgram('').events.map((e) => e.type),
    ['program_start', 'return', 'program_end'],
  );
});

test('Worker 预览通道：返回事件或错误，消息格式错误时回 rejected', async (t) => {
  const workerPath = new URL(
    '../app/codeworld/preview.worker.ts',
    import.meta.url,
  );
  const sent = [];
  const scope = globalThis;
  scope.postMessage = (message) => sent.push(message);
  scope.onmessage = null;
  try {
    await import(`${workerPath.href}?workerChannel=1`);
  } catch (err) {
    t.skip(`当前 Node 不能直接加载 TS Worker：${err.message}`);
    return;
  }
  const handler = scope.onmessage;
  assert.equal(typeof handler, 'function');
  const send = (data) => handler({ data });

  send({ type: 'ping', id: 'p1' });
  assert.deepEqual(sent.at(-1), { type: 'pong', id: 'p1' });

  send({
    type: 'preview',
    id: 'ok1',
    source: 'if (food > 0) { feed(); } else { sleep(); }',
    inputs: { vars: { food: 1 } },
  });
  const preview = sent.at(-1);
  assert.equal(preview.type, 'previewed');
  assert.equal(preview.id, 'ok1');
  assert.equal(preview.result.status, 'ok');
  assert.deepEqual(
    preview.result.events
      .filter((e) => e.origin === 'program')
      .map((e) => e.action),
    ['feed'],
  );

  send({ type: 'preview', id: 'bad1', source: 'dance();' });
  assert.equal(sent.at(-1).result.status, 'static');
  assert.match(sent.at(-1).result.error.message, /白名单动作/);

  send({ type: 'analyze', id: 'an1', source: 'int a = 1;' });
  assert.equal(sent.at(-1).type, 'analyzed');
  assert.equal(sent.at(-1).result.statements, 1);

  send({ type: 'analyze', id: 'an2', source: 'dance();' });
  assert.equal(sent.at(-1).type, 'rejected');
  assert.equal(sent.at(-1).error.code, 'syntax');

  send({ type: 'preview', source: 'feed();' });
  assert.equal(sent.at(-1).error.message, '消息缺少 id，宿主无法对应结果');
  send({ type: 'preview', id: 'bad2' });
  assert.equal(sent.at(-1).error.message, '缺少 source 源代码文本');
  send({ type: 'nope', id: 'bad3', source: 'feed();' });
  assert.match(sent.at(-1).error.message, /未知的消息类型/);
  send('not-an-object');
  assert.equal(sent.at(-1).error.message, 'Worker 收到的消息格式不正确');

  delete scope.postMessage;
  delete scope.onmessage;
  assert.equal(fileURLToPath(workerPath).endsWith('preview.worker.ts'), true);
});
