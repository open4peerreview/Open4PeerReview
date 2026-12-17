-- A reviewer cannot approve or return their own review; the book's coordinator can.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into public.institutions (name) values ('Approval College'), ('Other College')
  on conflict (name) do nothing;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000b101', 'approval-author@example.test'),
  ('00000000-0000-0000-0000-00000000b102', 'approval-reviewer@example.test'),
  ('00000000-0000-0000-0000-00000000b103', 'approval-coordinator@example.test'),
  ('00000000-0000-0000-0000-00000000b104', 'approval-other-coordinator@example.test');
update public.users set institution = 'Approval College', roles = '{author}'      where id = '00000000-0000-0000-0000-00000000b101';
update public.users set institution = 'Approval College', roles = '{reviewer}'    where id = '00000000-0000-0000-0000-00000000b102';
update public.users set institution = 'Approval College', roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000b103';
update public.users set institution = 'Other College',    roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000b104';

insert into public.documents (id, author_id, title, submission_scope, is_draft, coordinator_released_at) values
  ('00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-00000000b101', 'College book', '{organization}', false, now());

create temp table rubric_no as
  select id, row_number() over (order by title) as n from public.rubrics where is_preset;
grant select on rubric_no to authenticated;

-- r1: open. r2: sent back by the coordinator. r3: submitted, waiting for the coordinator.
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status, coordinator_approval, coordinator_note, coordinator_decided_at)
select v.id::uuid, '00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-00000000b102', r.id, v.status::public.review_status, v.approval, v.note, v.decided::timestamptz
from (values
  ('00000000-0000-0000-0000-00000000b301', 1, 'in_progress', 'pending',           null,           null),
  ('00000000-0000-0000-0000-00000000b302', 2, 'in_progress', 'changes_requested', 'Add sources.', '2026-12-01 09:00+00'),
  ('00000000-0000-0000-0000-00000000b303', 3, 'submitted',   'pending',           null,           null)
) as v(id, n, status, approval, note, decided)
join rubric_no r on r.n = v.n;

-- A reviewer starts a review only for assigned work (review_assignment_guard).
insert into public.document_assignments (document_id, reviewer_id, assigned_by)
values ('00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-00000000b102', '00000000-0000-0000-0000-00000000b103');

-- The reviewer.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000b102","role":"authenticated"}', true);
select throws_ok(
  $$ update public.reviews set coordinator_approval = 'approved'
      where id = '00000000-0000-0000-0000-00000000b301' $$,
  '42501', 'Only the coordinator can approve or return a review.',
  'a reviewer cannot approve their own review');
select throws_ok(
  $$ update public.reviews set coordinator_approval = 'changes_requested'
      where id = '00000000-0000-0000-0000-00000000b301' $$,
  '42501', null, 'or mark it returned');
select throws_ok(
  $$ update public.reviews set coordinator_note = 'Looks good.'
      where id = '00000000-0000-0000-0000-00000000b301' $$,
  '42501', null, 'or write the coordinator''s note');
select throws_ok(
  $$ update public.reviews set coordinator_decided_at = now()
      where id = '00000000-0000-0000-0000-00000000b301' $$,
  '42501', null, 'or the time the coordinator decided');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, coordinator_approval)
     select '00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-00000000b102', id, 'approved'
       from rubric_no where n = 4 $$,
  '42501', null, 'or start a review that is already approved');
select lives_ok(
  $$ update public.reviews set overall_comment = 'Draft'
      where id = '00000000-0000-0000-0000-00000000b301' $$,
  'a reviewer still saves their own review');
select lives_ok(
  $$ update public.reviews set coordinator_approval = 'pending', coordinator_note = null
      where id = '00000000-0000-0000-0000-00000000b302' $$,
  'and sets a returned review back to pending, as the console does when they submit it again');
select lives_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, coordinator_approval)
     select '00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-00000000b102', id, 'pending'
       from rubric_no where n = 4 $$,
  'and starts a new review that waits for the coordinator');

-- Another college's coordinator: row level security hides the row.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000b104","role":"authenticated"}', true);
update public.reviews set coordinator_approval = 'approved', coordinator_decided_at = now()
 where id = '00000000-0000-0000-0000-00000000b303';

-- The book's coordinator.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000b103","role":"authenticated"}', true);
select lives_ok(
  $$ update public.reviews set coordinator_approval = 'approved', coordinator_note = null, coordinator_decided_at = now()
      where id = '00000000-0000-0000-0000-00000000b302' $$,
  'the book''s coordinator can approve a review');

-- The author: they have no update rule on reviews, so nothing changes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000b101","role":"authenticated"}', true);
update public.reviews set coordinator_approval = 'approved'
 where id = '00000000-0000-0000-0000-00000000b303';

reset role;
select is(
  (select coordinator_approval || '/' || status from public.reviews where id = '00000000-0000-0000-0000-00000000b301'),
  'pending/in_progress', 'the reviewer''s attempts left the open review unchanged');
select is(
  (select overall_comment from public.reviews where id = '00000000-0000-0000-0000-00000000b301'),
  'Draft', 'apart from the save');
select is(
  (select coordinator_approval from public.reviews where id = '00000000-0000-0000-0000-00000000b303'),
  'pending', 'neither another college''s coordinator nor the author approved the waiting review');
select is(
  (select coordinator_approval from public.reviews where id = '00000000-0000-0000-0000-00000000b302'),
  'approved', 'the coordinator''s approval is saved');
select is(
  (select count(*)::int from public.reviews
    where document_id = '00000000-0000-0000-0000-00000000b201' and coordinator_approval = 'approved'),
  1, 'and it is the only approved review of the book');

select * from finish();
rollback;
