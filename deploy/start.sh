#!/bin/zsh
# C 语言学习室：开机服务入口（由 launchd 调用）
cd /Users/wubin/c-language-classroom-pi || exit 1
export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/bin:/bin:/usr/sbin:/sbin"
# 本机的 node TLS 需要 Homebrew CA 证书包，否则 https 模型接口会报证书错误。
[ -f /opt/homebrew/etc/ca-certificates/cert.pem ] && export NODE_EXTRA_CA_CERTS=/opt/homebrew/etc/ca-certificates/cert.pem

# 首次运行创建教师账号；已存在时保留现有账号。
/opt/homebrew/bin/node --env-file-if-exists=.env server/init.mjs || exit 1

# exec 让网页服务成为本服务进程本身，便于 launchd 停止与守护。
exec /opt/homebrew/bin/node --env-file-if-exists=.env server/index.mjs
