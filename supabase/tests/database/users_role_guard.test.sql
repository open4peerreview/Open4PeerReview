-- Only the database owner and the service role can change public.users.role.
-- Profile edits, the roles array, and the onboarding upsert must keep working.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- Throwaway accounts. handle_new_user() creates their public.users rows.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a001', 'guard-user@example.test'),
  ('00000000-0000-0000-0000-00000000a002', 'guard-other@example.test'),
  ('00000000-0000-0000-0000-00000000a003', 'guard-service@example.test');
delete from public.users where id = '00000000-0000-0000-0000-00000000a003';

-- A signed-in user acting on their own row.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}', true);

select throws_ok(
  $$ update public.users set role = 'admin' where id = auth.uid() $$,
  '42501', 'Only the team can change an account''s role.',
  'a signed-in user cannot make themselves admin');

select throws_ok(
  $$ update public.users set role = 'author' where id = auth.uid() $$,
  '42501', 'Only the team can change an account''s role.',
  'a signed-in user cannot change their role column at all');

select throws_ok(
  $$ insert into public.users (id, email, role) values (auth.uid(), 'guard-user@example.test', 'admin')
     on conflict (id) do update set role = excluded.role $$,
  '42501', 'Only the team can make an account admin.',
  'an upsert that carries the admin flag is refused');

select lives_ok(
  $$ update public.users set display_name = 'Guard User', roles = '{reviewer,author}' where id = auth.uid() $$,
  'a signed-in user can still edit their profile and roles array');

select results_eq(
  $$ select display_name, roles from public.users where id = auth.uid() $$,
  $$ values ('Guard User'::text, '{reviewer,author}'::text[]) $$,
  'and those edits are saved');

select lives_ok(
  $$ insert into public.users (id, email, display_name, roles, onboarding_completed)
     values (auth.uid(), 'guard-user@example.test', 'Guard Onboarded', '{author}', true)
     on conflict (id) do update set display_name = excluded.display_name,
       roles = excluded.roles, onboarding_completed = excluded.onboarding_completed $$,
  'the onboarding upsert still works');

select results_eq(
  $$ select display_name, roles, onboarding_completed, role::text from public.users where id = auth.uid() $$,
  $$ values ('Guard Onboarded'::text, '{author}'::text[], true, 'reviewer'::text) $$,
  'the onboarding upsert saved its fields and left role as reviewer');

-- A new row created by a client cannot start as admin.
reset role;
delete from public.users where id = '00000000-0000-0000-0000-00000000a001';
set local role authenticated;
select throws_ok(
  $$ insert into public.users (id, email, role) values (auth.uid(), 'guard-user@example.test', 'admin') $$,
  '42501', 'Only the team can make an account admin.',
  'a signed-in user cannot create their row as admin');

-- A signed-out client is refused too. RLS may skip the row or refuse it; either way nothing changes.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  update public.users set role = 'admin' where id = '00000000-0000-0000-0000-00000000a002';
exception when insufficient_privilege then null;
end $$;
reset role;
select is(
  (select role::text from public.users where id = '00000000-0000-0000-0000-00000000a002'),
  'reviewer',
  'a signed-out client cannot change anyone''s role');

-- Any database role outside the allowlist is refused, even one with full UPDATE rights.
create role guard_tester;
grant usage on schema public, extensions to guard_tester;
grant select, update on public.users to guard_tester;
grant guard_tester to current_user;
set local role guard_tester;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}', true);
select throws_ok(
  $$ update public.users set role = 'author' where id = '00000000-0000-0000-0000-00000000a002' $$,
  '42501', 'Only the team can change an account''s role.',
  'a database role outside the allowlist cannot change role');
reset role;

-- The service role (server-side admin key) is allowed.
set local role service_role;
select lives_ok(
  $$ insert into public.users (id, email, role) values ('00000000-0000-0000-0000-00000000a003', 'guard-service@example.test', 'admin') $$,
  'the service role can create an admin row');
reset role;
select is(
  (select role::text from public.users where id = '00000000-0000-0000-0000-00000000a003'),
  'admin',
  'and it is saved');

-- The database owner (the team, through the Supabase dashboard) is allowed.
select lives_ok(
  $$ update public.users set role = 'admin' where id = '00000000-0000-0000-0000-00000000a002' $$,
  'the team can still set role');

select is(
  (select role::text from public.users where id = '00000000-0000-0000-0000-00000000a002'),
  'admin',
  'and the change sticks');

select * from finish();
rollback;
