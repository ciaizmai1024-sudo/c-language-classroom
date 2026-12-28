# 新加坡静态分流（858144.xyz:3000）

当前 release：`20261215T080315Z-0a951cf`（上一版 `20261215T024527Z-0a951cfb9f08-3e998f87` 保留在原地，其中的旧哈希资源已合并进新 release；该 release 同时是一键部署 `update.sh --apply HEAD` 在 Mac 与 VPS 上的同名快照）。线上站点是 `/etc/nginx/sites-available/app-3000-858144`，由原有 `sites-enabled` 链接启用。切换前的备份都在 `/etc/nginx/app-3000-858144-backups/`（`20261125T141304Z-0a951cf-retry.conf`、`20261125T141304Z-0a951cf.conf`、`20261126T063034Z-0a951cf.conf`、`20261126T064710Z-0a951cf.conf`、`20261126T072631Z-0a951cf.conf`、`20261215T024527Z-0a951cfb9f08-3e998f87.conf`、`20261215T080315Z-0a951cf.conf`），不在 `sites-enabled` 内。

## 当前配置和边界

- `root /var/www/app-3000-858144/releases/20261215T080315Z-0a951cf/dist;` 指向独立的只读发布产物目录（对 Nginx worker 只读）。不要将仓库、账号数据、作业文件或 `.env` 放进静态根。
- `location ~ ^/(?:homework|index\.html)?$` 只匹配 `/`、`/homework`、`/index.html`，使用 `try_files /index.html @mac_fallback;`。HTML 返回 `Cache-Control: no-cache, no-store`，保留 Node 的 CSP、`nosniff`、`DENY` 和 `no-referrer`。`location = /favicon.svg` 使用 `try_files $uri @mac_fallback;`，不缓存。
- `location ^~ /assets/` 使用 `try_files $uri @asset_missing;`，成功响应返回 `Cache-Control: public, max-age=31536000, immutable`。`@asset_missing` 直接 `return 404;`，加 `Cache-Control: no-store`，不回落到 SPA。这里只放带内容指纹的文件；同名文件必须逐字节相同。
- 本站启用 `gzip on; gzip_vary on; gzip_min_length 256; gzip_proxied any; gzip_types application/javascript text/javascript text/css;`。
- 其余路径（含 `/api`、`/api/*`、`/homework/*`）走原 `location /`，不进入 SPA 或共享缓存。站点设 `proxy_cache off;`，Node 的 `Cache-Control: no-store` 照常返回。`@mac_fallback` 复用原代理块。保留 FRP 上游 `127.0.0.1:18002`、`Host $http_host`（含端口）、Upgrade/Connection 头、`proxy_buffering off`、3600 秒代理收发超时和 `client_max_body_size 50m`。

## 一键更新（推荐）

在运行课堂 Node 的 Mac 上，先把要发布的代码（含 `deploy/start.sh`、`deploy/update.sh`、`deploy/sg-release.sh`）提交到 Git。未提交的改动不会进入发布包，也不需要切换当前工作树：

```bash
./deploy/update.sh --check HEAD  # 只在本机临时目录安装依赖、检查、测试、构建
./deploy/update.sh --apply HEAD  # 同样先验收，成功后发布到 Mac 和新加坡
```

末尾 `HEAD` 可替换为要发布的提交 SHA 或标签。首次正式发布会重启 Mac 后端一次以接管版本；之后不涉及后端源码或依赖清单的发布不重启。应用仍以项目目录为工作目录，不会复制或覆盖现有 `.env`、SQLite 和 `homework/`。脚本拒绝自动发布 `server/db.mjs` 或 `server/init.mjs` 有变化的版本；此类发布需先做数据库备份并单独安排迁移。作业文件继续通过教师页面或 Mac 上的作业目录更新。

成功后会打印发布 ID。Mac 的发布快照位于 `.deploy-state/releases/`，新加坡备份位于 `/etc/nginx/app-3000-858144-backups/`。上线验收失败时会尝试恢复本次切换前的前后端；失去 SSH 连接或进程遭强制终止时不能保证自动回滚，应按下文手动检查。发布成功后要退回较早版本，可用 `--apply <已支持一键发布的旧提交>` 重新发布；不回滚数据库。不要删除当前前端或后端指针所指向的快照；旧快照需要定期手工清理。首次执行 `--apply` 建议在课间，避免后端重启打断进行中的 AI 对话。

## 手动发布（备用）

1. 使用已完成检查的 `dist-local`，复制到一个临时目录的 `dist/`；不要在主工作树重建旧版。只部署构建产物，不传源码及配置。保留前版 HTML 引用的所有哈希资源（含动态 chunks 和 CSS）；同名先 `cmp -s`，冲突中止。本次从独立 `git archive 0a951cf` 解包目录，软链原工作树 `node_modules` 后运行 `npm run build`，只合入生成的旧 `dist-local/assets/`，保留了 `index-4_WzJLdy.js`。后续优先从当前已发布的 `dist/assets/` 合并需要保留的旧文件，不复制旧 HTML。
2. 用未使用的 `release` ID 上传到同一父目录下的 `.$release.staging`，确认产物完整、无符号链接且只含预期文件。以下在 macOS Bash 中执行，`payload` 指向只含待上传 `dist/` 的临时目录。发布时不要并发修改该站点。

   ```bash
   set -e -o pipefail
   release="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)"
   sg() {
     timeout 30 ssh -o BatchMode=yes -o ConnectTimeout=7 \
       -o ServerAliveInterval=3 -o ServerAliveCountMax=2 root@858144.xyz "$@"
   }
   test -z "$(find "$payload/dist" ! -type f ! -type d -print)"
   tar --no-xattrs -C "$payload" -cf - dist | sg "bash -ceu '
     base=/var/www/app-3000-858144/releases
     install -d -m 0755 \"\$base\"
     test ! -e \"\$base/$release\"
     mkdir -m 0755 \"\$base/.$release.staging\"
     tar --no-same-owner -xf - -C \"\$base/.$release.staging\"
     chmod -R a+rX,go-w \"\$base/.$release.staging\"
     test -s \"\$base/.$release.staging/dist/index.html\"
     test -d \"\$base/.$release.staging/dist/assets\"
     mv -T \"\$base/.$release.staging\" \"\$base/$release\"
   '"
   ```

3. 在服务器上从现有站点生成临时配置，只改上述 `root` 一行。先用 `cp -p` 将原配置保存到 `/etc/nginx/app-3000-858144-backups/$release.conf`（备份目录 `0700`）；然后在 `sites-available` 内原子 `mv -fT` 替换站点文件。执行 `nginx -t && systemctl reload nginx`。不要覆盖已发布的 release 目录或原位修改产物；不要重启 Mac Node。
4. 从公网用 `curl --connect-timeout 5 --max-time 35` 验证；大 JS 在首次并发回归时 7 秒不够，超时也按失败回滚。本次通过项：

   | 请求 | 预期与实际 |
   | --- | --- |
   | `/`、`/homework` | 200，HTML 与待发文件逐字节相同，`no-cache`，CSP、`nosniff`、`DENY`、`no-referrer` |
   | `/assets/index-95gaiQ2_.js`、`/assets/workspace-CBwWhZi4.js`、`/assets/index-CcERdAGE.css`、`/assets/index-4_WzJLdy.js` | 200，`Content-Encoding: gzip`、`Vary: Accept-Encoding`、`immutable`；解压内容与发布文件一致 |
   | `/assets/__sg_static_missing__.js` | 404，`no-store` |
   | `/homework/0922%E4%BD%9C%E4%B8%9A.pdf` | 匿名 401，`no-store` |
   | `/api/health`、`/api/me` | 分别 200、匿名 401，均 `no-store` |

   资源用 GET 验证，例如：

   ```bash
   curl -fsS --connect-timeout 5 --max-time 35 --compressed \
     -H 'Accept-Encoding: gzip' -D /tmp/sg-js.headers -o /tmp/sg-js.body \
     http://858144.xyz:3000/assets/index-95gaiQ2_.js
   cmp /tmp/sg-js.body "$payload/dist/assets/index-95gaiQ2_.js"
   grep -Ei '^(HTTP/|content-type:|content-encoding:|vary:|cache-control:)' /tmp/sg-js.headers
   ```

5. `nginx -t`、reload 或公网验证任何一步失败，都立即用该次备份还原并平滑 reload（用上面的 `sg` 或等效带超时的 SSH 执行）。上线期间不要清理这次备份和原 release。

   ```bash
   # 在服务器上执行，backup 为本次切换前备份的绝对路径。
   site=/etc/nginx/sites-available/app-3000-858144
   restore=$(mktemp /etc/nginx/sites-available/.app-3000-858144.rollback.XXXXXX)
   cp -p "$backup" "$restore" && mv -fT "$restore" "$site" &&
     nginx -t && systemctl reload nginx
   ```
