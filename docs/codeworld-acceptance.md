# CodeWorld：本地验收记录

在 `feature/codeworld` 独立 worktree 执行，macOS 本机、Node 26.13.0、Chrome 159.0.8154.113（headless）。两脚本各自创建临时 SQLite 库并启动随机 loopback 端口；不读取生产库或部署配置. 测试结束回收进程、浏览器和数据库。

```sh
npm run check
npm run build
npm test
npm run lint
node deploy/codeworld-load.mjs 55 100
PLAYWRIGHT_CORE=/path/to/playwright-core CHROMIUM=/path/to/chrome node deploy/codeworld-browser.mjs
```

`check`、`build` 通过，`test` 87/87 通过。`lint` 仍报告 53 条仓库既有问题，本轮消除了 CodeWorld 新增 lint 错误；既有首屏 JS chunk 超过 500 kB 的构建提示仍在。

## 并发 HTTP 实测

每个阶段同时发出 55 或 100 个请求，使用独立账号；流程为登录、读取配置、领蛋、孵化、取题、正式提交、重放、读档。每人独立获得同一任务奖、重放无奖、读档可辨别账号；两个场景全部断言通过。首轮压测发现旧任务奖 key 只含题号，导致一个班只有首名通过者领奖；已修复并对旧流水补了回归测试。

| 并发学生 | 学生请求错误 | 登录 p95 | 正式判题 p95 | 重放 p95 | 读档 p95 | 服务进程空闲 / 采样峰值 RSS |
|---:|---:|---:|---:|---:|---:|---:|
| 55 | 0 / 440 | 348.6 ms | 19.6 ms | 11.7 ms | 6.5 ms | 75,024 / 144,656 KiB |
| 100 | 0 / 800 | 600.8 ms | 25.7 ms | 19.7 ms | 10.3 ms | 75,056 / 151,776 KiB |

RSS 每 75 ms 采样，不是精确峰值，也不等同于游戏长期单独常驻内存。以 100 人批次计，JSON 响应平均：配置 2,556 B、取全部任务 17,205 B、正式判题 1,098 B、重放 1,042 B、读档 505 B；不含 HTTP 头。脚本输出各阶段 p50/p95/p99、请求与响应字节，可复跑，不代表 100 台浏览器、代理链路或持续混合负载。

## 真实 Chrome 实测

教师开班、学生登录、领蛋/命名孵化、Worker 预览步进、触发 `feed` 动作、正式判题、重放无奖、刷新恢复、关班后访问返回 403，均通过。未进入 CodeWorld 时无其资源请求，预览动作没有 CodeWorld API 请求。

- 冷启动游戏 JS/CSS/Worker 的 Resource Timing 实测合计 **76,491 B**（含响应头、不含平台首屏）；哈希资产设置长期缓存后，六次重入任务并运行时 Worker 脚本的 Resource Timing `transferSize` 均为 **0 B**。
- 单宠物画布 2.506 s 内绘制 75 次（**29.92 次/秒**），绘制间隔 p95 **39 ms**。不是低配机房设备的显示帧率或长负载结果。
- 连续六次进入任务并开启 Worker，再返回宠物页：每次都收到 Worker close，活跃 Worker 回到 0，页面只剩宠物主画布。Chrome 渲染器 JS 堆 GC 后从 **5,982,532 B** 至 **6,250,100 B**，这是短周期回收证据，不是无泄漏证明或浏览器总内存（含 GPU/原生分配）的测量。

仍需：机房实机、前后台及低端设备长时间采样、代理压缩与缓存头实测、浏览器总内存与更长回收测试、现有平台与游戏混合流量。第一阶段画面仍为 Canvas 2D，非 Phaser；未做后续区域，未部署生产。
