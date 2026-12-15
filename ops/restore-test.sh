#!/usr/bin/env bash
# Only for the ephemeral service defined in ci.yml.
set -euo pipefail
umask 077
source "$(dirname "$0")/pg-client.sh"
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGDATABASE=coffee_ci PGPASSWORD=ci_only PGSSLMODE=disable
dir=$(mktemp -d)
trap 'rm -f "$dir/key" "$dir/archive.age"; rmdir "$dir"' EXIT
age-keygen -o "$dir/key"
AGE_RECIPIENT=$(age-keygen -y "$dir/key")
export AGE_RECIPIENT
pg_client psql -X -v ON_ERROR_STOP=1 -c "INSERT INTO users(email, name, hashed_password, email_verified, password_login_enabled) VALUES ('restore@example.invalid', 'Coffee Lab CI', 'disabled', false, false)"
bash ops/backup.sh --local "$dir/archive.age"
pg_client createdb coffee_recovery
age -d -i "$dir/key" "$dir/archive.age" | pg_client pg_restore -d coffee_recovery --exit-on-error --single-transaction --no-owner --no-acl
test "$(pg_client psql -XAt -d coffee_recovery -c "SELECT count(*) FROM users WHERE email='restore@example.invalid'")" = 1
test "$(pg_client psql -XAt -d coffee_recovery -c 'SELECT version_num FROM alembic_version')" = "$(pg_client psql -XAt -c 'SELECT version_num FROM alembic_version')"
DATABASE_URL=postgresql+psycopg://postgres:ci_only@127.0.0.1:5432/coffee_recovery python -m alembic check
