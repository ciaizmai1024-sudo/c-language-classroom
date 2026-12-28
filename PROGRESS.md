# 新加坡课堂站首屏优化

- 部署勘查子代理：预计 60 秒；产物为只读部署拓扑、基线响应头、发布回滚路径（会话 `01a21309-dd23-7453-8fd0-1985a9d52ab3`）。
- 部署勘查完成：公网 `http://858144.xyz:3000` → Nginx → FRP → 本机 launchd Node。
- 本地实施：拆登录壳、按页请求、作业 PDF 点开再加载、合并模型探测。构建与 TypeScript 检查已通过。
- 新加坡静态分流已发布并通过公网缓存、压缩、404 和鉴权验证；见 `deploy/sg-static.md`。
- 后端验收完成：TypeScript 检查、27 项测试均通过；Mac Node 已重启上线，本机和公网 `/api/health` 均为 200。
- 尚待机房用 40–60 个测试账号测冷打开、并发登录和热刷新。

## 一键更新脚本

- 首轮隔离验证发现测试需要构建产物；改为先构建再测试，并加强公网回滚验收。
- 复验通过：隔离 Git 快照 `update.sh --check` 退出码 0，42 秒完成，类型检查、构建和 27 项测试全部通过，临时锁已清理。未执行生产发布或回滚。

## 青铜晋级赛降难（11-26）
- 依据：今天 12 次晋级赛提交里 8 次是原样空模板；0 对 12 错。
- 改动：青铜 2 题（对 1 晋级）、青铜 AI 只出一步计算题且只要 2 组测试、题库兜底只抽 level 1、空模板提交返回 400 不算答错也不扣星。
- 验收：`npm run check` 通过，`npm test` 27/27 通过；Mac 服务已 kickstart（/api/health 200）。
- 静态发布子代理（预计 90–150s）：新 release + 保留旧哈希资源 + 公网验证；备份在 /etc/nginx/app-3000-858144-backups/。

## 填空题大小写判分修复（11-26）

- 问题：`normalizeAnswer` 把答案整串 `toLowerCase()`，导致 `expr27`（输出大写 K）把学生写的 `k` 判对（徐梓鸣 attempt id 2126）。
- 修法：答案或 alt 含英文字母 → 大小写敏感；全角标点、空格、换行、尾句号、alt 写法容错保留。同时删掉 `if4` 的 alt `b`。已写进 README。
- 测试：所有带字母的填空题都断言“翻转大小写必须判错”；`npm run check` 通过、`npm test` 27/27 通过。
- 影响面：全库只 1 条记录受影响（attempt 2126）；把该条改成答错后，徐梓鸣的运算与表达式层级仍为 3（70 次/69 对）——等老师定方向（UPDATE 或课上重做）。
- 上线：Mac 已重启（判分在服务端），新加坡静态新 release `20261126T072631Z-0a951cf`（备份 `/etc/nginx/app-3000-858144-backups/20261126T072631Z-0a951cf.conf`），公网 14 项验收全过。
- 追加修正：只读复核发现 `data3` 本身错——`char c='B'; printf("%c", c-2)` 打印的是 `@`（'A' 的 ASCII 是 65，64 是 @），原标准答案却写的 `A`。已改为标准答案 `@`、题面“按原样写出打印的字符”、解析重写；该题历史 0 条作答记录，无人受影响。
- 新增守卫测试：每道带代码的填空题都包进 `main` 用本机编译器编译运行（io3 喂 `3 5`、expr27 喂 `k`），标准答案必须能在真实输出里找到；`npm test` 现在 28/28 通过（22.9s）。README §10 已记录。

## 分层练习题库与知识点对齐（11-26）

- 新增 24 题：顺序结构 9、选择结构和条件判断 9、选择结构的嵌套 3、switch 2、if 语句三级补齐 1（共 76 题）；考纲 1–9 号知识点三个层级都有题。
- 所有程序阅读题的期望输出用编译器逐题实测；测试新增“1–9 号知识点每级至少 1 题”的约束。
- `npm run check` 通过、`npm test` 27/27 通过；Mac 后端已重启上线（本机和公网 health 200）。
- 静态发布完成：新 release `20261126T064710Z-0a951cf`，备份 `/etc/nginx/app-3000-858144-backups/20261126T064710Z-0a951cf.conf`，公网 14 项验收全过（首页/`/homework`、新旧哈希资源、404、health、作业 401）。
- 待补：while/循环嵌套/break-continue、二维数组、字符数组、作用域、文件开关、文件读写（这 7 个知识点目前 0 题，下拉里不会出现）；函数三个知识点各只有 1 题。

## GitHub 自动 Release
- 仓库勘查完成：目标为私有空仓库，默认分支名 `main`。
- 源码和 `v0.1.0` 已推送；首次 CI 发现遗漏了空的 hosting 模板。
- 修复发布子代理（预计 100 秒）：提交空的 hosting 模板，不改旧标签；分开推送 `main`、`v0.1.1`，验证标签构建和 Release 资产，不部署生产。

## 排位赛／晋级赛“不提交就退不出去”修复（12-15）

- 第一轮：服务端定期扫过期对局（启动时补处理停机期过期的对局）、新增 `POST /api/arena/surrender` 认输（鉴权、幂等、旧对局请求不影响新对局），前端加认输按钮。已上线（release `20261215T024527Z-0a951cfb9f08-3e998f87`），3 条旧排位对局自动结算。
- 真正的元凶：`lockTabs` 只要有一场未结束的排位对局**或晋级赛**，就禁用其他页签并强制拉回排位赛页；而晋级赛以前**没有任何超时或退出机制**（库里堆了 13 场 `status='play'`，最老的一场是十几小时前），学生写不出来就永远卡在那一页。
- 服务端：`promotions` 新增 `last` 列（启动自动迁移，旧行回填 `last=created`）；晋级赛 20 分钟无作答自动放弃（`PROMO_IDLE_MS`，可用 `ARENA_PROMO_IDLE_MS` 覆盖），`openPromotion()` 即时收尾 + `sweepExpired()` 周期扫描，按失败同规则 `stars=MAX(0,stars-1)`、`penalty+1`；新增 `POST /api/arena/promotion/leave`（主动放弃，同扣 1 星，幂等：无进行中场次返回 409）；`promotionAnswer` 对已结束场次给明确提示；`promotionView` 下发 `idleLeft`/`idleMs`。
- 前端：删掉 `lockTabs`（8 个页签的 `disabled` 和强制 `setTab("arena")`），改成未结束时页签栏下方提醒（离开不中断；排位赛 10 分钟未判定自动结算、晋级赛 20 分钟无作答自动放弃扣 1 星）+「回到对局」按钮；页签标题未结束时显示“排位赛·未结束”；离开本页时每 20 秒同步状态，结束即提示回来看结果；晋级赛面板新增「放弃晋级赛」按钮（带确认）。
- 测试：`tests/arena-ending.test.mjs` 新增主动放弃（扣星、幂等、结束后不能再交）与超时自动放弃（不误伤未超时场次）；`tests/platform.test.mjs` 新增放弃接口鉴权与星数用例，以及“不锁页 + 四个退出入口（取消匹配、认输、放弃晋级赛、回到对局）”源码守卫。`npm test` **35/35 通过**，`check`、`build` 通过。
- 上线：先把当时遗留的晋级赛按放弃收尾且**不扣星**（学生是被 bug 困住的，不做追溯扣星），再重启后端跑 `last` 列迁移，最后按 `deploy/sg-static.md` 发布新静态。数据备份 `data/backup-20261215-pre-promo-fix/classroom.sqlite`（md5 前8 位 `e7b9344e`，integrity ok）。
- 发布偏差：launchd 跑的不是工作树而是 `.deploy-state/releases/<id>` 快照，单纯 kickstart 不会加载新代码；已按快照方式从**未提交的工作树**生成 `20261215T075907Z-0a951cfb9f08-72d3dc00` 并切 `backend`/`frontend` 指针（回滚＝指回 `previous-backend` 再 kickstart）。新加坡新 release `20261215T080315Z-0a951cf`（nginx 备份同名）。
- 上线后复查：`promotions status='play'`=0、未结束 `arena_matches`=0、`promotions` 已有 `last` 列（53 行回填）；7 个当事人的 stars/penalty/tier/wins/losses 与修复前快照**逐字段一致**（全表 SUM(stars)=762、SUM(penalty)=41 未变）→ sweepExpired 没有二次扣星。

## README 与 GitHub 同步（12-15）

- 本地 `README.md`（项目文档，含学生数据，不推 GitHub）：§13 重写为“限时、认输与不锁页”（取消匹配／认输／不交自动收尾的真人 vs AI 差异、每 5 秒与启动时清扫）、晋级赛退出与 20 分钟无作答自动放弃、接口新增 `arena/surrender` 与 `arena/promotion/leave`、`promotions` 新增 `last` 列；§9 新增“表结构启动时自动补齐、含迁移的版本不要用旧 commit 回滚后端、launchd 跑的是发布快照及回滚方法”；§10 测试计数改为 35 项并列出新守卫。
- GitHub 镜像仓 `d8c9f5f “Add arena surrender and promotion idle sweep with tab unlock””`（`main`，`1a56a66..d8c9f5f`，已用 `git ls-remote` 核对），7 文件 +478/−59：`app/workspace.tsx`、`server/arena.mjs`、`server/db.mjs`、`server/index.mjs`、`tests/arena-ending.test.mjs`（新增）、`tests/platform.test.mjs`、镜像 `README.md`（+8 行去标识版：退出规则、`ARENA_MATCH_MS`/`ARENA_PROMO_IDLE_MS`、自动补列与回滚注意、35 项测试）。
- 镜像内验证（软链 node_modules，不重新装依赖）：`npm run check`、`npm run build`、`npm test` **35/35** 全绿；软链与构建产物已清理，提交后 `git status` 空。
- 隐私跳过：`tests/submissions.test.mjs` 的工作树版把测试账号换成了真实学号与姓名（15260401、15260402 等 13 处）→ 未同步，镜像保留脱敏版（只改 id/姓名，逻辑一致）；另按约定不动 `deploy/*`（镜像已有去标识版）、`homework/`、`*.rar/pdf`、作业与补录 md。已同步文件逐个 grep 域名/本地路径/学号/口令均无命中（只命中“王者”等段位名与环境变量名）。
- **CI 目前被账户额度堵住**：run `49552067406` 的 `build` job 0 步、`publish` skipped（作业根本没启动），annotation 原文为 “recent account payments have failed or your spending limit needs to be increased”。已 `gh run rerun --failed` 重试一次，同样 3 秒失败。需先到 GitHub → Settings → Billing & plans 恢复付款/调高额度，Actions 才会跑（也因此看不到之前那 2 个 Linux 用例的结果）。
- 待处（CI 恢复后）：那 2 个 Linux 用例——`server/index.mjs` 的 `HINTS` 只认 clang 的 ASCII 引号，gcc 用中文单引号 ‘ ’，导致 `implicit declaration of function ‘printf’`、`expected ‘;’ before` 等匹不上（只影响 Linux 开发/CI，线上是 macOS clang）；另一处是 `tests/submissions.test.mjs` 里 `runs >= 5` 的写死计数，应按实际返回 200 的次数推导预期。本地工作区仍有未提交改动（分支 `pi-agent`），而线上跑的是 `.deploy-state` 快照；需要精确回滚时先在本地仓提交一次。

- 目标：重写序号21机房公开课教案及独立学生任务书，实测分页与验收；预计4–6分钟。
