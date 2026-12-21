-- A coordinator can release a book from their own college, and change nothing else.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into public.institutions (name) values ('Release College'), ('Other College')
  on conflict (name) do nothing;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000d001', 'release-author@example.test'),
  ('00000000-0000-0000-0000-00000000d002', 'release-coordinator@example.test'),
  ('00000000-0000-0000-0000-00000000d003', 'release-other-college@example.test'),
  ('00000000-0000-0000-0000-00000000d004', 'release-reviewer@example.test'),
  ('00000000-0000-0000-0000-00000000d005', 'release-no-college@example.test');
update public.users set institution = 'Release College', roles = '{author}'      where id = '00000000-0000-0000-0000-00000000d001';
update public.users set institution = 'Release College', roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000d002';
update public.users set institution = 'Other College',   roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000d003';
update public.users set institution = 'Release College', roles = '{reviewer}'    where id = '00000000-0000-0000-0000-00000000d004';
update public.users set institution = null,              roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000d005';

-- e1: waiting. e2: released in January. e3: still a draft.
insert into public.documents (id, author_id, title, submission_scope, is_draft, coordinator_released_at) values
  ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000d001', 'Waiting',  '{organization}', false, null),
  ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000d001', 'Released', '{organization}', false, '2026-01-02 03:04:05+00'),
  ('00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000d001', 'Draft',    '{organization}', true,  null);
create temp table before_release as
  select to_jsonb(d) - 'coordinator_released_at' - 'updated_at' as book
  from public.documents d where id = '00000000-0000-0000-0000-00000000e001';

-- Signed out.
set local role anon;
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e001') $$,
  '42501', null, 'a signed-out visitor cannot release a book');

-- Signed in, but not this book's coordinator.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d003","role":"authenticated"}', true);
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e001') $$,
  '42501', 'Document does not belong to your organization', 'another college''s coordinator cannot release it');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d005","role":"authenticated"}', true);
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e001') $$,
  '42501', null, 'a coordinator without a college cannot release it');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d004","role":"authenticated"}', true);
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e001') $$,
  '42501', null, 'a reviewer at the same college cannot release it');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e001') $$,
  '42501', null, 'the author cannot release their own book through it');

-- The author's coordinator.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}', true);
update public.documents set coordinator_released_at = now(), title = 'Changed'
  where id = '00000000-0000-0000-0000-00000000e001';
select is(
  (select title || coalesce(coordinator_released_at::text, '') from public.documents where id = '00000000-0000-0000-0000-00000000e001'),
  'Waiting', 'a coordinator still cannot update a book directly');
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000ffff') $$,
  '42501', 'Document does not belong to your organization', 'a book that does not exist gets the same answer as another college''s');
select throws_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e003') $$,
  '55000', 'This document has not been submitted yet.', 'a draft cannot be released');
select lives_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e001') $$,
  'the author''s coordinator can release a waiting book');
select lives_ok(
  $$ select public.release_document('00000000-0000-0000-0000-00000000e002') $$,
  'releasing a released book again is not an error');

reset role;
select is(
  (select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-00000000e001'),
  now(), 'the release date is saved');
select is(
  (select to_jsonb(d) - 'coordinator_released_at' - 'updated_at' from public.documents d where id = '00000000-0000-0000-0000-00000000e001'),
  (select book from before_release), 'and nothing else on the book changes');
select is(
  (select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-00000000e002'),
  '2026-01-02 03:04:05+00'::timestamptz, 'a released book keeps its first release date');
select is(
  (select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-00000000e003'),
  null, 'the draft is still not released');

select * from finish();
rollback;
