-- Append-only audit of DojoGPT (instructor chat) requests. Used for the rolling
-- daily quota and for abuse review. Stores outcomes, counts and tool names only:
-- never prompt, reply or student data.
create table public.instructor_chat_log (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  outcome text not null check (length(outcome) between 1 and 40),
  model_calls integer not null default 0 check (model_calls between 0 and 10),
  tool_names text[] not null default '{}',
  prompt_tokens integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0)
);

create index instructor_chat_log_instructor_created_idx
  on public.instructor_chat_log (instructor_id, created_at desc);

alter table public.instructor_chat_log enable row level security;
revoke all on public.instructor_chat_log from public, anon, authenticated;
grant select, insert on public.instructor_chat_log to authenticated;
grant select, insert on public.instructor_chat_log to service_role;

-- Instructors can read and append only their own rows. There is no update or delete grant.
create policy "instructors read own chat log"
  on public.instructor_chat_log for select to authenticated
  using (
    instructor_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.role = 'instructor')
  );

create policy "instructors append own chat log"
  on public.instructor_chat_log for insert to authenticated
  with check (
    instructor_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.role = 'instructor')
  );

comment on table public.instructor_chat_log is
  'Append-only DojoGPT request audit (outcome, counts, tool names, token usage). Never stores prompts, replies or student data. Drives the rolling daily chat quota.';
