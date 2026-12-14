-- The coordinator API beside data the old screens made, and who may claim what.
--   old whole-book assignments, old declines, reviews begun without an assignment
--   a book or an author changing hands
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

-- ── Fixtures ─────────────────────────────────────────────────
-- Rubric A = Accessibility, C = Copy Editing.

insert into public.institutions (id, name) values
  ('cd000000-0000-0000-0000-000000000001', 'Mx Alpha'),
  ('cd000000-0000-0000-0000-000000000002', 'Mx Beta');

insert into auth.users (id, email, email_confirmed_at) values
  ('bd000000-0000-0000-0000-000000000001', 'mx-coord@example.test',  now()),
  ('bd000000-0000-0000-0000-000000000002', 'mx-moved@example.test',  now()),
  ('bd000000-0000-0000-0000-000000000010', 'mx-author@example.test', now()),
  ('bd000000-0000-0000-0000-000000000011', 'mx-r1@example.test',     now()),
  ('bd000000-0000-0000-0000-000000000012', 'mx-r2@example.test',     now()),
  ('bd000000-0000-0000-0000-000000000013', 'mx-r3@example.test',     now()),
  ('bd000000-0000-0000-0000-000000000014', 'mx-r4@example.test',     now()),
  ('bd000000-0000-0000-0000-000000000015', 'mx-r5@example.test',     now()),
  ('bd000000-0000-0000-0000-000000000016', 'mx-r6@example.test',     now());

-- Max coordinated Alpha when Claim was submitted, and now coordinates Beta only.
update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('bd000000-0000-0000-0000-000000000001'::uuid, 'Mia Coord',  'Mx Alpha', '{coordinator}'::text[]),
  ('bd000000-0000-0000-0000-000000000002'::uuid, 'Max Moved',  'Mx Beta',  '{coordinator}'),
  ('bd000000-0000-0000-0000-000000000010'::uuid, 'Mo Author',  'Mx Alpha', '{author}'),
  ('bd000000-0000-0000-0000-000000000011'::uuid, 'Ro One',     'Mx Alpha', '{reviewer}'),
  ('bd000000-0000-0000-0000-000000000012'::uuid, 'Ro Two',     'Mx Alpha', '{reviewer}'),
  ('bd000000-0000-0000-0000-000000000013'::uuid, 'Ro Three',   'Mx Alpha', '{reviewer}'),
  ('bd000000-0000-0000-0000-000000000014'::uuid, 'Ro Four',    'Mx Alpha', '{reviewer}'),
  ('bd000000-0000-0000-0000-000000000015'::uuid, 'Ro Five',    'Mx Alpha', '{reviewer}'),
  ('bd000000-0000-0000-0000-000000000016'::uuid, 'Ro Six',     'Mx Alpha', '{reviewer}')
) as v(id, name, college, roles)
where u.id = v.id;

-- Claim: submitted by Max for someone who has not joined. Mine: Mia's, just saved.
-- Old: worked on through the old screens. Self: a review nobody assigned. Closed.
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, submission_scope,
                              coordinator_released_at, cycle_closed_at, submitted_by, author_email, managing_institution_id, created_at) values
  ('ad000000-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000002', 'Mx Claim', 'X', 'biology', 'pdf', false, '{organization}',
   null, null, 'bd000000-0000-0000-0000-000000000002', 'mx-wanted@example.test', 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:00+00'),
  ('ad000000-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000001', 'Mx Mine', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-12-01 09:00+00', null, null, null, 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:01+00'),
  ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000010', 'Mx Old', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-12-01 09:00+00', null, null, null, 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:02+00'),
  ('ad000000-0000-0000-0000-000000000004', 'bd000000-0000-0000-0000-000000000010', 'Mx Self', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-12-01 09:00+00', null, null, null, 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:03+00'),
  ('ad000000-0000-0000-0000-000000000005', 'bd000000-0000-0000-0000-000000000010', 'Mx Closed', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-11-01 09:00+00', '2026-12-01 09:00+00', null, null, 'cd000000-0000-0000-0000-000000000001', '2026-10-01 08:00+00');

insert into public.document_rubrics (document_id, rubric_id, assigned_at)
select d.id, r.id, d.created_at + r.k * interval '1 second'
  from public.documents d
  cross join (values ('a0000001-0000-0000-0000-000000000001'::uuid, 1), ('a0000002-0000-0000-0000-000000000002'::uuid, 2)) r(id, k)
 where d.id::text like 'ad000000%' and (d.title <> 'Mx Self' or r.k = 1);

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, created_at) values
  -- Ro One reviews A of Claim and of Mine.
  ('9d000000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000011',
   'bd000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:00+00'),
  ('9d000000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000011',
   'bd000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:01+00'),
  -- Old whole-book rows on Old: Two and Three not started, Four with work on A.
  ('9d000000-0000-0000-0000-000000000012', 'ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000012',
   'bd000000-0000-0000-0000-000000000001', null, '2026-12-02 08:02+00'),
  ('9d000000-0000-0000-0000-000000000013', 'ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000013',
   'bd000000-0000-0000-0000-000000000001', null, '2026-12-02 08:03+00'),
  ('9d000000-0000-0000-0000-000000000014', 'ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000014',
   'bd000000-0000-0000-0000-000000000001', null, '2026-12-02 08:04+00'),
  -- Five and Six declined Old on the old page; Six had saved work on A.
  ('9d000000-0000-0000-0000-000000000015', 'ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000015',
   'bd000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:05+00'),
  ('9d000000-0000-0000-0000-000000000016', 'ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000016',
   'bd000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:06+00');
update public.document_assignments set due_at = '2099-05-05' where id = '9d000000-0000-0000-0000-000000000012';
-- Two had no college when assigned.
update public.document_assignments set credit_institution_id = null where id = '9d000000-0000-0000-0000-000000000012';

-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at) values
  ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000015', 'Busy', '2026-12-03 08:00+00'),
  ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000016', 'Busy', '2026-12-03 08:00+00');
set local session_replication_role = origin;

insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, notes, submitted_at) values
  -- The old assign makes these ahead of time.
  ('8d000000-0000-0000-0000-000000000031', 'ad000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000013', 'assigned', null, null),
  ('8d000000-0000-0000-0000-000000000032', 'ad000000-0000-0000-0000-000000000003', 'a0000002-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000013', 'assigned', null, null),
  ('8d000000-0000-0000-0000-000000000041', 'ad000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000014', 'in_progress', 'Half done', null),
  ('8d000000-0000-0000-0000-000000000042', 'ad000000-0000-0000-0000-000000000003', 'a0000002-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000014', 'assigned', null, null),
  ('8d000000-0000-0000-0000-000000000061', 'ad000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000016', 'in_progress', 'Half done', null),
  -- Nobody assigned these: One submitted A of Old and A of Self.
  ('8d000000-0000-0000-0000-000000000011', 'ad000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000011', 'submitted', 'Done', '2026-12-04 09:00+00'),
  ('8d000000-0000-0000-0000-000000000012', 'ad000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000011', 'submitted', 'Done', '2026-12-04 09:00+00');

-- ── Helpers ──────────────────────────────────────────────────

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

create function pg_temp.states(doc text, who text) returns text language sql security definer as $$
  select string_agg(r.title || '=' || (a ->> 'state'), ', ' order by r.title, a ->> 'assignedAt')
    from jsonb_array_elements(public.coordinator_assignments_json(array[doc::uuid])) a
    join public.rubrics r on r.id = (a ->> 'rubricId')::uuid
   where a -> 'reviewer' ->> 'userId' = who;
$$;

create function pg_temp.value(q text) returns text language plpgsql security definer as $$
declare v text;
begin
  execute q into v;
  return v;
end;
$$;

-- ── Who may claim a book ─────────────────────────────────────

set local role authenticated;
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000002');
select throws_ok($$ update public.documents set author_email = 'mx-evil@example.test' where id = 'ad000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'claim: a client cannot change who a book waits for');
select is(pg_temp.err($$ select public.coordinator_register_submission('ad000000-0000-0000-0000-000000000001', 'mx-author@example.test', 'cd000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: Only the college that manages this book can change its author.', 'claim: a submitter who left the college cannot take the book along');
select is(pg_temp.value($$ select managing_institution_id from public.documents where id = 'ad000000-0000-0000-0000-000000000001' $$),
  'cd000000-0000-0000-0000-000000000001', 'claim: the book stays with its college');

-- One's profile shows another email than the one they sign in with.
reset role;
update public.users set email = 'ro.one@elsewhere.test' where id = 'bd000000-0000-0000-0000-000000000011';
set local role authenticated;
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_register_submission('ad000000-0000-0000-0000-000000000002', 'mx-r1@example.test', 'cd000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This person is reviewing the book.', 'claim: a current reviewer cannot become the author, by their sign-in email');

-- One changes their sign-in email to the one Claim waits for.
reset role;
update auth.users set email = 'mx-wanted@example.test' where id = 'bd000000-0000-0000-0000-000000000011';
select is(pg_temp.value($$ select author_id from public.documents where id = 'ad000000-0000-0000-0000-000000000001' $$),
  'bd000000-0000-0000-0000-000000000002', 'claim: a current reviewer does not become the author by changing their email');

-- ── Old assignments under the new functions ──────────────────

set local role authenticated;
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_set_due_date('9d000000-0000-0000-0000-000000000014:a0000002-0000-0000-0000-000000000002', '2099-03-03') $$),
  'no error', 'old row: one rubric can get its own due date');
select is(pg_temp.value($$ select string_agg(coalesce(due_at::text, 'none'), ', ' order by rubric_id) from public.document_assignments
                            where document_id = 'ad000000-0000-0000-0000-000000000003' and reviewer_id = 'bd000000-0000-0000-0000-000000000014' $$),
  'none, 2099-03-03', 'old row: the other rubric keeps its own');

select is(pg_temp.err($$ select public.coordinator_reassign('9d000000-0000-0000-0000-000000000012:a0000002-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000011', null, null, null, null, false) $$),
  'no error', 'old row: one rubric can be reassigned');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000012'),
  'Accessibility=awaiting_acceptance, Copy Editing=removed', 'old row: the old reviewer loses that rubric only');
select is(pg_temp.value($$ select due_at from public.document_assignments where document_id = 'ad000000-0000-0000-0000-000000000003'
                             and reviewer_id = 'bd000000-0000-0000-0000-000000000011' and rubric_id = 'a0000002-0000-0000-0000-000000000002' $$),
  '2099-05-05', 'old row: the new reviewer gets the same due date');
select is(pg_temp.value($$ select count(*) from public.document_assignments where document_id = 'ad000000-0000-0000-0000-000000000003'
                             and reviewer_id = 'bd000000-0000-0000-0000-000000000012' and credit_institution_id is not null $$),
  '0', 'old row: splitting does not fill in a college the reviewer did not have');

-- Four began A on the old console; C still waits.
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000014');
select is(pg_temp.err($$ select public.coordinator_decline_document('ad000000-0000-0000-0000-000000000003', 'Too busy') $$),
  'no error', 'old row: the waiting rubric can be declined');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000014'),
  'Accessibility=in_progress, Copy Editing=declined', 'old row: work already begun is not declined with it');

-- Three accepts work whose review rows the old assign made.
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000013');
select is(pg_temp.err($$ select public.coordinator_accept_document('ad000000-0000-0000-0000-000000000003') $$), 'no error', 'accept: an old assignment');
select is(pg_temp.value($$ select string_agg(distinct status::text, ',') from public.reviews where document_id = 'ad000000-0000-0000-0000-000000000003'
                             and reviewer_id = 'bd000000-0000-0000-0000-000000000013' $$),
  'in_progress', 'accept: the reviews made ahead of time are ready to work on');

-- ── Old declines ─────────────────────────────────────────────

select pg_temp.sign_in('bd000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_assign_reviewer('ad000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', null, null,
  'bd000000-0000-0000-0000-000000000016', null, null, null, null, false) $$),
  'CONFLICT: This person already has, or had, a review for this rubric.', 'old decline: not again when there is a draft');
select is(pg_temp.err($$ select public.coordinator_assign_reviewer('ad000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', null, null,
  'bd000000-0000-0000-0000-000000000015', null, null, null, null, false) $$),
  'no error', 'old decline: can be asked again');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000015'),
  'Accessibility=declined, Accessibility=awaiting_acceptance', 'old decline: the first answer stays in the history');
select is(pg_temp.value($$ select decline_note from public.document_assignments where id = '9d000000-0000-0000-0000-000000000015' $$),
  'Busy', 'old decline: the reason is kept');
select is(pg_temp.value($$ select count(*) from public.review_declines where document_id = 'ad000000-0000-0000-0000-000000000003'
                             and reviewer_id = 'bd000000-0000-0000-0000-000000000015' $$),
  '0', 'old decline: the old page shows the book to them again');
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000015');
insert into public.review_declines (document_id, reviewer_id, note) values
  ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000015', 'Still busy');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000015'),
  'Accessibility=declined, Accessibility=declined', 'old decline: a second one on the old page counts too');

-- ── The old assign and accept ────────────────────────────────

select pg_temp.sign_in('bd000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ insert into public.document_assignments (document_id, reviewer_id, assigned_by) values
  ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000011', 'bd000000-0000-0000-0000-000000000001') $$),
  'no error', 'old assign: someone who already has work on the book is skipped');
select is(pg_temp.value($$ select count(*) from public.document_assignments where document_id = 'ad000000-0000-0000-0000-000000000003'
                             and reviewer_id = 'bd000000-0000-0000-0000-000000000011' and rubric_id is null $$),
  '0', 'old assign: no whole-book row beside a rubric of it');
select throws_ok($$ insert into public.document_assignments (document_id, reviewer_id, assigned_by) values
  ('ad000000-0000-0000-0000-000000000005', 'bd000000-0000-0000-0000-000000000012', 'bd000000-0000-0000-0000-000000000001') $$,
  'P0001', null, 'old assign: not on a closed cycle');

select pg_temp.sign_in('bd000000-0000-0000-0000-000000000012');
insert into public.document_acceptances (document_id, reviewer_id) values ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000012');
reset role;
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000012', 'bd000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002');
update public.document_acceptances set reviewer_id = reviewer_id
 where document_id = 'ad000000-0000-0000-0000-000000000003' and reviewer_id = 'bd000000-0000-0000-0000-000000000012';
select is(pg_temp.states('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000012'),
  'Accessibility=not_started, Copy Editing=removed, Copy Editing=not_started', 'old accept: accepting the same book again accepts later work');

-- ── Reviews nobody assigned ──────────────────────────────────

set local role authenticated;
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000001');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000011'),
  'Accessibility=submitted, Copy Editing=awaiting_acceptance', 'unassigned: still shown after the reviewer is assigned another rubric');
select is(pg_temp.err($$ select public.coordinator_approve_review('8d000000-0000-0000-0000-000000000011') $$), 'no error', 'unassigned: can still be approved');
reset role;
insert into public.reviews (document_id, rubric_id, reviewer_id, status) values
  ('ad000000-0000-0000-0000-000000000002', 'a0000002-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000011', 'in_progress');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000011'),
  'Accessibility=awaiting_acceptance', 'unassigned: an empty review the old accept made is not work');

set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_close_cycle('ad000000-0000-0000-0000-000000000004', false) $$),
  'CONFLICT: Some work is not finished. ({"assignments": 1, "submittedReviews": 1})', 'unassigned: closing asks about it');
select is(pg_temp.err($$ select public.coordinator_close_cycle('ad000000-0000-0000-0000-000000000004', true) $$), 'no error', 'unassigned: closing can cancel it');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000004', 'bd000000-0000-0000-0000-000000000011'), 'Accessibility=cancelled', 'unassigned: it shows as cancelled');
select is(pg_temp.value($$ select count(*) from public.coordinator_events where document_id = 'ad000000-0000-0000-0000-000000000004' and type = 'assignment_cancelled' $$),
  '1', 'unassigned: the cancellation is recorded');

-- ── Editing ──────────────────────────────────────────────────

select is(pg_temp.err($$ select public.coordinator_update_submission('ad000000-0000-0000-0000-000000000003',
  '{"rubricIds": ["a0000002-0000-0000-0000-000000000002", "a0000001-0000-0000-0000-000000000001"]}') $$), 'no error', 'edit: the same rubrics in another order');
select is(pg_temp.value($$ select count(*) from public.coordinator_events where document_id = 'ad000000-0000-0000-0000-000000000003' and type = 'submission_edited' $$),
  '0', 'edit: another order is not a change');
select is(pg_temp.err($$ select public.coordinator_update_submission('ad000000-0000-0000-0000-000000000003',
  '{"rubricIds": ["a0000003-0000-0000-0000-000000000003", "a0000002-0000-0000-0000-000000000002", "a0000001-0000-0000-0000-000000000001"]}') $$), 'no error', 'edit: add a rubric');
select is(pg_temp.value($$ select details ->> 'to' from public.coordinator_events where document_id = 'ad000000-0000-0000-0000-000000000003' and type = 'submission_edited' $$),
  'Accessibility, Copy Editing, Copyright Review', 'edit: an added rubric goes last, as it is stored');
select is(pg_temp.value($$ select count(*) from public.document_rubrics where document_id = 'ad000000-0000-0000-0000-000000000003' $$), '3', 'edit: the rubric is added');

-- ── The author is whoever joined, not an email ───────────────
-- Own: Mia submits her own book under her own email.

reset role;
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, submission_scope,
                              coordinator_released_at, managing_institution_id, created_at) values
  ('ad000000-0000-0000-0000-000000000006', 'bd000000-0000-0000-0000-000000000001', 'Mx Own', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-12-01 09:00+00', 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:05+00'),
  ('ad000000-0000-0000-0000-000000000007', 'bd000000-0000-0000-0000-000000000010', 'Mx Invite', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-12-01 09:00+00', 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:06+00'),
  ('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000010', 'Mx Decline', 'X', 'biology', 'pdf', false, '{organization}',
   '2026-12-01 09:00+00', 'cd000000-0000-0000-0000-000000000001', '2026-12-01 08:07+00');
insert into public.document_rubrics (document_id, rubric_id, assigned_at)
select d.id, r.id, d.created_at + r.k * interval '1 second'
  from public.documents d
  cross join (values ('a0000001-0000-0000-0000-000000000001'::uuid, 1), ('a0000002-0000-0000-0000-000000000002'::uuid, 2),
                     ('a0000003-0000-0000-0000-000000000003'::uuid, 3)) r(id, k)
 where d.title = 'Mx Decline' or (d.title in ('Mx Own', 'Mx Invite') and r.k < 3);

set local role authenticated;
select pg_temp.sign_in('bd000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_register_submission('ad000000-0000-0000-0000-000000000006', 'mx-coord@example.test', 'cd000000-0000-0000-0000-000000000001') $$),
  'no error', 'own: the submitter can name themselves');
select is(pg_temp.err($$ select public.coordinator_register_submission('ad000000-0000-0000-0000-000000000006', 'mx-author@example.test', 'cd000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: The author has already joined.', 'own: the book then cannot go to someone else');
reset role;
update auth.users set email = 'mx-coord-new@example.test' where id = 'bd000000-0000-0000-0000-000000000001';
update public.users set email = 'mx-coord-new@example.test', roles = '{coordinator,reviewer}' where id = 'bd000000-0000-0000-0000-000000000001';
insert into auth.users (id, email, email_confirmed_at) values ('bd000000-0000-0000-0000-000000000020', 'mx-coord@example.test', now());
select is(pg_temp.value($$ select author_id from public.documents where id = 'ad000000-0000-0000-0000-000000000006' $$),
  'bd000000-0000-0000-0000-000000000001', 'own: whoever later gets the author''s old email does not get the book');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_assign_reviewer('ad000000-0000-0000-0000-000000000006', 'a0000001-0000-0000-0000-000000000001', null, null,
  'bd000000-0000-0000-0000-000000000001', null, null, null, null, false) $$),
  'VALIDATION: Authors cannot review their own book. (reviewer)', 'own: the author cannot review it under a new email');

-- ── An invitation beside an old whole-book assignment ────────
-- Two was invited to A by an email they did not use yet, then assigned the whole book on the old page.

select is(pg_temp.err($$ select public.coordinator_assign_reviewer('ad000000-0000-0000-0000-000000000007', 'a0000001-0000-0000-0000-000000000001', null, null,
  null, 'Ro Two', 'mx-two-new@example.test', null, 'unpaid', false) $$), 'no error', 'invite: by an email without an account');
insert into public.document_assignments (document_id, reviewer_id, assigned_by) values
  ('ad000000-0000-0000-0000-000000000007', 'bd000000-0000-0000-0000-000000000012', 'bd000000-0000-0000-0000-000000000001');
reset role;
update auth.users set email = 'mx-two-new@example.test' where id = 'bd000000-0000-0000-0000-000000000012';
select is(pg_temp.states('ad000000-0000-0000-0000-000000000007', 'bd000000-0000-0000-0000-000000000012'),
  'Accessibility=awaiting_acceptance, Copy Editing=awaiting_acceptance', 'invite: each rubric once after they confirm that email');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_close_cycle('ad000000-0000-0000-0000-000000000007', true) $$), 'no error', 'invite: the cycle can still close');

-- ── An old decline and reviews nobody assigned ───────────────
-- Five began A and the old page declined the book; then began Copyright.

reset role;
insert into public.reviews (document_id, rubric_id, reviewer_id, status, notes, created_at) values
  ('ad000000-0000-0000-0000-000000000008', 'a0000001-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000015', 'in_progress', 'Half done', '2026-12-02 08:00+00'),
  ('ad000000-0000-0000-0000-000000000008', 'a0000003-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000015', 'in_progress', 'New', '2026-12-04 08:00+00');
-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at) values
  ('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000015', 'Busy', '2026-12-03 08:00+00');
set local session_replication_role = origin;
select is(pg_temp.states('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000015'),
  'Accessibility=declined, Copyright Review=in_progress', 'unassigned: a decline does not end work begun after it');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_assign_reviewer('ad000000-0000-0000-0000-000000000008', 'a0000002-0000-0000-0000-000000000002', null, null,
  'bd000000-0000-0000-0000-000000000015', null, null, null, null, false) $$), 'no error', 'unassigned: another rubric can be assigned');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000015'),
  'Accessibility=declined, Copy Editing=awaiting_acceptance, Copyright Review=in_progress', 'unassigned: the declined work stays declined');

-- Six is assigned A of Decline; the old accept makes empty reviews for the rest; then they decline the book.
reset role;
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, created_at) values
  ('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000016', 'bd000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:00+00');
insert into public.reviews (document_id, rubric_id, reviewer_id, status, created_at)
select 'ad000000-0000-0000-0000-000000000008', r.id, 'bd000000-0000-0000-0000-000000000016', 'in_progress', '2026-12-02 09:00+00'
  from public.rubrics r where r.id in ('a0000001-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002');
-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at) values
  ('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000016', 'Busy', '2026-12-03 08:00+00');
set local session_replication_role = origin;
select is(pg_temp.states('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000016'),
  'Accessibility=declined', 'unassigned: an empty review is not declined work');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_assign_reviewer('ad000000-0000-0000-0000-000000000008', 'a0000002-0000-0000-0000-000000000002', null, null,
  'bd000000-0000-0000-0000-000000000016', null, null, null, null, false) $$), 'no error', 'unassigned: the rubric they only opened can be assigned');
select is(pg_temp.states('ad000000-0000-0000-0000-000000000008', 'bd000000-0000-0000-0000-000000000016'),
  'Accessibility=declined, Copy Editing=awaiting_acceptance', 'unassigned: no decline is recorded for it');

select * from finish();
rollback;
