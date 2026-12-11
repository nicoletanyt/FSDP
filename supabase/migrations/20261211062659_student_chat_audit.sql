-- Append-only audit of student DojoGPT requests. Used for the rolling daily
-- quota and for abuse review. Stores outcomes, counts and tool names only:
-- never prompts, replies or student data.
create table public.student_chat_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  outcome text not null check (length(outcome) between 1 and 40),
  model_calls integer not null default 0 check (model_calls between 0 and 10),
  tool_names text[] not null default '{}',
  prompt_tokens integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0)
);

create index student_chat_log_user_created_idx
  on public.student_chat_log (user_id, created_at desc);

alter table public.student_chat_log enable row level security;
revoke all on public.student_chat_log from public, anon, authenticated;
grant select, insert on public.student_chat_log to authenticated;
grant select, insert on public.student_chat_log to service_role;

-- Students can read and append only their own rows. There is no update or delete grant.
create policy "students read own chat log"
  on public.student_chat_log for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.role = 'student')
  );

create policy "students append own chat log"
  on public.student_chat_log for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.role = 'student')
  );

comment on table public.student_chat_log is
  'Append-only student DojoGPT request audit (outcome, counts, tool names, token usage). Never stores prompts, replies or student data. Drives the rolling daily chat quota.';
