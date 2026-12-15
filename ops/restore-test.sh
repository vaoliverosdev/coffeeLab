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
pg_client psql -X -v ON_ERROR_STOP=1 -c "INSERT INTO users(email, name, hashed_password, email_verified, password_login_enabled, is_active) VALUES ('restore@example.invalid', 'Coffee Lab CI', 'disabled', false, false, false)"
bash ops/backup.sh --local "$dir/archive.age"
pg_client createdb coffee_recovery
age -d -i "$dir/key" "$dir/archive.age" | pg_client pg_restore -d coffee_recovery --exit-on-error --single-transaction --no-owner --no-acl
test "$(pg_client psql -XAt -d coffee_recovery -c "SELECT count(*) FROM users WHERE email='restore@example.invalid'")" = 1
test "$(pg_client psql -XAt -d coffee_recovery -c 'SELECT version_num FROM alembic_version')" = "$(pg_client psql -XAt -c 'SELECT version_num FROM alembic_version')"
DATABASE_URL=postgresql+psycopg://postgres:ci_only@127.0.0.1:5432/coffee_recovery python -m alembic check

# Verify adoption of an unversioned v18.43 installation in another scratch DB.
pg_client createdb coffee_legacy
DATABASE_URL=postgresql+psycopg://postgres:ci_only@127.0.0.1:5432/coffee_legacy python - <<'PY'
import main
from backend.database import Base, engine
from backend.bootstrap import migrate
from sqlalchemy import text
Base.metadata.create_all(engine)
with engine.begin() as db:
    for name in ['cafes','stock_movements','extraction_receipts','sensory_logs']:
        db.execute(text('DROP INDEX ix_'+name+'_lookup'))
    db.execute(text("INSERT INTO users(email,name,hashed_password,email_verified,password_login_enabled,is_active) VALUES ('legacy@example.invalid','Legacy','disabled',false,false,false)"))
migrate()
migrate()
with engine.begin() as db:
    assert db.scalar(text("SELECT count(*) FROM users WHERE name='Legacy'")) == 1
    assert db.scalar(text("SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname='ix_cafes_lookup'")) == 1
PY
