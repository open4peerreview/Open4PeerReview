-- Only the team may change public.users.role (the column that marks admins).
--
-- The "users: update own" policy lets a signed-in user update their own row,
-- including this column. No app screen writes it: onboarding and settings only
-- write the `roles` array. This trigger refuses any change to `role` made by
-- a signed-in or signed-out client, and refuses creating a row as admin.
-- Changes made by the database owner, the service role, and SECURITY DEFINER
-- functions such as handle_new_user() still go through.
--
-- Test: supabase/tests/database/users_role_guard.test.sql

create or replace function public.guard_users_role()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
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

create trigger trg_guard_users_role
  before insert or update on public.users
  for each row
  execute function public.guard_users_role();
