# CodeWorld 教学语言（MVP 子集）规范

版本：`codeworld-c-subset/1`
实现：`lib/codeworld/interpreter.mjs`（显式分词 → 递归下降 → AST 遍历执行；不使用 `eval` / `new Function`，不访问文件、网络、进程）
预览通道：`app/codeworld/preview.worker.ts`
类型契约：`lib/codeworld/interpreter.d.mts`（供 TypeScript 解析）
单测：`tests/codeworld-interpreter.test.mjs`

这一段只做“可在浏览器 Worker 里安全执行的教学 DSL + 事件契约”，不接后端、不接课程、不接 Phaser。

## 1. 对外接口

```js
import { analyze, runProgram, CodeWorldError, DEFAULT_LIMITS, ACTIONS } from './lib/codeworld/interpreter.mjs';

const stats = analyze(source, { inputs });          // 只做静态检查，出错抛 CodeWorldError
const result = runProgram(source, { inputs, limits }); // 永不抛异常，返回结构化结果
```

`runProgram` 返回：

| 字段 | 含义 |
| --- | --- |
| `ok` / `status` | `status` ∈ `ok`、`static`（语法/静态）、`runtime`（运行期语义）、`limit`（超预算）；`ok === (status === 'ok')` |
| `events` | 标准化事件序列（见 §5），按 `seq` 递增，已按执行顺序排列 |
| `output` | `printf` 累积输出（受 `maxOutputChars` 截断，同时 `truncated: true`） |
| `vars` | 结束时可见的变量快照（含场景变量当前值） |
| `scenarioVars` / `scenarioActions` | 原样回传 task inputs，便于下游判题 |
| `steps` / `printCalls` / `elapsedMs` | 计量数据（语句 + 表达式节点各计 1 步） |
| `limits` | 本次实际生效的限制（宿主只能收紧，不能放宽） |
| `error` | `{ code, message, line, column, offset }` 或 `null`；`message` 为中文并带行号 |

出错时 `events` 仍保留已发生的事件，末尾追加一条 `program_error`，方便界面把最后一次动作高亮后标错。
唯一会抛出的情况是宿主传错 `limits`（未知项名、非正数）——这是宿主配置错误，不能让学生代码问题被掩盖。

## 2. 语言子集（学生可写）

- 程序壳可选：`int main(void) { ... }`，或不写壳直接写语句序列（宿主按 main 体处理，末尾自动补 return）。
  一个程序只允许一个 `main`；`void main`、带参数、返回类型不是 `int`、自定义函数一律静态拒绝。
- 「饿了才吃饭」模板在 `main` 前写 `void feed(void);`，这是可选的内置函数声明，不是函数定义，也不会喂食。实际喂食发生在 `main` 中执行 `feed();` 时。当前只接受这一条内置声明，不支持其他函数声明。
  `return;` / `return 0;` 结束整段执行，之后的语句不再执行（`main` 壳可选写 `return`）。
- 变量：只允许 `int`，声明必须带初始值（`int a = 0;`，可用逗号继续声明）；赋值 `a = 表达式;`。
  没有 `scanf`（输入来自 task inputs），没有数组、指针、`char`、`float`、`+=`、`++`、取地址。
- 表达式（C 优先级）：`()`、整数常量、变量、一元 `- + !`、`* / %`、`+ -`、`< > <= >=`、`== !=`、`&& ||`。
  `&&` / `||` 短路求值（左值决定结果时不求右边）；结果为整数，非 0 即真。
- 语句：`{ }` 块、`if` / `else if` / `else`（可嵌套，无花括号时分支只允许一条语句）、`switch (表达式) { case 整数常量: ... break; default: ... }`（支持正负整数常量、多 `case` 合并、`default` 放任意位置及贯穿 fall-through；`break;` 仅限 `switch` 内使用；在 `case` / `default` 里声明变量需用 `{ }` 包裹）、`printf`、白名单动作调用、空语句 `;`。
  没有循环（`for` / `while` / `do`）、没有 `continue`。
- 注释：`//` 行注释、`/* */` 块注释（不支持嵌套块注释）。
- `printf("文本 %d 与 %%", 表达式)`：只支持 `%d`（十进制整数）与 `%%`（输出一个 `%`）。
  不支持 `%s %c %f`、宽度/精度、换行以外的转义（`\\n \\t \\r \\\\ \\"` 可用）。`%d` 个数与参数个数必须一致（静态检查）。
- 作用域是块作用域（比 C 更严）：块内声明的变量出块即不可见；同名重复声明被静态拒绝。

## 3. 白名单动作

| 动作 | 参数 | 语义（给 Phaser/后端用） |
| --- | --- | --- |
| `feed()` `play()` `train()` `sleep()` `wake()` `cheer()` `clean()` | 0 | 一次性互动动作 |
| `walk(n)` `turn(n)` | 1 个 int | 位移/转向，`n` 可为负数 |

只有这张表里的调用会被执行；其他函数名（`scanf` `puts` `dance` …）静态拒绝并提示可用动作。
MVP 不改变宠物状态：动作只产生事件，状态计算留给服务端（避免客户端算出不同结果）。

## 4. task inputs（场景输入）

```js
runProgram(source, {
  inputs: {
    vars: { food: 3, mood: -2 },                 // 只读 int 场景变量
    actions: ['feed', { action: 'walk', args: [4] }], // 游戏侧已发生的动作序列
  },
});
```

- `vars`：合法 int 变量名、值必须是 `INT_MIN ~ INT_MAX` 内的整数。代码里可以读、参与比较，
  **不能赋值**（运行时报 `场景变量 "x" 是只读的`），也**不能同名再声明**（静态拒绝）。
  这就是覆盖规则：任务把“当前饱食度、心情、体力”等场景状态注入为只读变量，学生不写 `scanf`。
  下游正式判题用服务端持有的 `inputs` 重跑同一份代码，客户端结果只用于预览。
- `actions`：把游戏侧历史动作传给代码环境，执行前原样回放成 `origin: 'scenario'` 的 `action` 事件
  （不执行学生代码、不改状态），下游可据此比较“已做动作”和“代码要求做的动作”。
  不在白名单内或参数个数不对的输入会被拒绝（`status: 'static'`）。

## 5. 标准化事件契约

每条事件都有：`seq`（序号）、`type`、`line`、`column`、`offset` / `end`（源码字符范围，可 `source.slice(offset, end)` 还原）、
`depth`（缩进层级：main 体为 1，每进一层块 +1；合成事件为 0 行 / `offset: null`）。

| `type` | 额外字段 | 用途 |
| --- | --- | --- |
| `program_start` | `language`、`hasMainShell`、`scenarioVars`、`scenarioActions` | 预览开始，先展示场景 |
| `declare` / `assign` | `var`、`value`、`source`、`vars`（执行后快照） | 变量轨迹（独立于编辑器展示） |
| `condition` | `source`（条件文本）、`value`、`result: 'true'/'false'`、`vars` | 判断走向可视化 |
| `branch` | `branch: 'then'/'elif'/'else'`、`taken` | 分支选择 |
| `skip` | `branch`、`reason` | 未选中的分支：整段灰显，**保证其中动作/输出没有发生** |

`else if` 链上每一层都是一个 `if`：该层会先标 `branch: 'elif'`（选中），再对自己的条件发一条 `condition` / `branch` / `skip`。`else` 分支的 `line` 指向 `else`，`offset..end` 指向分支本身的源码范围。
| `block_enter` / `block_exit` | `vars`（出块快照） | 进入/离开 `{ }`，`depth` 同步变化 |
| `action` | `action`、`args`、`origin: 'program'/'scenario'`、`source`、`vars` | 游戏动作；`walk(3)` 带参数 |
| `output` | `text`、`vars`（截断时 `truncated: true`） | `printf` 单次输出片段 |
| `return` | `value`、`implicit`（无壳或没写 return 时自动补） | 执行结束 |
| `program_end` | `vars`、`steps` | 正常结束 |
| `program_error` | `error` | 出错终止（末尾唯一一条） |

React 侧按 `seq` 步进消费即可：高亮 `offset..end`、缩进用 `depth`、灰显 `skip` 范围、`vars` 做变量面板。

## 6. 硬限制（超限即 `status: 'limit'`）

| 项 | 默认值 | 触发点 |
| --- | --- | --- |
| `maxSourceChars` / `maxTokens` | 6000 / 4000 | 编辑器输入、分词 |
| `maxStatements` / `maxDeclPerFunction` | 400 / 64 | parser |
| `maxDepth` / `maxExprDepth` | 12 / 32 | 块/if 嵌套、表达式嵌套 |
| `maxSteps` / `maxEvents` | 20000 / 20000 | 执行与事件缓冲 |
| `maxOutputChars` / `maxPrintCalls` | 4000 / 400 | 输出与 printf |
| `maxWallClockMs` | 2000 | 每 64 步检查一次墙钟（无循环，主要是防超长表达式与误写） |
| `maxScenarioVars` / `maxScenarioActions` | 32 / 200 | task inputs 校验 |

宿主传入的 `limits` 只会与默认值取较小者（只能收紧）。Worker 内是同步执行，
所以取消靠宿主 `worker.terminate()` + 重建 Worker；`maxWallClockMs` 保证正常取消前也不会长时间卡住。

## 7. 数值语义

- 只支持 `int`（`INT_MIN ~ INT_MAX`）。整数除法向零截断（`-7/2 == -3`），`%` 符号同 C（`-7%2 == -1`）。
- 除 0：运行时报错（`除数为 0`）并立即停止，后续动作不会发生。
- 溢出：**拒绝而不是回绕**。任何算术结果超出 int 范围即运行时报错（MVP 不做 64 位中间值放宽，也不做静默截断），
  因为回绕会让学生写出“看起来对”的错答案。常量本身超出 int 范围在分词期就拒绝。

## 8. Worker 协议（预览通道）

发（`app/codeworld/preview.worker.ts`）：

```js
worker.postMessage({ type: 'preview', id: 'a1', source, inputs, limits }); // 执行并回传事件
worker.postMessage({ type: 'analyze', id: 'a1', source, inputs });        // 只静态检查
worker.postMessage({ type: 'ping', id: 'a1' });                           // 健康检查
```

回：`{ type: 'previewed', id, result }`（`result` 即 §1）、`{ type: 'analyzed', id, result }`
（`{ ok, language, statements, tokens, sourceChars, hasMainShell }`）、`{ type: 'pong', id }`、
`{ type: 'rejected', id, error }`（消息本身不合法，例如缺 `id` / `source`）。

Worker 里没有网络与存储调用，事件全部在内存里；卸载组件时必须 `terminate()` 并置空引用。
错误消息统一中文，`code` 为 `syntax` / `static` / `runtime` / `limit` / `internal`。

## 9. 明确的边界（下一段之前不做）

- 不接 `/api/run`、`arena.judge` 等原生编译执行入口；MVP 判题只重跑本解释器。
- 不接后端任务/奖励/存档，不做 Phaser 渲染，不做课程数据；`analyze` 的 `statements/tokens` 只是统计，不作奖励凭证。
- 语法子集刻意小于 C：不支持循环、数组、函数自定义、指针、字符串输出、`switch`、`+=`、`++`。
  后续扩展（例如 `while`）必须先补事件契约（循环体的 `enter/exit/skip/step`）和步数预算，不能只放宽 parser。
