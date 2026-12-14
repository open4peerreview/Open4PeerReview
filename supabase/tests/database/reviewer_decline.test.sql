-- A reviewer's decline must reach the assignment, and only their own.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- Throwaway accounts: an author and two reviewers.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000b001', 'decline-author@example.test'),
  ('00000000-0000-0000-0000-00000000b002', 'decline-one@example.test'),
  ('00000000-0000-0000-0000-00000000b003', 'decline-two@example.test');

-- c1: both reviewers assigned. c2: reviewer one already started. c3: for auto-decline.
insert into public.documents (id, author_id, title, coordinator_released_at)
select ('00000000-0000-0000-0000-00000000c00' || n)::uuid, '00000000-0000-0000-0000-00000000b001', 'Book ' || n, now()
from generate_series(1, 3) n;
insert into public.document_assignments (document_id, reviewer_id, assigned_by)
select d.id, r.id, '00000000-0000-0000-0000-00000000b001'
from public.documents d, public.users r
where d.id::text like '%00000000c00_' and r.email in ('decline-one@example.test', 'decline-two@example.test');
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
select '00000000-0000-0000-0000-00000000c001', r.id, (select id from public.rubrics order by title limit 1), 'assigned'
from public.users r where r.email in ('decline-one@example.test', 'decline-two@example.test');
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
select '00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-00000000b002', id, 'in_progress'
from public.rubrics order by title limit 1;

-- Reviewer one, signed in.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000b002","role":"authenticated"}', true);

update public.document_assignments set declined_at = now() where reviewer_id = auth.uid();
select is_empty(
  $$ select 1 from public.document_assignments where declined_at is not null $$,
  'a reviewer still cannot write assignments directly');

select throws_ok(
  $$ insert into public.review_declines (document_id, reviewer_id, note)
     values ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000b003', 'x') $$,
  '42501', null,
  'a reviewer cannot decline for someone else');

select lives_ok(
  $$ insert into public.review_declines (document_id, reviewer_id, note)
     values ('00000000-0000-0000-0000-00000000c001', auth.uid(), 'No time') $$,
  'an assigned reviewer can decline');

select results_eq(
  $$ select declined_at is not null, decline_note from public.document_assignments
     where document_id = '00000000-0000-0000-0000-00000000c001' $$,
  $$ values (true, 'No time'::text) $$,
  'the decline and its reason reach the assignment');

select throws_ok(
  $$ insert into public.review_declines (document_id, reviewer_id, note)
     values ('00000000-0000-0000-0000-00000000c002', auth.uid(), 'Too late') $$,
  '55000', 'This review was already started and can no longer be declined.',
  'work that was already started cannot be declined');

reset role;
select is_empty(
  $$ select 1 from public.reviews where document_id = '00000000-0000-0000-0000-00000000c001'
     and reviewer_id = '00000000-0000-0000-0000-00000000b002' $$,
  'the review row created ahead is removed');
select results_eq(
  $$ select declined_at from public.document_assignments
     where document_id = '00000000-0000-0000-0000-00000000c001' and reviewer_id = '00000000-0000-0000-0000-00000000b003' $$,
  $$ values (null::timestamptz) $$,
  'the other reviewer is still assigned');
select isnt_empty(
  $$ select 1 from public.reviews where document_id = '00000000-0000-0000-0000-00000000c001'
     and reviewer_id = '00000000-0000-0000-0000-00000000b003' $$,
  'and keeps their review row');
select isnt(
  (select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-00000000c001'),
  null, 'the document stays released while someone is assigned');
select results_eq(
  $$ select count(*)::int from public.reviews where document_id = '00000000-0000-0000-0000-00000000c002' $$,
  $$ values (1) $$,
  'the started review is untouched');

-- A decline recorded before this trigger existed can be sent again (the app upserts).
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note)
values ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000b003', 'Lost');
set local session_replication_role = origin;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000b003","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.review_declines (document_id, reviewer_id, note)
     values ('00000000-0000-0000-0000-00000000c001', auth.uid(), 'Again')
     on conflict (document_id, reviewer_id) do update set note = excluded.note $$,
  'a decline that was lost earlier can be sent again');
reset role;
select is(
  (select decline_note from public.document_assignments
   where document_id = '00000000-0000-0000-0000-00000000c001' and reviewer_id = '00000000-0000-0000-0000-00000000b003'),
  'Again', 'and is saved this time');
select is(
  (select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-00000000c001'),
  null, 'once everyone declined, the document goes back to the coordinator');

-- Accepting still declines the other reviewers automatically.
set local role authenticated;
select lives_ok(
  $$ insert into public.document_acceptances (document_id, reviewer_id)
     values ('00000000-0000-0000-0000-00000000c003', auth.uid()) $$,
  'accepting still works with the new trigger');
reset role;
select is(
  (select decline_note from public.document_assignments
   where document_id = '00000000-0000-0000-0000-00000000c003' and reviewer_id = '00000000-0000-0000-0000-00000000b002'),
  'Automatically declined — another reviewer accepted this document',
  'and the other reviewer is declined automatically');
select isnt(
  (select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-00000000c003'),
  null, 'without taking the document back from the one who accepted');

select * from finish();
rollback;
