// Runs on startup and is safe to repeat. The lock stops two servers starting at
// the same moment from creating the same table twice.
export const SCHEMA = `
begin;
select pg_advisory_xact_lock(728190);

create table if not exists users (
  id uuid primary key,
  facts jsonb not null default '[]',
  resume jsonb,
  created_at timestamptz not null default now()
);

create table if not exists conversations (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conversations_user on conversations (user_id, updated_at desc);

create table if not exists messages (
  seq bigserial primary key,
  id uuid not null unique,
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  data jsonb not null default '{}',
  -- Filled in on user messages by the "understand" step.
  category text,
  ai_sentiment text check (ai_sentiment in ('happy', 'neutral', 'not_happy')),
  ai_sentiment_reason text,
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation on messages (conversation_id, seq);
create index if not exists messages_created on messages (created_at);

create table if not exists feedback (
  message_id uuid primary key references messages(id) on delete cascade,
  rating text not null check (rating in ('happy', 'neutral', 'not_happy')),
  created_at timestamptz not null default now()
);

-- One row per AI call. message_id is the user message (the query) that caused it.
create table if not exists usage (
  id bigserial primary key,
  message_id uuid not null references messages(id) on delete cascade,
  stage text not null,
  model text not null,
  input_tokens int not null,
  output_tokens int not null,
  cost_usd double precision not null,
  estimated boolean not null,
  ms int not null,
  created_at timestamptz not null default now()
);
create index if not exists usage_message on usage (message_id);

create table if not exists rate_limits (
  key text primary key,
  count int not null,
  expires_at timestamptz not null
);
commit;
`
