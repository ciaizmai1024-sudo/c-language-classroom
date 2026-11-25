#!/usr/bin/env bash
# Build a committed snapshot on the classroom Mac, then publish to Mac + Singapore.
set -Eeuo pipefail
umask 077
usage() { printf 'Usage: %s [--check|--apply] [git-ref]\nDefault: --check HEAD (build and test only).\n' "$0"; }
case ${1:---check} in
  -h|--help) usage; exit 0 ;;
  --check|--apply) mode=${1:---check} ;;
  *) usage >&2; exit 2 ;;
esac
[[ $# -le 2 ]] || { usage >&2; exit 2; }
export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:$PATH"
root=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$root"
ref=$(git rev-parse --verify --end-of-options "${2:-HEAD}^{commit}")
state=$root/.deploy-state
host=${CLASSROOM_SSH_TARGET:-}
origin=${CLASSROOM_PUBLIC_ORIGIN:-}
if [[ $mode == --apply && ( -z $host || $host == -* || -z $origin ) ]]; then
  echo "Set CLASSROOM_SSH_TARGET and CLASSROOM_PUBLIC_ORIGIN before --apply." >&2
  exit 2
fi
service=gui/$(id -u)/com.classroom.c-language
limit=$(command -v timeout || command -v gtimeout) || { echo '需要 GNU timeout（brew install coreutils）' >&2; exit 1; }
fail() { echo "$*" >&2; exit 1; }
sg() {
  "$limit" "$1" ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=8 \
    -o ServerAliveInterval=4 -o ServerAliveCountMax=2 "$host" "${@:2}"
}
get() { curl --noproxy '*' --silent --show-error --fail --connect-timeout 6 --max-time 45 "$@"; }
point() {
  local name=$1 target=$2
  if [[ -z $target ]]; then
    [[ ! -L $state/$name ]] || rm "$state/$name"
    return
  fi
  ln -s "$target" "$state/.$name.$id"
  node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$state/.$name.$id" "$state/$name"
}
healthy() {
  local i
  for i in {1..12}; do
    if curl --noproxy '*' --silent --fail --max-time 2 http://127.0.0.1:3000/api/health | grep -q '"ok":true'; then return 0; fi
    sleep 1
  done
  return 1
}

mkdir -p "$state/releases"
lock=$state/update.lock
id=$(date -u +%Y%m%dT%H%M%SZ)-${ref:0:12}-$(openssl rand -hex 4)
mkdir "$lock" 2>/dev/null || fail "已有更新在运行；确认没有更新进程后再检查 $lock"
work=$state/.build-$id
release=$state/releases/$id
old_back= old_front= restart=0 local_back=0 local_front=0 remote_pending=0 success=0
cleanup() {
  local rc=$?
  trap - EXIT
  trap '' INT TERM
  set +e
  if [[ $mode == --apply && $success == 0 ]]; then
    if (( remote_pending )); then
      if ! sg 65 bash -s -- rollback "$id" < "$root/deploy/sg-release.sh" ||
        ! get --compressed "$origin/" | cmp -s "$release/previous-public.html" -; then
        echo "远端自动回滚未确认；请检查 Nginx 备份 $id.conf" >&2
      fi
    fi
    if (( local_front )); then point frontend "$old_front" || echo 'Mac 前端指针恢复失败' >&2; fi
    if (( local_back )); then
      if ! point backend "$old_back" || ! "$limit" 20 launchctl kickstart -k "$service" || ! healthy; then
        echo 'Mac 后端回滚或健康检查失败，请立即检查 launchd。' >&2
      fi
    fi
  fi
  rm -rf "$work"
  rm -f "$state/.backend.$id" "$state/.frontend.$id"
  rmdir "$lock"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$work"
printf '检查 %s (%s)\n' "$ref" "$mode"
git archive "$ref" | tar -xf - -C "$work"
(
  cd "$work"
  # Do not inherit production DB/model/port settings into checkout tests.
  clean=(env -i "HOME=$HOME" "PATH=$PATH" "TMPDIR=${TMPDIR:-/tmp}" "LANG=en_US.UTF-8")
  if [[ -f /opt/homebrew/etc/ca-certificates/cert.pem ]]; then
    clean+=("NODE_EXTRA_CA_CERTS=/opt/homebrew/etc/ca-certificates/cert.pem")
  fi
  "${clean[@]}" "$limit" 300 npm ci --no-audit --no-fund
  "${clean[@]}" "$limit" 60 npm run check
  "${clean[@]}" "$limit" 60 npm run build
  "${clean[@]}" "$limit" 120 npm test
  [[ -s dist-local/index.html && -d dist-local/assets ]]
  [[ -z $(find dist-local ! -type d ! -type f -print) ]]
  : > assets.list
  for asset in dist-local/assets/*; do
    name=${asset##*/}
    [[ -f $asset && $name =~ ^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$ ]]
    printf '%s\n' "$name" >> assets.list
  done
)
if [[ $mode == --check ]]; then
  echo '构建与测试通过；未改线上服务。'
  exit 0
fi

# The live launchd job invokes this bootstrap from the Mac checkout.
[[ $(uname -s) == Darwin ]] || fail '请在运行课堂 Node 的 Mac 上执行 --apply。'
launchctl print "$service" >/dev/null || fail '找不到课堂 launchd 服务。'
cmp -s "$root/deploy/start.sh" "$work/deploy/start.sh" || fail '当前 Mac 的 deploy/start.sh 与所选提交不一致。'
grep -q CLASSROOM_DEPLOY_DIST "$work/server/index.mjs" || fail '所选提交早于一键部署支持版本。'
old_back=$(readlink "$state/backend" || true)
old_front=$(readlink "$state/frontend" || true)
for name in backend frontend; do
  [[ ! -e $state/$name || -L $state/$name ]] || fail "不是部署指针：$state/$name"
done
active=${old_back:-$root}
for file in server/db.mjs server/init.mjs; do
  if [[ -z $old_back ]] && ! git diff --quiet HEAD -- "$file"; then
    fail "$file 有未提交变更；首次接管前请先确认实际运行的数据库版本。"
  fi
  cmp -s "$active/$file" "$work/$file" || fail "$file 发生变更；请单独安排数据库迁移和备份。"
done
if [[ -z $old_back ]] || ! diff -qr "$active/server" "$work/server" >/dev/null ||
  ! cmp -s "$active/package-lock.json" "$work/package-lock.json" || ! cmp -s "$active/package.json" "$work/package.json"; then
  restart=1
fi
healthy || fail 'Mac 当前服务不健康，未上线。'
get "$origin/api/health" >/dev/null
get --compressed "$origin/" > "$work/previous-public.html"

# Keep a local snapshot, and send only public build output (never source/DB/.env).
mv "$work" "$release"
printf '%s\n' "$old_back" > "$release/previous-backend"
printf '%s\n' "$old_front" > "$release/previous-frontend"
remote_base=/var/www/c-language-classroom/releases
remote_stage=$remote_base/.$id.staging
(
  cd "$release"
  tar --no-xattrs -cf - dist-local assets.list
) | sg 90 "set -eu; umask 022; install -d -m 0755 '$remote_base'; test ! -e '$remote_base/$id'; mkdir -m 0755 '$remote_stage'; tar --no-same-owner -xf - -C '$remote_stage'; mv '$remote_stage/dist-local' '$remote_stage/dist'; chmod -R a+rX,go-w '$remote_stage'; test -s '$remote_stage/dist/index.html'; mv -T '$remote_stage' '$remote_base/$id'"

local_front=1
point frontend "$release"
if (( restart )); then
  local_back=1
  point backend "$release"
  "$limit" 20 launchctl kickstart -k "$service"
  healthy || fail '新版 Mac 后端健康检查失败。'
fi
remote_pending=1
sg 65 bash -s -- switch "$id" < "$root/deploy/sg-release.sh"
get --compressed "$origin/" | cmp -s "$release/dist-local/index.html" - || fail '公网首页不等于发布产物。'
while IFS= read -r asset; do
  headers=$(get -I "$origin/assets/$asset") || fail "公网资源验证失败：$asset"
  grep -Eiq '^Cache-Control:.*immutable' <<< "$headers" || fail "资源缓存头不正确：$asset"
done < "$release/assets.list"
get "$origin/api/health" | grep -q '"ok":true' || fail '公网 API 健康检查失败。'
for path in /api/me /homework/example.pdf; do
  status=$(curl --noproxy '*' --silent --show-error --connect-timeout 6 --max-time 15 -o /dev/null -w '%{http_code}' "$origin$path")
  [[ $status == 401 ]] || fail "匿名请求 $path 应为 401，实际：$status"
done
printf '%s\n' "$id" > "$release/published"
success=1
printf '上线成功：%s，Mac 后端重启：%s\n' "$id" "$restart"
