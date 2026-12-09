-- Only the team may change public.users.role (the column that marks admins).
--
-- The "users: update own" policy lets a signed-in user update their own row,
-- including this column. No app screen writes it: onboarding and settings only
-- write the `roles` array. This trigger refuses any change to `role`, and any
-- new row created as admin, unless the write comes from the database owner or
-- the service role (an allowlist, so any other database role is refused).
-- SECURITY DEFINER functions owned by postgres, such as handle_new_user(),
-- run as the owner and still go through.
--
-- Test: supabase/tests/database/users_role_guard.test.sql
--
-- Safe to run more than once: it was first applied by hand in the SQL editor
-- on staging and production, before this migration was merged.

-- Creating the trigger briefly blocks writes to public.users. Give up rather
-- than queue sign-ups behind a long wait.
set local lock_timeout = '5s';

create or replace function public.guard_users_role()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role') then
    if tg_op = 'INSERT' and new.role = 'admin' then
      raise exception 'Only the team can make an account admin.'
        using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      raise exception 'Only the team can change an account''s role.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_users_role() from public, anon, authenticated;

create or replace trigger trg_guard_users_role
  before insert or update on public.users
  for each row
  execute function public.guard_users_role();
