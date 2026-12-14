-- One assignment per rubric: the key, the split of old whole-book rows, and
-- the old assign, accept and decline code under the new key.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- ── Fixtures ─────────────────────────────────────────────────
-- Rubric A = Accessibility, C = Copy Editing, R = Copyright Review.

insert into public.institutions (id, name) values ('c8000000-0000-0000-0000-000000000001', 'Ky College');

insert into auth.users (id, email) values
  ('b8000000-0000-0000-0000-000000000001', 'ky-coord@example.test'),
  ('b8000000-0000-0000-0000-000000000010', 'ky-author@example.test'),
  ('b8000000-0000-0000-0000-000000000011', 'ky-r1@example.test'),
  ('b8000000-0000-0000-0000-000000000012', 'ky-r2@example.test'),
  ('b8000000-0000-0000-0000-000000000013', 'ky-r3@example.test');

update public.users u set display_name = v.name, institution = 'Ky College', roles = v.roles
from (values
  ('b8000000-0000-0000-0000-000000000001'::uuid, 'Kim Coord', '{coordinator}'::text[]),
  ('b8000000-0000-0000-0000-000000000010'::uuid, 'Kai Author', '{author}'),
  ('b8000000-0000-0000-0000-000000000011'::uuid, 'Ray One', '{reviewer}'),
  ('b8000000-0000-0000-0000-000000000012'::uuid, 'Ray Two', '{reviewer}'),
  ('b8000000-0000-0000-0000-000000000013'::uuid, 'Ray Three', '{reviewer}')
) as v(id, name, roles)
where u.id = v.id;

insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, submission_scope, coordinator_released_at, created_at) values
  ('a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000010', 'Ky Split', 'Kai', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:00+00'),
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000010', 'Ky Keys', 'Kai', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:01+00'),
  ('a8000000-0000-0000-0000-000000000003', 'b8000000-0000-0000-0000-000000000010', 'Ky No Rubric', 'Kai', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:02+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('a8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a8000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a8000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('a8000000-0000-0000-0000-000000000002', 'a0000002-0000-0000-0000-000000000002');

-- Whole-book rows as the old code makes them. Ray One has a review on A only;
-- Ray Two has none yet.
insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, due_at, accepted_at, created_at) values
  ('98000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001',
   '2027-01-10', '2026-12-02 09:00+00', '2026-12-01 10:00+00'),
  ('98000000-0000-0000-0000-000000000002', 'a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000012', 'b8000000-0000-0000-0000-000000000001',
   null, null, '2026-12-01 10:01+00'),
  ('98000000-0000-0000-0000-000000000003', 'a8000000-0000-0000-0000-000000000003', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001',
   null, null, '2026-12-01 10:02+00');

insert into public.reviews (id, document_id, rubric_id, reviewer_id, status) values
  ('88000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000011', 'in_progress');

insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type, details) values
  ('a8000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001',
   'b8000000-0000-0000-0000-000000000001', 'due_date_changed', '{"field": "dueAt", "from": null, "to": "2027-01-10"}');

-- ── Helpers ──────────────────────────────────────────────────

create function pg_temp.err(q text) returns text language plpgsql as $$
declare m text; c text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics m = message_text, c = returned_sqlstate;
  return c;
end;
$$;

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

create function pg_temp.rows_of(doc text, reviewer text) returns text language sql as $$
  select string_agg(coalesce(r.title, '(none)') || ' ' || coalesce(to_char(a.due_at, 'YYYY-MM-DD'), '-')
                    || ' ' || (a.accepted_at is not null)::text, ', ' order by r.title)
    from public.document_assignments a
    left join public.rubrics r on r.id = a.rubric_id
   where a.document_id = doc::uuid and a.reviewer_id = reviewer::uuid;
$$;

-- ── Split of whole-book rows ─────────────────────────────────

select is(public.coordinator_split_assignment('98000000-0000-0000-0000-000000000001'), 1,
  'split: a row covers the rubrics its reviewer has reviews for');
select is(pg_temp.rows_of('a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000011'),
  'Accessibility 2027-01-10 true', 'split: the new row keeps the due date and the acceptance');
select is((select e.assignment_id from public.coordinator_events e where e.document_id = 'a8000000-0000-0000-0000-000000000001'),
  (select a.id from public.document_assignments a
    where a.document_id = 'a8000000-0000-0000-0000-000000000001' and a.reviewer_id = 'b8000000-0000-0000-0000-000000000011'),
  'split: the history follows the new row');
select is(public.coordinator_split_assignment('98000000-0000-0000-0000-000000000002'), 2,
  'split: before any review, a row covers every rubric of the book');
select is(pg_temp.rows_of('a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000012'),
  'Accessibility - false, Copy Editing - false', 'split: one row per rubric');
select is(public.coordinator_split_assignment('98000000-0000-0000-0000-000000000003'), 0,
  'split: a row that covers no rubric stays as it is');
select is((select count(*) from public.document_assignments where id = '98000000-0000-0000-0000-000000000003')::int, 1,
  'split: the row that covers no rubric is kept');
select is(public.coordinator_split_assignment((select id from public.document_assignments
   where document_id = 'a8000000-0000-0000-0000-000000000001' and reviewer_id = 'b8000000-0000-0000-0000-000000000011')), 0,
  'split: a row with a rubric is left alone');
select is((select count(*) from public.document_assignments where rubric_id is null and document_id = 'a8000000-0000-0000-0000-000000000001')::int, 0,
  'split: no whole-book row is left on the book');

-- ── The key ──────────────────────────────────────────────────

insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001');

select is(pg_temp.err($$ insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002') $$),
  'no error', 'key: one reviewer can hold two rubrics of one book');
select is(pg_temp.err($$ insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001') $$),
  '23505', 'key: not the same rubric twice while the first is open');

update public.document_assignments set removed_at = now()
 where document_id = 'a8000000-0000-0000-0000-000000000002' and reviewer_id = 'b8000000-0000-0000-0000-000000000011'
   and rubric_id = 'a0000001-0000-0000-0000-000000000001';
select is(pg_temp.err($$ insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001') $$),
  'no error', 'key: the same rubric again once the first has ended');

insert into public.document_assignments (document_id, invitee_name, invitee_email, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000002', 'New Person', 'new.person@example.test', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001');
select is(pg_temp.err($$ insert into public.document_assignments (document_id, invitee_name, invitee_email, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000002', 'New Person', 'New.Person@Example.test', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001') $$),
  '23505', 'key: one open invitation per email and rubric, in any case');

insert into public.document_assignments (document_id, reviewer_id, assigned_by) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000013', 'b8000000-0000-0000-0000-000000000001');
insert into public.document_assignments (document_id, reviewer_id, assigned_by) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000013', 'b8000000-0000-0000-0000-000000000001');
select is((select count(*) from public.document_assignments
            where document_id = 'a8000000-0000-0000-0000-000000000002' and reviewer_id = 'b8000000-0000-0000-0000-000000000013')::int, 1,
  'key: one whole-book row per reviewer, as before');

-- ── The old code under the new key ───────────────────────────

-- Old assign: the coordinator inserts the reviewers that have no row yet.
set local role authenticated;
select pg_temp.sign_in('b8000000-0000-0000-0000-000000000001');
select is((select count(*) from public.document_assignments
            where document_id = 'a8000000-0000-0000-0000-000000000002' and reviewer_id = 'b8000000-0000-0000-0000-000000000011')::int, 3,
  'old assign: the coordinator sees every row of a reviewer, so it skips them');
select is(pg_temp.err($$ insert into public.document_assignments (document_id, reviewer_id, assigned_by) values
  ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000012', 'b8000000-0000-0000-0000-000000000001') $$),
  'no error', 'old assign: a new reviewer gets a whole-book row');

-- Old accept: one acceptance no longer declines the others.
select pg_temp.sign_in('b8000000-0000-0000-0000-000000000012');
insert into public.document_acceptances (document_id, reviewer_id)
values ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000012');
reset role;
select is((select count(*) from public.document_assignments
            where document_id = 'a8000000-0000-0000-0000-000000000002' and declined_at is not null)::int, 0,
  'old accept: no other reviewer is declined');
select is((select count(*) from public.review_declines where document_id = 'a8000000-0000-0000-0000-000000000002')::int, 0,
  'old accept: no decline is recorded for the others');
select hasnt_trigger('public', 'document_acceptances', 'trg_auto_decline_other_assignments', 'old accept: the trigger is gone');

-- Old decline: counts for the work that existed then, not for work assigned later.
-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at)
values ('a8000000-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000013', 'Busy', '2026-12-05 09:00+00');
set local session_replication_role = origin;
update public.document_assignments set created_at = '2026-12-04 09:00+00'
 where document_id = 'a8000000-0000-0000-0000-000000000002' and reviewer_id = 'b8000000-0000-0000-0000-000000000013';
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, created_at) values
  ('a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000013', 'b8000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001', '2026-12-06 09:00+00');
-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at)
values ('a8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000013', 'Busy', '2026-12-05 09:00+00');
set local session_replication_role = origin;

select is((select string_agg(distinct a ->> 'state', ',') from jsonb_array_elements(public.coordinator_assignments_json(array['a8000000-0000-0000-0000-000000000002'::uuid])) a
            where a -> 'reviewer' ->> 'userId' = 'b8000000-0000-0000-0000-000000000013'),
  'declined', 'old decline: work that existed is declined');
select is((select a ->> 'state' from jsonb_array_elements(public.coordinator_assignments_json(array['a8000000-0000-0000-0000-000000000001'::uuid])) a
            where a -> 'reviewer' ->> 'userId' = 'b8000000-0000-0000-0000-000000000013'),
  'awaiting_acceptance', 'old decline: work assigned afterwards is not');

-- Old decline with one row per rubric: ends the open row only.
insert into public.documents (id, author_id, title, file_type, coordinator_released_at)
values ('a8000000-0000-0000-0000-000000000004', 'b8000000-0000-0000-0000-000000000010', 'Ky Ended', 'pdf', now());
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, removed_at, cancelled_at) values
  ('a8000000-0000-0000-0000-000000000004', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', now(), null),
  ('a8000000-0000-0000-0000-000000000004', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', null, null),
  ('a8000000-0000-0000-0000-000000000004', 'b8000000-0000-0000-0000-000000000012', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', null, now());
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
values ('a8000000-0000-0000-0000-000000000004', 'b8000000-0000-0000-0000-000000000011', 'a0000001-0000-0000-0000-000000000001', 'in_progress');
select lives_ok($$ insert into public.review_declines (document_id, reviewer_id, note)
  values ('a8000000-0000-0000-0000-000000000004', 'b8000000-0000-0000-0000-000000000011', 'No time') $$,
  'old decline: work started on a rubric that was taken away does not block it');
select is((select decline_note from public.document_assignments
            where document_id = 'a8000000-0000-0000-0000-000000000004' and rubric_id = 'a0000002-0000-0000-0000-000000000002'),
  'No time', 'old decline: the open rubric is declined');
select is((select count(*) from public.document_assignments
            where document_id = 'a8000000-0000-0000-0000-000000000004' and declined_at is not null)::int, 1,
  'old decline: removed and cancelled assignments keep their own ending');
select isnt((select coordinator_released_at from public.documents where id = 'a8000000-0000-0000-0000-000000000004'), null,
  'old decline: the book stays while it holds a started review, even of a removed assignment');

-- Old decline: what was written stays, and work nobody assigned counts.
insert into public.documents (id, author_id, title, file_type, coordinator_released_at)
select v.id::uuid, 'b8000000-0000-0000-0000-000000000010', 'Ky Kept', 'pdf', now()
  from (values ('a8000000-0000-0000-0000-000000000005'), ('a8000000-0000-0000-0000-000000000006')) v(id);
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('a8000000-0000-0000-0000-000000000005', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a8000000-0000-0000-0000-000000000005', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a8000000-0000-0000-0000-000000000006', 'b8000000-0000-0000-0000-000000000012', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001');
insert into public.reviews (document_id, reviewer_id, rubric_id, status, overall_comment, notes, submitted_at) values
  ('a8000000-0000-0000-0000-000000000005', 'b8000000-0000-0000-0000-000000000011', 'a0000001-0000-0000-0000-000000000001', 'assigned', 'Kept comment', null, null),
  ('a8000000-0000-0000-0000-000000000005', 'b8000000-0000-0000-0000-000000000011', 'a0000002-0000-0000-0000-000000000002', 'assigned', null, null, null),
  ('a8000000-0000-0000-0000-000000000005', 'b8000000-0000-0000-0000-000000000013', 'a0000001-0000-0000-0000-000000000001', 'submitted', null, 'Done', now()),
  ('a8000000-0000-0000-0000-000000000006', 'b8000000-0000-0000-0000-000000000012', 'a0000002-0000-0000-0000-000000000002', 'submitted', null, 'Done', now());
select lives_ok($$ insert into public.review_declines (document_id, reviewer_id, note)
  values ('a8000000-0000-0000-0000-000000000005', 'b8000000-0000-0000-0000-000000000011', 'No time') $$,
  'old decline: a review made ahead does not block it');
select is((select string_agg(overall_comment, ',') from public.reviews
            where document_id = 'a8000000-0000-0000-0000-000000000005' and reviewer_id = 'b8000000-0000-0000-0000-000000000011'),
  'Kept comment', 'old decline: a comment already written is kept');
select is((select count(*) from public.reviews
            where document_id = 'a8000000-0000-0000-0000-000000000005' and reviewer_id = 'b8000000-0000-0000-0000-000000000011')::int, 1,
  'old decline: the empty review made ahead is removed');
select isnt((select coordinator_released_at from public.documents where id = 'a8000000-0000-0000-0000-000000000005'), null,
  'old decline: the book stays while a review nobody assigned waits for the coordinator');
select throws_ok($$ insert into public.review_declines (document_id, reviewer_id, note)
  values ('a8000000-0000-0000-0000-000000000006', 'b8000000-0000-0000-0000-000000000012', 'No time') $$,
  '55000', null, 'old decline: refused when they started a rubric nobody assigned them');
select is((select count(*) from public.document_assignments
            where document_id = 'a8000000-0000-0000-0000-000000000006' and declined_at is not null)::int, 0,
  'old decline: a refused decline changes nothing');
update public.document_assignments set removed_at = now() where document_id = 'a8000000-0000-0000-0000-000000000006';
select throws_ok($$ insert into public.review_declines (document_id, reviewer_id, note)
  values ('a8000000-0000-0000-0000-000000000006', 'b8000000-0000-0000-0000-000000000012', 'No time') $$,
  '55000', null, 'old decline: refused for that review also when nothing else is open');

-- Nobody started anything: the book goes back, whatever ended the other rows.
insert into public.documents (id, author_id, title, file_type, coordinator_released_at)
values ('a8000000-0000-0000-0000-000000000007', 'b8000000-0000-0000-0000-000000000010', 'Ky Back', 'pdf', now());
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, cancelled_at) values
  ('a8000000-0000-0000-0000-000000000007', 'b8000000-0000-0000-0000-000000000012', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', now()),
  ('a8000000-0000-0000-0000-000000000007', 'b8000000-0000-0000-0000-000000000011', 'b8000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', null);
select lives_ok($$ insert into public.review_declines (document_id, reviewer_id, note)
  values ('a8000000-0000-0000-0000-000000000007', 'b8000000-0000-0000-0000-000000000011', 'No time') $$,
  'old decline: the last open reviewer can decline');
select is((select coordinator_released_at from public.documents where id = 'a8000000-0000-0000-0000-000000000007'), null,
  'old decline: the book goes back once nobody has open or started work');

select * from finish();
rollback;
