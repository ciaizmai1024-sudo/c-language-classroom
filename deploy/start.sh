#!/bin/zsh
# C 语言学习室：开机服务入口（由 launchd 调用）
cd /Users/wubin/c-language-classroom-pi || exit 1
export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/bin:/bin:/usr/sbin:/sbin"
# 本机的 node TLS 需要 Homebrew CA 证书包，否则 https 模型接口会报证书错误。
[ -f /opt/homebrew/etc/ca-certificates/cert.pem ] && export NODE_EXTRA_CA_CERTS=/opt/homebrew/etc/ca-certificates/cert.pem

# 由 update.sh 切换源码指针；工作目录不变，.env、数据库、作业仍在原处。
if [ -L .deploy-state/backend ]; then
  release=${PWD}/.deploy-state/backend
  release=${release:A}
  [ -f "$release/server/index.mjs" ] || exit 1
  export CLASSROOM_DEPLOY_DIST="$PWD/.deploy-state/frontend/dist-local"
else
  release=$PWD
fi

# 首次运行创建教师账号；已存在时保留现有账号。
/opt/homebrew/bin/node --env-file-if-exists=.env "$release/server/init.mjs" || exit 1

# exec 让网页服务成为本服务进程本身，便于 launchd 停止与守护。
exec /opt/homebrew/bin/node --env-file-if-exists=.env "$release/server/index.mjs"
