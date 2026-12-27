export type PostgresPoolMode =
  | 'supabase_transaction_pooler'
  | 'supabase_direct'
  | 'neon_postgres'
  | 'direct_postgres';

export interface PgPoolConfigResult {
  poolMode: PostgresPoolMode;
  isSupabasePooler: boolean;
  isSupabase: boolean;
  isNeon: boolean;
  wantsSsl: boolean;
  ssl: { rejectUnauthorized: boolean } | undefined;
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  query_timeout: number;
  /** Omitted on Supavisor/PgBouncer transaction pooler (port 6543) to avoid startup parameter errors. */
  statement_timeout?: number;
}

/**
 * Computes safe `pg.Pool` connection options for Supabase Transaction Pooler (Supavisor :6543),
 * Supabase direct Postgres, Neon serverless Postgres, or local Postgres.
 */
export function buildPgPoolOptions(
  connectionString: string,
  env: { PGSSLMODE?: string; PGSSL_REJECT_UNAUTHORIZED?: string } = {}
): PgPoolConfigResult {
  const url = (connectionString || '').trim();
  const isSupabasePooler =
    /pooler\.supabase\.com/i.test(url) || /:6543(\/|\?|$)/.test(url);
  const isSupabase = isSupabasePooler || /supabase\.(co|com)/i.test(url);
  const isNeon = /neon\.tech/i.test(url);
  const wantsSsl =
    /sslmode=require/i.test(url) ||
    isNeon ||
    isSupabase ||
    env.PGSSLMODE === 'require';

  const poolMode: PostgresPoolMode = isSupabasePooler
    ? 'supabase_transaction_pooler'
    : isSupabase
      ? 'supabase_direct'
      : isNeon
        ? 'neon_postgres'
        : 'direct_postgres';

  const rejectUnauthorized = isNeon
    ? env.PGSSL_REJECT_UNAUTHORIZED !== 'false'
    : env.PGSSL_REJECT_UNAUTHORIZED === 'true';

  const result: PgPoolConfigResult = {
    poolMode,
    isSupabasePooler,
    isSupabase,
    isNeon,
    wantsSsl,
    ssl: wantsSsl ? { rejectUnauthorized } : undefined,
    max: 10,
    idleTimeoutMillis: isSupabasePooler ? 20_000 : 30_000,
    connectionTimeoutMillis: isSupabasePooler ? 10_000 : 8_000,
    query_timeout: 10_000,
  };

  if (!isSupabasePooler) {
    result.statement_timeout = 10_000;
  }

  return result;
}
