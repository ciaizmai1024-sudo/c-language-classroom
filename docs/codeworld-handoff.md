# CodeWorld 交接（2026-12-27）

> 12-28 更新：GitHub 远端 `origin` = `https://github.com/ciaizmai1024-sudo/c-language-classroom`（私有）。已把 GitHub 原有 main（squashed 快照，含 CI workflow）与本地完整历史合并；`main` 与 `feature/codeworld` 均指向 `51bbf4b`，合并后本地实测 `check`/`build`/`npm test` 102/102 通过（需先 build；全套约 31s，给够超时）。GitHub Actions 当前因账户额度/付费问题未运行（非代码失败）。注意 main 快照带入了一些仓库杂物（`a.out`、`班级 1.zip`、`姚晓彤09.cpp`、xlsx 等），后续可单独清理；生产分支 `release/codeworld-pilot` 未动。

## 从哪里接手

| 用途 | 工作区与分支 | 最近已验证的业务提交 |
| --- | --- | --- |
| 功能开发 | `/Users/wubin/c-language-classroom-codeworld` · `feature/codeworld` | `2d187d6`（睡觉冷却），`8f2f3a0`（首课说明与内置函数声明） |
| 生产集成 | `/Users/wubin/c-language-classroom-codeworld-release` · `release/codeworld-pilot` | `c08ce2f`（睡觉冷却），`a7b49e3`（首课说明），`5f18d9a`（保留线上登录/工作台拆分及已有功能） |
| 生产控制目录 | `/Users/wubin/c-language-classroom-pi` · `pi-agent` | 含原有独立改动，**不要 stash、reset、切分支或全量提交这里的改动** |

`feature/codeworld` 和 `release/codeworld-pilot` 都有可运行源码，但工作台入口位置不同：前者在 `app/page.tsx`，后者在 `app/workspace.tsx`。后续开发可先提交到功能分支，再把明确的改动 cherry-pick 到发布分支，重新做集成验证。**不要把功能分支直接发到生产**，否则会覆盖已经上线的页面拆分及平台修复。可用 `git worktree list`、`git log` 和 `git status -sb` 核对状态，不要把本页的旧提交当成分支最新提交。

## 当前行为和代码入口

- `lib/codeworld/interpreter.mjs` + `app/codeworld/preview.worker.ts`：浏览器执行受限 C 子集，Worker 只输出执行事件。正式判题走 `lib/codeworld/grader.mjs`，服务端拿官方用例重跑，不信客户端预览结果。不要将 CodeWorld 接入宿主 `/api/run`/竞技原生运行；现有路径没有通过不可信代码隔离验收。
- `lib/codeworld/tasks.mjs`：24 课、111 个用例。首课「饿了才吃饭」明确给出 `food`、`feed();`，预览对照 2/3。模板中 `void feed(void);` 只是声明；语法目前只特许这一条内置函数声明，**不支持**用户定义函数。题目说明和模板更新未改变旧判分标准或清空进度。
- `server/codeworld.mjs`、`server/migrations.mjs`、`app/codeworld/api.ts`：存档、班级开关、宠物动作、教师管理与奖励。学生身份来自会话；任务奖按学生与试题幂等，兼容旧流水。
- 睡觉规则：`codeworld_action_log` 中最近一次成功 `sleep` 起算滚动 24 小时。服务端同事务检查时间和写入动作，过早重试返回 409，唤醒不重置；已存在的日志自动纳入。`sleepAvailableAt` 为活动冷却的结束毫秒值或 `null`，界面显示北京时间并禁用对应按钮；客户端时间仅供展示。教学 `sleep()` 预览不写库。未加新字段或迁移。
- 当前渲染是 Canvas 2D，不是 Phaser。详细架构及 API：`codeworld-audit.md`、`codeworld-language.md`、`codeworld-backend.md`、`codeworld-acceptance.md`。

## 验证命令与最近结果

在选定的 **CodeWorld worktree** 执行，不要使用生产库或沿用生产 `.env`：

```sh
npm run check
npm run build
npm test                 # 要先 build；静态产物测试读 dist-local
npm run lint
node deploy/codeworld-load.mjs 55 100
PLAYWRIGHT_CORE=/path/to/playwright-core CHROMIUM=/path/to/chrome node deploy/codeworld-browser.mjs
```

功能分支冷却版：89/89；发布分支同版：98/98，Chrome 本机流程通过，含入睡、按钮冷却、唤醒不解除、刷新仍冷却。测试验证并发入睡只有一次成功、冷却期读档一致、其他学生独立计时、24 小时到期可重新入睡。功能分支 lint 仍有 53 条既有错误，本轮无 CodeWorld 新增错误。55/100 账号为先前版本的本机 HTTP 批次，不是 55/100 浏览器、生产压测或机房实机数据；后续性能修改须复测。

## 生产与回滚

- 当前上线版本 `20261227T024019Z-c08ce2f9e73c-a1fd126a`，业务提交 `c08ce2f`。公网为 `http://858144.xyz:3000/`，前端由远端 Nginx 静态分发，API 到 Mac 的 `com.classroom.c-language` launchd。发布后已验证首页及哈希资产内容、缓存头、API 健康和匿名拦截；本次未改线上班级设置。不能假设所有真实班级当前都关闭。
- Mac `.deploy-state/backend` 与 `.deploy-state/frontend` 是指向版本快照的软链接。每个已发布快照内有 `published`、`previous-backend`、`previous-frontend`、`previous-public.html`、`assets.list`。上次一致性备份见快照内 `pre-migration-backup`，不要把 SQLite、`.env` 或 `homework/` 上传到静态站。生产数据不随代码回滚，普通回滚不执行 down migration，也不恢复整库。
- 先读生产工作区的 `deploy/sg-static.md` 和发布分支的 `deploy/sg-release.sh`。两个 CodeWorld 版本使用受保护的一次性发布步骤；上一版 `/tmp/codeworld-cooldown-apply.sh` 若仍在只用于审阅，它锁定旧 SHA、不是下次发布入口。通用 `deploy/update.sh` 的旧资源文件名校验可能拒绝 `preview.worker-*.js`，也会拒绝数据库结构变更；**不要绕过这些护栏直接发布**。下一次可先完善通用发布脚本，增加带点哈希文件名和回滚覆盖，并用临时库与独立端口验证。
- 后续发布必须另有明确授权：记录当前 Mac 指针和远端 Nginx root，先在副本上验证迁移并做 SQLite 一致性备份，再分阶段上传静态快照、切换、验证。切换失败按本次发布记录仅回退本次变更，保留已有游戏和课堂数据。远端 Nginx 发布脚本保留上一代哈希资产，避免公网在用页面加载不到 Worker；Mac 直连的跨版本静态兼容仍待验证。

## 建议下一项工作（按优先级）

1. 收敛通用发布脚本与热更新兼容性，补验证旧标签页和 Worker 分包跨版本加载；不要为验收修改正在使用的班级或学生账号。
2. 继续课堂可用性：补教师点选发布任务、健康/亲密度、成就与知识点解锁。先确认教学设计与存档兼容，再实现；这些没有完成。现有竞技、作业、考试未接游戏奖励。
3. 补机房电脑实测：混合课堂/游戏流量、长时间 FPS、总浏览器内存、生产反代压缩及多轮回收。当前 Canvas 方案先保留，若换 Phaser，先比较首屏、资源、内存和低配帧率；农场、矿洞、建筑和广场留后续阶段。
