import postgres from 'postgres';

type Row = Record<string, unknown>;
type Sql = ReturnType<typeof postgres>;

let sql: Sql | null = null;

/** One small connection pool per warm function instance (Neon pooled endpoint in production, local Postgres in dev). */
function getSql() {
  if (!sql) {
    // DATABASE_URL (local .env, or set by hand) wins; NETLIFY_DATABASE_URL is injected by the Netlify/Neon integration
    const url = process.env.DATABASE_URL ?? process.env.NETLIFY_DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL / NETLIFY_DATABASE_URL is not set');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    sql = postgres(url, {
      max: 3,
      idle_timeout: 10,
      connect_timeout: 10,
      // Neon's pooler runs in transaction mode: named prepared statements must be off
      prepare: false,
      // Neon requires TLS (certificate verified); a local dev database usually doesn't offer it
      ssl: local ? false : { rejectUnauthorized: true },
      // BIGINT columns hold millisecond timestamps: read them as numbers, not strings
      types: { bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) } },
      onnotice: () => {},
    });
  }
  return sql;
}

/** Parameterized query ($1, $2… placeholders; values are never interpolated into the SQL text). */
export async function query<T extends Row = Row>(text: string, params: unknown[] = []) {
  await ensureSchema();
  return (await getSql().unsafe(text, params as never[])) as unknown as T[];
}

export async function one<T extends Row = Row>(text: string, params: unknown[] = []) {
  return (await query<T>(text, params))[0] ?? null;
}

type Q = <R extends Row>(text: string, params?: unknown[]) => Promise<R[]>;

/** Runs `fn` inside a transaction (rolled back if anything throws). */
export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  await ensureSchema();
  return (await getSql().begin(async t =>
    fn(async <R extends Row>(text: string, params: unknown[] = []) => (await t.unsafe(text, params as never[])) as unknown as R[]),
  )) as T;
}

/**
 * Idempotent schema, applied once per warm instance. Every statement is safe to re-run; future
 * columns are added with ADD COLUMN IF NOT EXISTS rather than a migration tool.
 *
 * Multi-household model: an account (first name + password) has one membership (`members` row, with its
 * own role) per household it belongs to. A session belongs to an account and points to the membership
 * currently selected on that device.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL,
  name_key TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS households (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  invite_code TEXT UNIQUE NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Europe/Paris',
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('resident','guest')),
  last_read_at BIGINT NOT NULL DEFAULT 0,
  selected_at BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  persistent BOOLEAN NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
-- One-off migration from one-household-per-person: each former member becomes an account with the same id,
-- and existing sessions are kept. Runs only while the old credential columns are still on "members".
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'members' AND column_name = 'password_hash') THEN
    INSERT INTO accounts (id, display_name, name_key, password_hash, failed_attempts, locked_until)
      SELECT id, display_name, name_key, password_hash, failed_attempts, locked_until FROM members
      ON CONFLICT DO NOTHING;
    ALTER TABLE members ADD COLUMN IF NOT EXISTS account_id UUID;
    ALTER TABLE members ADD COLUMN IF NOT EXISTS selected_at BIGINT NOT NULL DEFAULT 0;
    UPDATE members SET account_id = id WHERE account_id IS NULL;
    ALTER TABLE members ALTER COLUMN account_id SET NOT NULL;
    ALTER TABLE members ADD CONSTRAINT members_account_id_fkey FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
    ALTER TABLE members DROP COLUMN name_key, DROP COLUMN password_hash, DROP COLUMN failed_attempts, DROP COLUMN locked_until;

    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS account_id UUID;
    UPDATE sessions s SET account_id = m.account_id FROM members m WHERE m.id = s.member_id AND s.account_id IS NULL;
    DELETE FROM sessions WHERE account_id IS NULL;
    ALTER TABLE sessions ALTER COLUMN account_id SET NOT NULL;
    ALTER TABLE sessions ADD CONSTRAINT sessions_account_id_fkey FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
    ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_member_id_fkey;
    ALTER TABLE sessions ALTER COLUMN member_id DROP NOT NULL;
    ALTER TABLE sessions ADD CONSTRAINT sessions_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS members_household ON members (household_id);
CREATE UNIQUE INDEX IF NOT EXISTS members_account_household ON members (account_id, household_id);
CREATE INDEX IF NOT EXISTS sessions_member ON sessions (member_id);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account_id);
CREATE TABLE IF NOT EXISTS provisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  icon_emoji TEXT,
  custom_image_uri TEXT,
  status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','pink1','pink2','pink3','double','urgent')),
  consecutive_days INT NOT NULL DEFAULT 0,
  last_tap_date TEXT,
  status_since TEXT,
  tapped_by TEXT,
  double_tap_date TEXT,
  restocked_at BIGINT,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS provisions_household ON provisions (household_id);
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_household ON messages (household_id, created_at);
CREATE TABLE IF NOT EXISTS tap_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provision_id UUID NOT NULL REFERENCES provisions(id) ON DELETE CASCADE,
  member_name TEXT NOT NULL,
  taps INT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS tap_log_provision ON tap_log (provision_id);
-- Web Push: one row per subscribed device, attached to the membership selected on that device
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_member ON push_subscriptions (member_id);
-- Native apps register an Expo push token (kind 'expo', no Web Push keys)
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'web';
ALTER TABLE push_subscriptions ALTER COLUMN p256dh DROP NOT NULL;
ALTER TABLE push_subscriptions ALTER COLUMN auth DROP NOT NULL;
CREATE TABLE IF NOT EXISTS invite_failures (
  ip TEXT PRIMARY KEY,
  failures INT NOT NULL,
  window_start BIGINT NOT NULL
);
`;

let schemaReady: Promise<void> | null = null;

function ensureSchema() {
  schemaReady ??= getSql()
    .unsafe(SCHEMA)
    .then(() => undefined)
    .catch((e: unknown) => {
      schemaReady = null; // retry on the next request
      throw e;
    });
  return schemaReady;
}
