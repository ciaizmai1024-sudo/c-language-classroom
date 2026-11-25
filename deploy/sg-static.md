# Mac 与 Nginx 静态分流

仓库中的部署文件是模板。现有实例的站点路径、账号和访问地址保存在管理员的本地配置中，不应提交。GitHub Actions 不部署生产。

- 在运行课堂 Node 的 Mac 上，用 `./deploy/update.sh --check <提交或标签>` 在临时目录构建并测试已提交的代码。
- `deploy/com.classroom.c-language.plist` 是 launchd 模板，安装前须替换路径占位符。
- 仅授权运维人员可执行 `--apply`。先通过本地配置提供 `CLASSROOM_SSH_TARGET` 和 `CLASSROOM_PUBLIC_ORIGIN`，确认脚本中的示例 Nginx 路径与目标配置一致。不要直接用模板覆盖现有站点配置。
- Nginx 仅提供生成的 HTML、图标和带指纹的静态资源；API 和作业下载转发至课堂服务，不使用共享缓存。不得把仓库、数据库、作业或 `.env` 置于静态目录。
- 正式切换前备份配置和数据，保留上一版静态产物；检查 `nginx -t`、健康接口、匿名访问限制和静态资源。失败时恢复上一版配置和指针，再验证服务。数据库迁移与回滚须单独安排。
