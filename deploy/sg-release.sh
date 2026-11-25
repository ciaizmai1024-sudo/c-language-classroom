#!/usr/bin/env bash
# Run via SSH on the classroom VPS. Only this vhost is changed.
set -euo pipefail
umask 022
action=${1:?missing action}
id=${2:?missing release ID}
[[ $id =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}-[0-9a-f]{8}$ ]]
base=/var/www/c-language-classroom/releases
site=/etc/nginx/sites-available/c-language-classroom
backups=/etc/nginx/c-language-classroom-backups
next=$base/$id/dist
backup=$backups/$id.conf
install -d -m 0700 "$backups"
exec 9>"$backups/update.lock"
flock -w 20 9

current_root() {
  local root
  root=$(awk '$1=="root" && $2 ~ /^\/var\/www\/c-language-classroom\/releases\/[^\/]+\/dist;$/ { sub(/;$/, "", $2); print $2 }' "$site")
  [[ -n $root && $root != *$'\n'* ]] || return 1
  printf '%s\n' "$root"
}
restore() {
  local tmp
  tmp=$(mktemp "${site}.restore.XXXXXX") || return 1
  if ! cp -p "$backup" "$tmp" || ! mv -fT "$tmp" "$site"; then
    rm -f "$tmp"
    return 1
  fi
  nginx -t && systemctl reload nginx
}
case $action in
  switch)
    old=$(current_root)
    [[ -d $old/assets && -s $next/index.html && -s ${next%/dist}/assets.list && ! -e $backup && $old != "$next" ]]
    # Copy one previous generation only. The first deployment predates manifests.
    if [[ -f ${old%/dist}/assets.list ]]; then
      mapfile -t keep < "${old%/dist}/assets.list"
    else
      mapfile -t keep < <(find "$old/assets" -maxdepth 1 -type f -printf '%f\n')
    fi
    for file in "${keep[@]}"; do
      [[ $file =~ ^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$ && -f $old/assets/$file ]]
      if [[ -e $next/assets/$file ]]; then
        cmp -s "$old/assets/$file" "$next/assets/$file" || { echo "Asset fingerprint collision: $file" >&2; exit 1; }
      else
        cp -p "$old/assets/$file" "$next/assets/$file"
      fi
    done
    tmp=$(mktemp "${site}.update.XXXXXX")
    trap 'rm -f "$tmp"' EXIT
    cp -p "$site" "$backup"
    cp -p "$site" "$tmp"
    awk -v old="$old;" -v new="$next;" '
      $1=="root" && $2==old { sub(/\/var\/www\/c-language-classroom\/releases\/[^\/]+\/dist;/, new); n++ }
      { print }
      END { if (n != 1) exit 1 }
    ' "$site" > "$tmp"
    mv -fT "$tmp" "$site"
    if ! (nginx -t && systemctl reload nginx); then
      restore || echo 'Nginx rollback failed; manually restore the saved configuration.' >&2
      exit 1
    fi
    ;;
  rollback)
    # Only revert our own switch; another release must not be undone.
    old=$(current_root)
    if [[ $old == "$next" ]]; then
      test -f "$backup"
      restore
    elif [[ -f $backup ]] && cmp -s "$site" "$backup"; then
      # A previous attempt may have restored the file but failed to reload.
      nginx -t && systemctl reload nginx
    fi
    ;;
  *) exit 2 ;;
esac
