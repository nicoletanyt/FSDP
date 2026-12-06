-- Stream changes to the signed-in student's credit account so the navbar
-- balance updates immediately after a purchase or booking. Realtime applies
-- the existing owner-scoped SELECT policy on credit_accounts, so a student
-- still receives only their own row.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'credit_accounts'
    )
  then
    alter publication supabase_realtime add table public.credit_accounts;
  end if;
end $$;
