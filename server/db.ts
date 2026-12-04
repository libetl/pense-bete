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
 */
const SCHEMA = `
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
  display_name TEXT NOT NULL,
  name_key TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('resident','guest')),
  last_read_at BIGINT NOT NULL DEFAULT 0,
  password_hash TEXT NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS members_household ON members (household_id);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  persistent BOOLEAN NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_member ON sessions (member_id);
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
