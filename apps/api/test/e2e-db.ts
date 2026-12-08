/**
 * The e2e suite runs against its own database (default erp_e2e on the docker-compose Postgres) and empties it at the
 * start of every run. The name must end in _e2e so a misconfigured URL can never wipe the dev or a real database.
 */
export function e2eDatabaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL || 'postgresql://erp:erp@localhost:5433/erp_e2e';
  const name = new URL(url).pathname.replace(/^\//, '');
  if (!/^[a-z0-9_]+_e2e$/.test(name)) {
    throw new Error(`E2E database name must end in "_e2e" (got "${name}"); the suite deletes all rows in it.`);
  }
  return url;
}

export function e2eDatabaseName(): string {
  return new URL(e2eDatabaseUrl()).pathname.replace(/^\//, '');
}
