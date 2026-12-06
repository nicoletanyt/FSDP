-- Seasonal class-pass offers. Admins control publication; students can only read
-- currently published offers. Purchases are reserved and finalized by service_role.
create table public.student_promotions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 3 and 100),
  description text not null default '',
  pass_id text not null check (pass_id in ('adult-10', 'adult-25', 'adult-50')),
  discount_percent integer not null check (discount_percent between 1 and 50),
  starts_on date not null,
  ends_on date not null,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  constraint student_promotions_dates check (ends_on >= starts_on)
);

create table public.student_promotion_uses (
  promotion_id uuid not null references public.student_promotions(id),
  user_id uuid not null references public.users(id),
  checkout_key uuid not null unique,
  stripe_session_id text unique,
  status text not null default 'reserved' check (status in ('reserved', 'redeemed')),
  reserved_at timestamptz not null default now(),
  redeemed_at timestamptz,
  primary key (promotion_id, user_id),
  constraint promotion_use_redeemed check (
    (status = 'reserved' and redeemed_at is null) or
    (status = 'redeemed' and redeemed_at is not null and stripe_session_id is not null)
  )
);
create index student_promotion_uses_user_idx on public.student_promotion_uses(user_id);

alter table public.student_promotions enable row level security;
alter table public.student_promotion_uses enable row level security;
create policy "Admins manage offers" on public.student_promotions for all to authenticated
  using ((select public.is_administrator()))
  with check ((select public.is_administrator()));
create policy "Students see published offers" on public.student_promotions for select to authenticated
  using (published and starts_on <= (now() at time zone 'Asia/Singapore')::date
    and ends_on >= (now() at time zone 'Asia/Singapore')::date);
create policy "Students see own offer use" on public.student_promotion_uses for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_administrator()));

revoke all on public.student_promotions, public.student_promotion_uses from public, anon, authenticated;
grant select, insert, update on public.student_promotions to authenticated;
grant select on public.student_promotion_uses to authenticated;
grant select, insert, update, delete on public.student_promotions, public.student_promotion_uses to service_role;

-- This offer is an example, not a live sale. Publishing requires an admin action.
insert into public.student_promotions
  (name, description, pass_id, discount_percent, starts_on, ends_on)
values ('Summer Training Special',
  '10% off one adult 25-session pass. For adult or senior memberships; cannot be combined with the student discount.',
  'adult-25', 10, date '2027-06-01', date '2027-07-31');

create function public.reserve_student_promotion(
  auth_user uuid, offer uuid, pass text, checkout uuid
) returns integer language plpgsql security invoker set search_path = '' as $$
declare discount integer;
begin
  select p.discount_percent into discount
  from public.student_promotions p
  where p.id = offer and p.pass_id = pass and p.published
    and (now() at time zone 'Asia/Singapore')::date between p.starts_on and p.ends_on;
  if not found or not exists (
    select 1 from public.students s join public.credit_accounts a on a.user_id = s.user_id
    where s.user_id = auth_user and s.membership_status = 'active'
      and s.membership_expires_on >= (now() at time zone 'Asia/Singapore')::date
      and a.membership_type in ('adult', 'senior')
  ) then
    raise exception 'This offer is not available for this account.' using errcode = 'P0001';
  end if;
  insert into public.student_promotion_uses(promotion_id, user_id, checkout_key)
  values (offer, auth_user, checkout)
  on conflict (promotion_id, user_id) do nothing;
  if not found then
    raise exception 'This offer already has a checkout or was used.' using errcode = 'P0001';
  end if;
  return discount;
end; $$;

create function public.bind_student_promotion(
  auth_user uuid, offer uuid, checkout uuid, stripe_session text
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.student_promotion_uses
  set stripe_session_id = stripe_session
  where promotion_id = offer and user_id = auth_user and checkout_key = checkout
    and stripe_session_id is null and status = 'reserved';
  if not found then raise exception 'Offer checkout not reserved.'; end if;
end; $$;

create function public.release_student_promotion(
  auth_user uuid, offer uuid, checkout uuid, stripe_session text default null
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.student_promotion_uses
  where promotion_id = offer and user_id = auth_user and checkout_key = checkout
    and status = 'reserved'
    and stripe_session_id is not distinct from stripe_session;
end; $$;

-- Called only after Stripe has independently confirmed the paid amount.
-- This function never checks the current offer dates: payment may settle later.
create function public.redeem_student_promotion(
  auth_user uuid, offer uuid, checkout uuid, stripe_session text, pass text,
  discount integer, base_amount integer, paid_amount integer
) returns void language plpgsql security invoker set search_path = '' as $$
declare usage public.student_promotion_uses%rowtype;
begin
  select * into usage from public.student_promotion_uses
  where promotion_id = offer and user_id = auth_user for update;
  if not found or usage.checkout_key <> checkout or usage.stripe_session_id <> stripe_session
    or not exists (select 1 from public.student_promotions p
      where p.id = offer and p.pass_id = pass and p.discount_percent = discount)
    or base_amount <= 0 or paid_amount <> base_amount - round(base_amount * discount / 100.0)::integer
    or not exists (select 1 from public.credit_purchases c
      where c.stripe_session_id = stripe_session and c.user_id = auth_user
        and c.pass_id = pass and c.amount_cents = paid_amount)
  then raise exception 'Offer payment mismatch.'; end if;
  if usage.status = 'redeemed' then return; end if;
  update public.student_promotion_uses set status = 'redeemed', redeemed_at = now()
  where promotion_id = offer and user_id = auth_user;
end; $$;

revoke all on function public.reserve_student_promotion(uuid,uuid,text,uuid),
  public.bind_student_promotion(uuid,uuid,uuid,text),
  public.release_student_promotion(uuid,uuid,uuid,text),
  public.redeem_student_promotion(uuid,uuid,uuid,text,text,integer,integer,integer)
  from public, anon, authenticated;
grant execute on function public.reserve_student_promotion(uuid,uuid,text,uuid),
  public.bind_student_promotion(uuid,uuid,uuid,text),
  public.release_student_promotion(uuid,uuid,uuid,text),
  public.redeem_student_promotion(uuid,uuid,uuid,text,text,integer,integer,integer)
  to service_role;
