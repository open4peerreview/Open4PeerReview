-- Coordinator API: writes that do not create or end assignments.
--   coordinator_set_due_date(assignment, day)   setDueDate
--   coordinator_approve_review(review)          approveReview
--   coordinator_return_review(review, note)     returnReview
--   coordinator_record_training(...)            recordTraining
--   coordinator_log_contact(...)                logContact
-- Each checks access first, records what it did in coordinator_events, and
-- returns the college's data from the same transaction.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

-- Books here are sent to their author's college, as the submission form does.
alter table public.documents alter column submission_scope set default '{organization}';

-- ── Fixtures ─────────────────────────────────────────────────
-- Rubric A = Accessibility, C = Copy Editing.

insert into public.districts (id, name) values ('d4000000-0000-0000-0000-000000000001', 'Wr District');
insert into public.institutions (id, name, district_id) values
  ('c4000000-0000-0000-0000-000000000001', 'Wr Alpha', 'd4000000-0000-0000-0000-000000000001'),
  ('c4000000-0000-0000-0000-000000000002', 'Wr Beta',  null);

insert into auth.users (id, email) values
  ('b4000000-0000-0000-0000-000000000001', 'wr-coord-a@example.test'),
  ('b4000000-0000-0000-0000-000000000002', 'wr-coord-b@example.test'),
  ('b4000000-0000-0000-0000-000000000003', 'wr-district@example.test'),
  ('b4000000-0000-0000-0000-000000000010', 'wr-author@example.test'),
  ('b4000000-0000-0000-0000-000000000011', 'wr-r1@example.test'),
  ('b4000000-0000-0000-0000-000000000012', 'wr-r2@example.test'),
  ('b4000000-0000-0000-0000-000000000013', 'wr-r3@example.test'),
  ('b4000000-0000-0000-0000-000000000014', 'wr-rb@example.test');

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b4000000-0000-0000-0000-000000000001'::uuid, 'Ada Coord',  'Wr Alpha', '{coordinator}'::text[]),
  ('b4000000-0000-0000-0000-000000000002'::uuid, 'Ben Coord',  'Wr Beta',  '{coordinator}'),
  ('b4000000-0000-0000-0000-000000000003'::uuid, 'Dee District', null,     '{}'),
  ('b4000000-0000-0000-0000-000000000010'::uuid, 'Al Author',  'Wr Alpha', '{author}'),
  ('b4000000-0000-0000-0000-000000000011'::uuid, 'Rae One',    'Wr Alpha', '{reviewer}'),
  ('b4000000-0000-0000-0000-000000000012'::uuid, 'Rae Two',    'Wr Alpha', '{reviewer}'),
  ('b4000000-0000-0000-0000-000000000013'::uuid, 'Rae Three',  'Wr Alpha', '{reviewer}'),
  ('b4000000-0000-0000-0000-000000000014'::uuid, 'Rae Beta',   'Wr Beta',  '{reviewer}')
) as v(id, name, college, roles)
where u.id = v.id;

insert into public.access_grants (user_id, district_id) values
  ('b4000000-0000-0000-0000-000000000003', 'd4000000-0000-0000-0000-000000000001');

-- Open (accepted), New (not accepted), Closed. All Alpha's.
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, source_url, pages, is_draft,
                              coordinator_released_at, cycle_closed_at, created_at) values
  ('a4000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000010', 'Open Book', 'Al Author', 'biology', 'html',
   'https://oer.example.test/w/p1', '["https://oer.example.test/w/p2"]', false, '2026-12-01 09:00+00', null, '2026-11-30 09:00+00'),
  ('a4000000-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000010', 'New Book', 'Al Author', 'biology', 'pdf',
   null, null, false, null, null, '2026-12-02 09:00+00'),
  ('a4000000-0000-0000-0000-000000000003', 'b4000000-0000-0000-0000-000000000010', 'Closed Book', 'Al Author', 'biology', 'pdf',
   null, null, false, '2026-11-01 09:00+00', '2026-12-05 09:00+00', '2026-10-30 09:00+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('a4000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a4000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a4000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('a4000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001');

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, accepted_at, due_at, created_at) values
  -- Rae One: working on A of Open Book.
  ('94000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000011', 'b4000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001', '2026-12-01 10:00+00', '2026-12-20', '2026-12-01 09:30+00'),
  -- Rae Two: an old assignment for the whole book. Submitted A on her C row; C is released.
  ('94000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000012', 'b4000000-0000-0000-0000-000000000001',
   null, null, null, '2026-12-01 09:31+00'),
  -- Rae Three: on the closed book.
  ('94000000-0000-0000-0000-000000000003', 'a4000000-0000-0000-0000-000000000003', 'b4000000-0000-0000-0000-000000000013', 'b4000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001', '2026-11-02 10:00+00', null, '2026-11-02 09:00+00');

insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, coordinator_approval, coordinator_decided_at) values
  ('84000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000011', 'in_progress', null, null),
  ('84000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000012', 'in_progress', 'pending', null),
  ('84000000-0000-0000-0000-000000000003', 'a4000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000012', 'submitted', 'approved', '2026-12-03 09:00+00'),
  ('84000000-0000-0000-0000-000000000004', 'a4000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000013', 'submitted', 'pending', null);

insert into public.review_rubric_submissions (review_id, rubric_id, submitted_at) values
  ('84000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 09:00+00'),
  ('84000000-0000-0000-0000-000000000003', 'a0000002-0000-0000-0000-000000000002', '2026-12-02 09:00+00');

-- ── Helpers ──────────────────────────────────────────────────

-- API calls run as the signed-in user; checks on the tables run as the owner.

-- 'CODE: message (hint)', or 'no error'.
create function pg_temp.err(q text) returns text language plpgsql as $$
declare m text; d text; h text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail, h = pg_exception_hint;
  return m || ': ' || coalesce(d, '') || coalesce(' (' || nullif(h, '') || ')', '');
end;
$$;

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

-- The state of one assignment, as the dashboard reads it.
create function pg_temp.state(doc text, id text) returns text language sql as $$
  select a ->> 'state' from jsonb_array_elements(public.coordinator_assignments_json(array[doc::uuid])) a where a ->> 'id' = id;
$$;

create function pg_temp.events(doc text, kind text) returns bigint language sql as $$
  select count(*) from public.coordinator_events where document_id = doc::uuid and type = kind;
$$;

-- ── setDueDate ───────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000001', '2099-01-01') $$, '42501', null,
  'due date: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b4000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000001', '2099-01-01') $$),
  'FORBIDDEN: Another college manages this book.', 'due date: another college is refused');

select pg_temp.sign_in('b4000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000099', '2099-01-01') $$),
  'NOT_FOUND: Assignment not found.', 'due date: an unknown assignment is not found');
select is(pg_temp.err($$ select public.coordinator_set_due_date('not-an-id', '2099-01-01') $$),
  'NOT_FOUND: Assignment not found.', 'due date: a malformed id is not found');
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000002:a0000003-0000-0000-0000-000000000003', '2099-01-01') $$),
  'NOT_FOUND: Assignment not found.', 'due date: an old assignment with a rubric it does not cover is not found');
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000001', current_date - 1) $$),
  'VALIDATION: Choose today or a later date. (dueAt)', 'due date: a past day is refused');
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000003', '2099-01-01') $$),
  'CONFLICT: This cycle is closed.', 'due date: a closed cycle is refused');
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000002:a0000002-0000-0000-0000-000000000002', '2099-01-01') $$),
  'CONFLICT: This work is finished.', 'due date: released work is refused');

select is(public.coordinator_set_due_date('94000000-0000-0000-0000-000000000001', '2099-01-01') ->> 'institutionId', 'c4000000-0000-0000-0000-000000000001',
  'due date: returns the college''s data');
reset role;
select is((select due_at from public.document_assignments where id = '94000000-0000-0000-0000-000000000001'), '2099-01-01'::date, 'due date: saved');
select is(
  (select details from public.coordinator_events where type = 'due_date_changed' and assignment_id = '94000000-0000-0000-0000-000000000001'),
  '{"field": "dueAt", "from": "2026-12-20", "to": "2099-01-01"}', 'due date: recorded with the old and new day');
set local role authenticated;
select is(
  (select a ->> 'dueAt' from jsonb_array_elements(public.coordinator_set_due_date('94000000-0000-0000-0000-000000000001', '2099-01-03') -> 'data' -> 'assignments') a
    where a ->> 'id' = '94000000-0000-0000-0000-000000000001'),
  '2099-01-03', 'due date: the data returned already has the new day');
select is(public.coordinator_set_due_date('94000000-0000-0000-0000-000000000001', null) ->> 'institutionId', 'c4000000-0000-0000-0000-000000000001',
  'due date: can be cleared');
reset role;
select is((select due_at from public.document_assignments where id = '94000000-0000-0000-0000-000000000001'), null, 'due date: cleared');
set local role authenticated;
-- An old assignment for the whole book has one date for all its rubrics.
-- Here its other rubric is already released, so the date cannot change.
select is(pg_temp.err($$ select public.coordinator_set_due_date('94000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001', '2099-02-02') $$),
  'CONFLICT: This due date also covers finished work.', 'due date: not on an old assignment that also covers finished work');
reset role;
select is((select count(*)::int from public.coordinator_events where type = 'due_date_changed' and assignment_id = '94000000-0000-0000-0000-000000000002'),
  0, 'due date: nothing recorded when refused');
set local role authenticated;

-- ── approveReview and returnReview ───────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_approve_review('84000000-0000-0000-0000-000000000002') $$, '42501', null, 'approve: signed out cannot call it');
select throws_ok($$ select public.coordinator_return_review('84000000-0000-0000-0000-000000000002', 'x') $$, '42501', null, 'return: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b4000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_approve_review('84000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: Another college manages this book.', 'approve: another college is refused');

select pg_temp.sign_in('b4000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_approve_review('84000000-0000-0000-0000-000000000099') $$),
  'NOT_FOUND: Review not found.', 'approve: an unknown review is not found');
select is(pg_temp.err($$ select public.coordinator_approve_review('84000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This review is not waiting for you.', 'approve: work in progress is refused');
select is(pg_temp.err($$ select public.coordinator_approve_review('84000000-0000-0000-0000-000000000003') $$),
  'CONFLICT: This review is not waiting for you.', 'approve: a released review is refused');
select is(pg_temp.err($$ select public.coordinator_approve_review('84000000-0000-0000-0000-000000000004') $$),
  'CONFLICT: This cycle is closed.', 'approve: a closed cycle is refused');
select is(pg_temp.err($$ select public.coordinator_return_review('84000000-0000-0000-0000-000000000002', '   ') $$),
  'VALIDATION: Write a note for the reviewer. (note)', 'return: a note is required');

-- Rae Two's A was submitted on her C row. Returning A reopens A only.
reset role;
select is(pg_temp.state('a4000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001'),
  'submitted', 'return: A starts submitted');
set local role authenticated;
select is(public.coordinator_return_review('84000000-0000-0000-0000-000000000002', '  Add evidence to A3.  ') ->> 'institutionId', 'c4000000-0000-0000-0000-000000000001', 'return: returns the college');
reset role;
select is(pg_temp.state('a4000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001'),
  'returned', 'return: A is returned');
select is(pg_temp.state('a4000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000002:a0000002-0000-0000-0000-000000000002'),
  'released', 'return: C, on the same old row, stays released');
select is((select array_agg(rubric_id::text order by rubric_id) from public.review_rubric_submissions where review_id = '84000000-0000-0000-0000-000000000003'),
  array['a0000002-0000-0000-0000-000000000002'], 'return: only A''s submission is withdrawn');
select is((select (status, coordinator_approval, coordinator_note)::text from public.reviews where id = '84000000-0000-0000-0000-000000000002'),
  '(in_progress,changes_requested,"Add evidence to A3.")', 'return: the review reopens with the trimmed note');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_return_review('84000000-0000-0000-0000-000000000002', 'again') $$),
  'CONFLICT: This review is not waiting for you.', 'return: a returned review cannot be returned again');

-- She submits A again. With other rubrics still open the console keeps the
-- approval as it was, so the newer submission alone makes it submitted.
reset role;
insert into public.review_rubric_submissions (review_id, rubric_id, submitted_at) values
  ('84000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001', now() + interval '1 minute');
select is(pg_temp.state('a4000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001'),
  'submitted', 'return: a resubmitted rubric is waiting again, even before the approval is reset');
-- When her last rubric goes in, the console resets the approval. Then it is approved.
update public.reviews set coordinator_approval = 'pending', coordinator_note = null
 where id = '84000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(public.coordinator_approve_review('84000000-0000-0000-0000-000000000002') ->> 'institutionId', 'c4000000-0000-0000-0000-000000000001', 'approve: returns the college');
reset role;
select is(pg_temp.state('a4000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001'),
  'released', 'approve: released');
select is(
  -- One test transaction gives both the same time, so order by type.
  (select jsonb_agg(jsonb_build_object('type', type, 'assignment', assignment_id, 'rubric', rubric_id, 'actor', actor_id) order by type)
     from public.coordinator_events where document_id = 'a4000000-0000-0000-0000-000000000001' and type in ('review_returned', 'review_released')),
  '[{"type": "review_released", "assignment": "94000000-0000-0000-0000-000000000002", "rubric": "a0000001-0000-0000-0000-000000000001", "actor": "b4000000-0000-0000-0000-000000000001"},
    {"type": "review_returned", "assignment": "94000000-0000-0000-0000-000000000002", "rubric": "a0000001-0000-0000-0000-000000000001", "actor": "b4000000-0000-0000-0000-000000000001"}]',
  'approve and return: each recorded once, with the rubric and who did it');
set local role authenticated;

-- ── recordTraining ───────────────────────────────────────────

select is(pg_temp.err($$ select public.coordinator_record_training('b4000000-0000-0000-0000-000000000014', null, '2026-10-01') $$),
  'FORBIDDEN: Only the reviewer''s own college can record training.', 'training: another college''s reviewer is refused');
select is(pg_temp.err($$ select public.coordinator_record_training('b4000000-0000-0000-0000-000000000010', null, '2026-10-01') $$),
  'NOT_FOUND: Reviewer not found.', 'training: someone who is not a reviewer is not found');
select is(pg_temp.err($$ select public.coordinator_record_training('b4000000-0000-0000-0000-000000000011', null, current_date + 1) $$),
  'VALIDATION: Choose today or an earlier date. (completedOn)', 'training: a future day is refused');
select is(pg_temp.err($$ select public.coordinator_record_training('b4000000-0000-0000-0000-000000000011', 'a0000009-0000-0000-0000-000000000099', '2026-10-01') $$),
  'NOT_FOUND: Rubric not found.', 'training: an unknown rubric is not found');
select public.coordinator_record_training('b4000000-0000-0000-0000-000000000011', null, '2026-10-01');
select public.coordinator_record_training('b4000000-0000-0000-0000-000000000011', null, '2026-10-05');
select public.coordinator_record_training('b4000000-0000-0000-0000-000000000011', 'a0000001-0000-0000-0000-000000000001', '2026-10-02');
reset role;
select is(
  (select jsonb_agg(jsonb_build_object('kind', kind, 'on', completed_on, 'by', recorded_by) order by kind)
     from public.reviewer_training where user_id = 'b4000000-0000-0000-0000-000000000011'),
  '[{"by": "b4000000-0000-0000-0000-000000000001", "on": "2026-10-05", "kind": "hub"},
    {"by": "b4000000-0000-0000-0000-000000000001", "on": "2026-10-02", "kind": "rubric"}]',
  'training: one record per kind, the latest day wins, with who recorded it');
set local role authenticated;
select public.coordinator_record_training('b4000000-0000-0000-0000-000000000011', null, null);
reset role;
select is((select count(*) from public.reviewer_training where user_id = 'b4000000-0000-0000-0000-000000000011')::int, 1, 'training: no day clears it');
set local role authenticated;
select pg_temp.sign_in('b4000000-0000-0000-0000-000000000003');
select is(public.coordinator_record_training('b4000000-0000-0000-0000-000000000012', null, '2026-10-01') ->> 'institutionId', 'c4000000-0000-0000-0000-000000000001', 'training: a district account records for its colleges, and gets the college back');

-- ── logContact ───────────────────────────────────────────────

select pg_temp.sign_in('b4000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_log_contact('availability_asked', 'a4000000-0000-0000-0000-000000000001', null, 'a0000001-0000-0000-0000-000000000001',
  array['https://oer.example.test/w/p9'], null) $$),
  'VALIDATION: Choose at least one page of this book. (pages)', 'contact: pages must be the book''s');
select lives_ok($$ select public.coordinator_log_contact('availability_asked', 'a4000000-0000-0000-0000-000000000001', null, 'a0000001-0000-0000-0000-000000000001',
  array['https://oer.example.test/w/p2'], '2099-03-01') $$, 'contact: an availability ask is recorded');
reset role;
select is(
  (select details from public.coordinator_events where type = 'availability_asked' and document_id = 'a4000000-0000-0000-0000-000000000001'),
  '{"pages": ["https://oer.example.test/w/p2"], "dueAt": "2099-03-01"}', 'contact: the ask keeps its pages and day');
set local role authenticated;
-- Reminders still work after the cycle closes.
select lives_ok($$ select public.coordinator_log_contact('reminder_sent', null, '94000000-0000-0000-0000-000000000003', null, null, null) $$,
  'contact: a reminder on a closed book is recorded');
select is(pg_temp.err($$ select public.coordinator_log_contact('availability_asked', 'a4000000-0000-0000-0000-000000000002', null, 'a0000001-0000-0000-0000-000000000001', null, null) $$),
  'CONFLICT: Accept the submission first.', 'contact: asking for availability needs an accepted book');

select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('coordinator_envelope', 'coordinator_require_active', 'coordinator_assignment_row',
                        'coordinator_assignment_view', 'coordinator_submitted_review')
      and has_function_privilege('authenticated', p.oid, 'execute')),
  null, 'the write helpers cannot be called by signed-in users');

select * from finish();
rollback;
