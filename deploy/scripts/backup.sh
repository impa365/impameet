#!/bin/sh
# Encrypted backup of one IMPA Meet stack: Postgres dump, service specs, the applied
# migrations and the Swarm secrets, sent through GPG to a public key. The private key stays
# offline; whoever holds it can read everything, so keep it in a vault.
# BACKUP_SECRETS=0 leaves the secrets out.
#
# One-time setup:
#   gpg --import backup-public.asc          # public key on the server, root only
#   BACKUP_RECIPIENT=backup@example.com
#
# Usage:
#   BACKUP_RECIPIENT=backup@example.com sh deploy/scripts/backup.sh
#
# The temporary files live in /dev/shm (memory) when available. The output is a
# single .tar.gz.gpg; only .gpg files older than RETENTION_DAYS are deleted.
set -eu

stack="${STACK_NAME:-meet}"
recipient="${BACKUP_RECIPIENT:?set BACKUP_RECIPIENT to the GPG public key e-mail}"
out_dir="${BACKUP_DIR:-/root/backups}"
retention="${RETENTION_DAYS:-14}"
stamp="$(date -u +%Y%m%d-%H%M%S)"
out="$out_dir/$stack-$stamp.tar.gz.gpg"

command -v gpg >/dev/null 2>&1 || { echo "gpg is required" >&2; exit 1; }
gpg --list-keys "$recipient" >/dev/null 2>&1 || {
  echo "GPG public key for $recipient is not imported" >&2
  exit 1
}

mkdir -p "$out_dir"
chmod 700 "$out_dir"
umask 077
tmp="$(mktemp -d /dev/shm/impameet-backup.XXXXXX 2>/dev/null || mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

platform="$(docker ps -q -f "name=${stack}_platform.1" | head -1)"
postgres="$(docker ps -q -f "name=${stack}_postgres.1" | head -1)"
if [ -z "$platform" ] || [ -z "$postgres" ]; then
  echo "containers ${stack}_platform.1 / ${stack}_postgres.1 not found" >&2
  exit 1
fi

db="$(docker exec "$platform" node -e "const fs=require('fs');const u=new URL(fs.readFileSync(process.env.DATABASE_URL_FILE,'utf8').trim());console.log(u.pathname.slice(1))")"
user="$(docker exec "$platform" node -e "const fs=require('fs');const u=new URL(fs.readFileSync(process.env.DATABASE_URL_FILE,'utf8').trim());console.log(u.username)")"

echo "== $stack $stamp (db=$db user=$user)"
docker exec "$postgres" pg_dump -U "$user" -d "$db" -Fc > "$tmp/db.dump"
# Service specs expose names, images and secret references, never secret values.
# shellcheck disable=SC2046
docker service inspect $(docker service ls --filter "name=${stack}_" -q) > "$tmp/services.json"
docker exec "$postgres" psql -U "$user" -d "$db" -At \
  -c "select name from schema_migrations order by name" > "$tmp/migrations.txt"

# Secrets are read from the running containers: the manager API never returns their values.
# Without the platform encryption key a restored database cannot open the saved provider keys.
# Each container is read as its own user, because with every capability dropped not even
# root can open another user's secret.
if [ "${BACKUP_SECRETS:-1}" = 1 ]; then
  mkdir "$tmp/secrets"
  for c in $(docker ps -q -f "label=com.docker.stack.namespace=$stack"); do
    docker exec "$c" sh -c 'ls /run/secrets/* >/dev/null 2>&1' || continue
    service="$(docker inspect -f '{{index .Config.Labels "com.docker.swarm.service.name"}}' "$c")"
    docker exec "$c" tar -C /run/secrets -cf - . > "$tmp/secrets/$service.tar"
  done
  captured="$(for t in "$tmp"/secrets/*.tar; do tar -tf "$t"; done | sed 's|^\./||')"
  # Every secret a service declares must be in the archive.
  # shellcheck disable=SC2046
  for name in $(docker service inspect \
    -f '{{range .Spec.TaskTemplate.ContainerSpec.Secrets}}{{.File.Name}} {{end}}' \
    $(docker service ls -q -f "label=com.docker.stack.namespace=$stack")); do
    echo "$captured" | grep -qx "$name" || {
      echo "secret $name was not captured" >&2
      exit 1
    }
  done
fi

tar czf - -C "$tmp" . | gpg --batch --yes --trust-model always \
  --recipient "$recipient" --encrypt > "$out"
[ -s "$out" ] || { echo "empty backup" >&2; exit 1; }

echo "== wrote $out"
ls -lh "$out"
find "$out_dir" -maxdepth 1 -name "$stack-*.tar.gz.gpg" -mtime "+$retention" -delete
