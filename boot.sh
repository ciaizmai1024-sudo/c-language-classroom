#!/bin/zsh
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export HOST="0.0.0.0"
if ! command -v node >/dev/null; then
 echo '请先安装 Node.js 22.13 或更新版本。'; read; exit 1
fi
node --env-file-if-exists=.env server/init.mjs || exit 1
if [[ ! -f dist-local/index.html ]]; then
 echo '请先在项目目录执行 npm ci 和 npm run build。'; read; exit 1
fi
echo '关闭此终端或按 Ctrl+C 即停止网页服务。'
echo '教师初始密码见 data/首次登录.txt。配置 oMLX 请编辑 .env。'
node --env-file-if-exists=.env server/index.mjs
read
