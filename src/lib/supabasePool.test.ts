import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPgPoolOptions } from './supabasePool.ts';

test('buildPgPoolOptions detects Supabase Supavisor transaction pooler on port 6543', () => {
  const cfg = buildPgPoolOptions(
    'postgresql://postgres.gopneeeggqqsyahbrgvr:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres'
  );
  assert.equal(cfg.poolMode, 'supabase_transaction_pooler');
  assert.equal(cfg.isSupabasePooler, true);
  assert.equal(cfg.isSupabase, true);
  assert.equal(cfg.wantsSsl, true);
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
  assert.equal(cfg.statement_timeout, undefined);
  assert.equal(cfg.query_timeout, 10_000);
});

test('buildPgPoolOptions respects explicit PGSSL_REJECT_UNAUTHORIZED=true for Supabase', () => {
  const cfg = buildPgPoolOptions(
    'postgresql://postgres.gopneeeggqqsyahbrgvr:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
    { PGSSL_REJECT_UNAUTHORIZED: 'true' }
  );
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
});

test('buildPgPoolOptions keeps strict TLS and statement_timeout for Neon Postgres', () => {
  const cfg = buildPgPoolOptions(
    'postgresql://user:pass@ep-cool.neon.tech/kollur?sslmode=require'
  );
  assert.equal(cfg.poolMode, 'neon_postgres');
  assert.equal(cfg.isSupabasePooler, false);
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
  assert.equal(cfg.statement_timeout, 10_000);
});

test('buildPgPoolOptions disables SSL for local Postgres without sslmode=require', () => {
  const cfg = buildPgPoolOptions('postgresql://localhost:5432/kollur');
  assert.equal(cfg.poolMode, 'direct_postgres');
  assert.equal(cfg.wantsSsl, false);
  assert.equal(cfg.ssl, undefined);
  assert.equal(cfg.statement_timeout, 10_000);
});
