import type { SqlClient } from "./sql";

/**
 * Forward-only schema migrations, embedded so the bundled API needs no files on disk.
 * Never edit a released migration: add a new version.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: "conversations, messages, handoffs, jobs, daily reports, leads view",
    sql: `
create table conversations (
  id                   text primary key,
  channel              text not null,
  customer_external_id text not null,
  customer_name        text not null,
  status               text not null,
  opened_at            timestamptz not null,
  last_message_at      timestamptz not null,
  handoff_reason       text,
  snapshot             jsonb not null,
  updated_at           timestamptz not null default now(),
  unique (channel, customer_external_id)
);
create index conversations_last_message_idx on conversations (last_message_at desc);

-- One row per message, for reporting (the aggregate itself is loaded from snapshot).
create table messages (
  conversation_id text not null references conversations (id) on delete cascade,
  id              text not null,
  direction       text not null check (direction in ('inbound', 'outbound')),
  sent_by         text,
  faq_id          text,
  text            text not null,
  sent_at         timestamptz not null,
  primary key (conversation_id, id)
);
create index messages_sent_at_idx on messages (sent_at);

create table handoffs (
  conversation_id text not null references conversations (id) on delete cascade,
  requested_at    timestamptz not null,
  reason          text not null,
  resolved_at     timestamptz,
  primary key (conversation_id, requested_at)
);
create index handoffs_requested_at_idx on handoffs (requested_at);

-- Durable job queue: workers claim rows with FOR UPDATE SKIP LOCKED.
create table jobs (
  id           uuid primary key default gen_random_uuid(),
  type         text not null,
  payload      jsonb not null default '{}',
  run_at       timestamptz not null,
  status       text not null default 'pending'
               check (status in ('pending', 'running', 'done', 'dead')),
  attempts     int not null default 0,
  locked_until timestamptz,
  dedupe_key   text not null unique,
  result       text,
  last_error   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index jobs_due_idx on jobs (run_at) where status in ('pending', 'running');

create table daily_reports (
  day          date primary key,
  data         jsonb not null,
  generated_at timestamptz not null
);

-- Marketing read model: one lead per conversation.
create view leads as
select
  c.id                   as conversation_id,
  c.channel,
  c.customer_name,
  c.opened_at            as first_contact_at,
  c.last_message_at,
  coalesce(
    array_agg(distinct m.faq_id collate "C") filter (
      where m.sent_by = 'bot' and m.faq_id is not null and left(m.faq_id, 2) <> '__'
    ),
    '{}'
  )                      as interests,
  case
    when c.handoff_reason is not null then 'needs_staff'
    when count(*) filter (where m.direction = 'inbound') >= 2
      or bool_or(m.direction = 'outbound' and m.sent_by is null) then 'engaged'
    else 'new'
  end                    as stage
from conversations c
left join messages m on m.conversation_id = c.id
group by c.id;
`,
  },
];

/** Applies pending migrations; concurrent callers wait on an advisory lock. */
export async function migrate(db: SqlClient): Promise<number[]> {
  return db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(4210815)");
    await tx.exec(
      "create table if not exists schema_migrations (version int primary key, name text not null, applied_at timestamptz not null default now())",
    );
    const done = new Set(
      (await tx.query<{ version: number }>("select version from schema_migrations")).map(
        (r) => r.version,
      ),
    );
    const applied: number[] = [];
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await tx.exec(m.sql);
      await tx.query("insert into schema_migrations (version, name) values ($1, $2)", [
        m.version,
        m.name,
      ]);
      applied.push(m.version);
    }
    return applied;
  });
}

/** Runs migrations once, lazily, before the first query (serverless cold starts). */
export function withMigrations(db: SqlClient): SqlClient {
  let ready: Promise<unknown> | null = null;
  const ensure = () => {
    ready ??= migrate(db).catch((err) => {
      ready = null; // try again on the next request
      throw err;
    });
    return ready;
  };
  return {
    query: async (text, params) => {
      await ensure();
      return db.query(text, params);
    },
    exec: async (text) => {
      await ensure();
      return db.exec(text);
    },
    transaction: async (fn) => {
      await ensure();
      return db.transaction(fn);
    },
  };
}
