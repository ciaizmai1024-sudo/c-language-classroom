# CodeWorld 第 2 段：后端与课程 MVP

上一段（解释器/事件契约/Worker 预览）见 `docs/codeworld-language.md`。这一段只做服务端与课程数据，
**没有加 Phaser、没有加界面**，界面上的按钮现在还按不到（见 §8 未做清单）。

## 1. 代码在哪

| 文件 | 作用 |
| --- | --- |
| `lib/codeworld/tasks.mjs` | 24 个 if 任务 + 111 个正式用例（场景输入 + 期望）、参考解 `solution`、常见错解 `anti`、奖励、`publicTask()` 学生视图、`validateTaskTable()` 自检 |
| `lib/codeworld/grader.mjs` | 正式判题：用**同一份** `interpreter.mjs` 重跑学生代码，比对动作/输出/变量/状态；`verifyTaskTable()` 校验参考解全过、错解必挂 |
| `lib/codeworld/game.mjs` | 纯规则：三种宠物（基础属性/成长系数/三阶段名都不同）、动作增量、道具加成、房屋加成、等级经验曲线 |
| `server/migrations.mjs` | 版本化迁移（`schema_migrations` 记账）、只做加法、单事务、可 down |
| `server/codeworld.mjs` | 班级开关、存档孵化/起名、宠物动作、商店/房屋、任务提交判题与发奖、练习发奖、教师侧（开关/汇总/提交列表/奖励流水/重判） |
| `server/codeworld-admin.mjs` | CLI：`status` / `backup` / `export` / `down` / `up` |
| `server/db.mjs` | 启动时调用 `applyMigrations(db)`（现有连接与同步写法不变） |
| `server/index.mjs` | `/api/codeworld/*` 路由（在既有会话、CSRF、限流之后分派）+ `/api/practice` POST 改成同一事务 |
| `app/codeworld/api.ts` | 前端调用 helper 与类型（暂时没有被 UI 引用，第 3 段接上时直接用） |
| `tests/codeworld-*.test.mjs` | 课程表自检 7 项、DB 迁移/事务 8 项、HTTP 集成 12 项 |

## 2. 判题：服务端说了算

- 学生只提交 `{ taskId, code }`；**不传** studentId、测试输入、期望结果、奖励数额。
- 服务端从 `tasks.mjs` 取该任务的**全部**用例（含隐藏用例），用 `runProgram(code, { inputs, limits })` 重跑，
  按用例断言：动作序列（只算学生代码里发生的，`origin:'program'`）、`printf` 输出、变量快照、执行状态、判断次数。
- 判题预算比预览更紧（`GRADE_LIMITS`：源码 1600 字、语句 120、步数 4000、墙钟 1500ms）。预览能跑不代表判题能过。
- 拼接类任务（`compose`）额外要求题目给的每一块都被原样使用（忽略空白/注释），少一块直接不通过。
- 返回给学生的结果：公开用例回传「跑出来的是什么」（输入、输出、动作、错误行），隐藏用例只回是否通过——
  既能定位错在哪一格，又不至于把边界全暴露出来。
- 任务表带 `taskRev`（当前 `cw-if-v1`）；提交记录和进度都存 `task_rev`，改题目表后学生进度会标 `stale`。

## 3. 接口（都在 `/api/codeworld/`，登录后才通）

| 方法 路径 | 谁能用 | 说明 |
| --- | --- | --- |
| GET `config` | 已登录 | 语言版本、任务版本、班级开关、宠物/商店/动作目录、判题预算 |
| GET `save` | 学生 | 读存档（只刷新 `last_seen`，不改属性） |
| POST `save/egg` `{species}` | 学生 | 领蛋（三种宠物之一），一人一只 |
| POST `save/hatch` `{name}` | 学生 | 孵化起名，一次性发新手包（金币+道具），`hatch:<userId>` 幂等 |
| POST `pet/act` `{action}` | 学生 | feed/snack/play/train/sleep/wake，服务端算属性与道具；成功入睡后滚动 24 小时内再次入睡返回 409 |
| POST `pet/evolve` | 学生 | 阶段 1→2→3，要等级 + 金币，扣金币 |
| POST `shop/buy` `{item,qty}` | 学生 | 1~20 个，金币不足直接挡 |
| POST `house/buy` `{house}` | 学生 | 换房屋（影响任务/练习金币倍率） |
| GET `tasks` / GET `tasks/cw-if-NN` | 学生 | 学生视图：不含参考解、不含隐藏期望；课堂模式下 `locked` 标出未开放课 |
| POST `tasks/submit` `{taskId,code}` | 学生 | 判题 + 进度 + 首次通过发奖（同事务） |
| GET `teacher/classes` | 教师 | 各班开关与存档数 |
| POST `teacher/classes` `{class,enabled,classroomMode,maxOrder}` | 教师 | 逐班开关（默认关闭） |
| GET `teacher/summary?class=` | 教师 | 班级学生进度概览 |
| GET `teacher/submissions?class=&taskId=&userId=` | 教师 | 提交记录（含代码，供重判） |
| GET `teacher/audit?class=` | 教师 | 奖励流水（谁、因为什么、发了多少） |
| POST `teacher/rejudge` `{userId,taskId}` | 教师 | 按当前任务表重判库里的最新代码，**不发奖**、不改存档 |

沿用现有会话 Cookie、`X-Classroom-Request`、Origin 校验和 JSON 限制；没有新增鉴权体系。
教师身份用现有 `role='teacher'`；教师账号若无班级归属，重判不限班（`teacherSubmissions` 需显式传 class）。

## 4. 班级开关与课堂模式

- `codeworld_class_access` 里**没有行 = 关闭**：默认全班进不来（`/api/codeworld/tasks` 等返回 403）。
- 教师按班打开 `enabled=1`；关掉班级**不删任何游戏数据**（测试里已验证：关掉后重开，存档和进度原样在）。
- `classroomMode=1` + `maxOrder=n`：任务列表只开放前 n 课，越过的课提交被 403 挡下；关掉课堂模式则全班开放已启用的全部任务。
- 每个入口都重新查一次班级状态，不信任前端传来的开关。

## 5. 存档与规则边界（诚实说明）

- 一只账号一只宠物：`codeworld_saves.user_id` 主键。三种宠物基础属性、经验/消耗系数、阶段名、进化条件、新手包都不同，各 3 阶段。
- 属性只有 饱食度/心情/体力（0~100）+ 等级/经验/金币/房屋/背包。**没有生命值**：
  不做离线衰减、不掉血、不会死、不开抽奖、没有定时器（`last_seen` 只做记录）。
  测试直接证明：把 `last_seen` 改到 30 天前，读两次存档属性完全不变。
- 道具只在动作时消耗（喂食吃 `food`，玩耍可能顺带用 `ball`，训练用 `whistle`，睡觉用 `blanket`），
  数量不足会被挡下并给出中文提示；库存 `qty >= 0` 有 CHECK。
- 睡觉冷却使用现有动作日志的最后一次成功 `sleep` 记录，在同一事务内检查和写入，无需迁移。冷却从入睡起计 24 小时，唤醒不重置。读取存档的 `sleepAvailableAt` 是冷却结束时刻（毫秒），当前没有冷却则为 `null`。
- 学生代码里的 `feed()/play()/sleep()` 只是**判题事件**，不改宠物状态；真实状态变化只走 `/api/codeworld/pet/act`。
  这样避免"客户端算一遍、判题再算一遍"分叉（第 1 段文档已经这样约定，本段实现照做）。

## 6. 迁移、备份、回滚

`server/migrations.mjs` 里每一步都有 `version` / `name` / `up[]` / `down[]`，
`schema_migrations` 记版本；每步 `BEGIN IMMEDIATE` 单事务，DDL 用 `IF NOT EXISTS`，
所以**重复启动幂等**（重复跑不重复建表、不重复记账；手工删掉版本行后也能补回）。
新增的只有 7 张 `codeworld_*` 表 + 1 张版本表，**不动** users/sessions/attempts/mistakes/submissions/arena_*/exam*。

```
npm run cw:admin -- status     # 看版本、完整性检查、各表行数、班级开关
npm run cw:admin -- backup --out data/backup/cw.sqlite    # VACUUM INTO 一致性快照（含 WAL 内容）
npm run cw:admin -- export --out data/backup/cw-rows.json # down 之前先留一份可读数据
npm run cw:admin -- down --version 1                      # 只删 codeworld_* 表
npm run cw:admin -- up                                    # 手工补做迁移
```

要点：
1. `backup` 用 `VACUUM INTO`（先 `PRAGMA wal_checkpoint(TRUNCATE)`），不是复制活跃 WAL 主文件；备份后会做 `PRAGMA integrity_check`。
2. `down` 顺序是先删子表再删主表，外键约束下安全；`PRAGMA foreign_keys` 在事务里是 no-op，所以不靠它绕约束。
3. down 会**丢掉游戏数据**（先 `export`）；再启动会重新建空表。回滚整库备份会丢掉备份之后的课堂写入，不作为常规手段。
4. 真实部署前先在测试库副本上跑一遍迁移，检查前后存量数据与外键；连生产库需要单独授权（这一段没连过任何生产服务）。

## 7. 奖励怎么发、防重复

- 流水表 `codeworld_reward_log(key PRIMARY KEY, kind, ref, ...)` 使用 `INSERT ... ON CONFLICT(key) DO NOTHING`，`changes=0` 就不再发第二份（另有 `(user_id,created)` 索引便于审计）。
- CodeWorld 正式任务：键由 `task:` 加 `[userId, taskId]` 的 JSON 序列化组成，每位学生首次通过各发一次。旧键 `task:<taskId>` 只对该流水原属学生有效，不会阻止其他学生领同一道题的奖；该逻辑兼容旧库，无需迁移，不会为旧记录自动补发。
  金币按房屋倍率放大（nest 1.0 / cabin 1.15 / treehouse 1.3），倍率由服务端算，客户端传的数字不算数。
- `/api/practice` 分层练习联动：GET 发票（现有逻辑不变，一次有效票）；POST 把
  **读票 → 原子消费（`DELETE ... changes=0` 就 409）→ 写 attempts → 记错题 → 发分层练习奖励** 全放进同一个同步事务，
  `key = practice:<ticketId>` 保证按票幂等；答错不发奖；班级未开或没有存档不发奖。
  重放同一张票：既不能再写 attempts，也不能再发奖（测试已覆盖）。
- 分层练习按题目层级发奖（金币吃房屋加成，体力封顶 100）：1 级基础巩固 4 金币 / +4 体力 / 6 经验；2 级进阶练习 6 金币 / +6 体力 / 8 经验；3 级综合应用 8 金币 / +8 体力 / 10 经验。
- 排位赛与晋级赛胜出联动：以服务端定局（`arena.mjs` `decide` / `promotionAnswer` 同事务）为凭证，排位胜出 `key = arena:<matchId>` 发 12 金币 / +15 体力 / 12 经验，晋级成功 `key = promotion:<promotionId>` 发 20 金币 / +25 体力 / 20 经验（金币吃房屋加成，体力封顶 100；败者与未分胜负不发奖）。迁移版本 2（`codeworld-reward-energy-arena`）为 `codeworld_reward_log` 增加 `energy` 列并扩展来源约束。
- 教师重判不发奖，也不新增流水（测试用审计行数验证）。
- 事务里只有 SQL，不做文件/网络 I/O；判题在事务外先跑完，再进事务写库。

## 8. 这一段的边界与没做的事（不承诺、也没做）

- **没有界面**：`app/codeworld/api.ts` 只是类型化 helper，没有任何 React/Phaser 组件、没有入口按钮。
- 宠物动作只实现了 feed / snack / play / train / sleep / wake（`cheer/clean/walk/turn` 只作为判题事件存在，
  在宠物 API 里不能直接调用）；没有互动动画、没有每日任务、没有成就、没有食物保质期。
- 没有好友/农场/矿洞/共享作品广场（按 audit 计划放到 MVP 之后）。
- 没有做真实并发压测：现有"并发重复提交只发一份奖"是 HTTP 层的并发请求 + 单进程同步 SQLite，
  **不等于** 55/100 人在线的压力证据；没有测量峰值延迟、RSS、错误率。
- 没有接排位竞技、考试、作业、AI 工作台做奖励凭证（只有 `/api/practice` 一个联动点）。
- 任务只有 if 一个知识专题（24 课）；没有循环/数组/函数的课程包。
- 没有部署、没有连生产库；`/api/run` 与 `arena.judge` 这些原生编译入口 CodeWorld 一次都没调。
- 前端还没接预览 Worker 与提交的联动（Worker 已存在，但没接到 UI 上）。
