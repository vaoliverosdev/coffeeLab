#!/usr/bin/env bash
# PostgreSQL environment variables keep credentials out of command arguments.
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGUSER:?}" "${PGDATABASE:?}" "${AGE_RECIPIENT:?}"
export PGSSLMODE="${PGSSLMODE:-verify-full}"
dir=$(mktemp -d)
trap 'rm -f "$dir/backup.age"; rmdir "$dir"' EXIT
source "$(dirname "$0")/pg-client.sh"
pg_client pg_dump -w -Fc --no-owner --no-acl | age -r "$AGE_RECIPIENT" -o "$dir/backup.age"
test -s "$dir/backup.age"
if [[ ${1:-} == --local ]]; then
    : "${2:?encrypted output path}"
    (set -C; cat "$dir/backup.age" > "$2")
    exit 0
fi
: "${BACKUP_BUCKET:?}"
key="coffee-lab/$(date -u +%Y/%m/%d/%H%M%S)-$(cat /proc/sys/kernel/random/uuid).dump.age"
aws s3 cp "$dir/backup.age" "s3://$BACKUP_BUCKET/$key" --only-show-errors --checksum-algorithm SHA256
echo "Encrypted backup uploaded: $key"
