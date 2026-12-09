-- Signed-in users can't change public.users.role (the admin flag) on their own row.
-- Profile edits, the roles array, and the onboarding upsert must keep working.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Two throwaway accounts. handle_new_user() creates their public.users rows.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a001', 'guard-user@example.test'),
  ('00000000-0000-0000-0000-00000000a002', 'guard-other@example.test');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}', true);

select throws_ok(
  $$ update public.users set role = 'admin' where id = auth.uid() $$,
  '42501', null,
  'a signed-in user cannot make themselves admin');

select throws_ok(
  $$ update public.users set role = 'author' where id = auth.uid() $$,
  '42501', null,
  'a signed-in user cannot change their role column at all');

select lives_ok(
  $$ update public.users set display_name = 'Guard User', roles = '{reviewer,author}' where id = auth.uid() $$,
  'a signed-in user can still edit their profile and roles array');

select lives_ok(
  $$ insert into public.users (id, email, display_name, roles, onboarding_completed)
     values (auth.uid(), 'guard-user@example.test', 'Guard User', '{author}', true)
     on conflict (id) do update set display_name = excluded.display_name,
       roles = excluded.roles, onboarding_completed = excluded.onboarding_completed $$,
  'the onboarding upsert still works');

select is(
  (select role::text from public.users where id = auth.uid()),
  'reviewer',
  'the role column is unchanged after all of the above');

reset role;

select lives_ok(
  $$ update public.users set role = 'admin' where id = '00000000-0000-0000-0000-00000000a002' $$,
  'the team (database owner) can still set role');

select is(
  (select role::text from public.users where id = '00000000-0000-0000-0000-00000000a002'),
  'admin',
  'and the change sticks');

select * from finish();
rollback;
