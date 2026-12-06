begin;

create table public.waitlist_email_notifications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  kind text not null check (kind in ('joined', 'confirmed')),
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome text
);
create index waitlist_email_notifications_pending_idx
  on public.waitlist_email_notifications(student_id, created_at) where processed_at is null;
alter table public.waitlist_email_notifications enable row level security;
revoke all on public.waitlist_email_notifications from public, anon, authenticated;
grant select, update on public.waitlist_email_notifications to service_role;

-- Capture the change in the booking transaction. Rolled-back bookings never queue mail.
create function student_calendar_private.queue_waitlist_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.waitlist_email_notifications set processed_at = now(), outcome = 'superseded'
    where event_id = old.event_id and student_id = old.student_id and processed_at is null
      and kind = case when tg_table_name = 'class_waitlist' then 'joined' else 'confirmed' end;
    return old;
  end if;
  if tg_table_name = 'class_waitlist' then
    insert into public.waitlist_email_notifications(event_id, student_id, kind)
    values (new.event_id, new.student_id, 'joined');
  elsif exists (select 1 from public.class_waitlist w
    where w.event_id = new.event_id and w.student_id = new.student_id) then
    insert into public.waitlist_email_notifications(event_id, student_id, kind)
    values (new.event_id, new.student_id, 'confirmed');
  end if;
  return new;
end;
$$;
revoke all on function student_calendar_private.queue_waitlist_email() from public, anon, authenticated;
create trigger queue_waitlist_join_email after insert on public.class_waitlist
  for each row execute function student_calendar_private.queue_waitlist_email();
create trigger queue_waitlist_confirmed_email after insert on public.event_students
  for each row execute function student_calendar_private.queue_waitlist_email();
create trigger supersede_waitlist_join_email after delete on public.class_waitlist
  for each row execute function student_calendar_private.queue_waitlist_email();
create trigger supersede_waitlist_confirmed_email after delete on public.event_students
  for each row execute function student_calendar_private.queue_waitlist_email();

-- Only the trusted email function can resolve recipient addresses and queued events.
create function public.pending_waitlist_emails(owner_id uuid)
returns table(id uuid, kind text, email text, student_name text, class_name text,
  centre text, starts_at timestamptz, ends_at timestamptz, current_state boolean)
language sql security invoker set search_path = '' as $$
  select n.id, n.kind, s.email, concat_ws(' ', s.first_name, s.last_name),
    e.name, c.name, e.starts_at, e.ends_at,
    e.status = 'scheduled' and e.starts_at > now() and case n.kind
      when 'joined' then exists(select 1 from public.class_waitlist w
        where w.event_id = n.event_id and w.student_id = n.student_id)
      else exists(select 1 from public.event_students r
        where r.event_id = n.event_id and r.student_id = n.student_id)
    end
  from public.waitlist_email_notifications n
  join public.students s on s.id = n.student_id
  join public.events e on e.id = n.event_id
  join public.centres c on c.id = e.centre_id
  where s.user_id = owner_id and n.processed_at is null
  order by n.created_at, n.id limit 10;
$$;
revoke all on function public.pending_waitlist_emails(uuid) from public, anon, authenticated;
grant execute on function public.pending_waitlist_emails(uuid) to service_role;
commit;
