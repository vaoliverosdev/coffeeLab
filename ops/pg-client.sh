# Use matching client binaries even on runners with older PostgreSQL packages.
pg_client() {
    if [[ -n ${PG_IMAGE:-} ]]; then
        docker run --rm -i --network host -e PGHOST -e PGPORT -e PGDATABASE -e PGUSER \
          -e PGPASSWORD -e PGSSLMODE -e PGSSLROOTCERT \
          -v /etc/ssl/certs/ca-certificates.crt:/etc/ssl/certs/ca-certificates.crt:ro \
          "$PG_IMAGE" "$@"
    else
        "$@"
    fi
}
