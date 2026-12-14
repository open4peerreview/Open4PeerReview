-- Coordinator API: writes that create or end assignments.
--   coordinator_assign_reviewer(...)       assignReviewer
--   coordinator_remove_reviewer(id)        removeReviewer
--   coordinator_reassign(id, ...)          reassign
--   coordinator_close_cycle(book, cancel)  closeCycle
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

-- ── Fixtures ─────────────────────────────────────────────────
-- Rubric A = Accessibility, C = Copy Editing, R = Copyright Review.

insert into public.districts (id, name) values ('da000000-0000-0000-0000-000000000001', 'As District');
insert into public.institutions (id, name, district_id) values
  ('ca000000-0000-0000-0000-000000000001', 'As Alpha', 'da000000-0000-0000-0000-000000000001'),
  ('ca000000-0000-0000-0000-000000000002', 'As Beta',  'da000000-0000-0000-0000-000000000001');

insert into auth.users (id, email, email_confirmed_at) values
  ('ba000000-0000-0000-0000-000000000001', 'as-coord-a@example.test', now()),
  ('ba000000-0000-0000-0000-000000000002', 'as-coord-b@example.test', now()),
  ('ba000000-0000-0000-0000-000000000010', 'as-author@example.test',  now()),
  ('ba000000-0000-0000-0000-000000000011', 'as-r1@example.test',      now()),
  ('ba000000-0000-0000-0000-000000000012', 'as-r2@example.test',      now()),
  ('ba000000-0000-0000-0000-000000000013', 'as-r3@example.test',      now()),
  ('ba000000-0000-0000-0000-000000000014', 'as-rb@example.test',      now()),
  ('ba000000-0000-0000-0000-000000000015', 'as-rx@example.test',      now()),
  ('ba000000-0000-0000-0000-000000000016', 'as-plain@example.test',   now());

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('ba000000-0000-0000-0000-000000000001'::uuid, 'Ana Coord',   'As Alpha', '{coordinator}'::text[]),
  ('ba000000-0000-0000-0000-000000000002'::uuid, 'Bo Coord',    'As Beta',  '{coordinator}'),
  ('ba000000-0000-0000-0000-000000000010'::uuid, 'Al Author',   'As Alpha', '{author,reviewer}'),
  ('ba000000-0000-0000-0000-000000000011'::uuid, 'Ria One',     'As Alpha', '{reviewer}'),
  ('ba000000-0000-0000-0000-000000000012'::uuid, 'Ria Two',     'As Alpha', '{reviewer}'),
  ('ba000000-0000-0000-0000-000000000013'::uuid, 'Ria Three',   'As Alpha', '{reviewer}'),
  ('ba000000-0000-0000-0000-000000000014'::uuid, 'Ria Beta',    'As Beta',  '{reviewer}'),
  ('ba000000-0000-0000-0000-000000000015'::uuid, 'Ria Nowhere', null,       '{reviewer}'),
  ('ba000000-0000-0000-0000-000000000016'::uuid, 'Pat Plain',   'As Alpha', '{author}')
) as v(id, name, college, roles)
where u.id = v.id;

-- Open (accepted web book, two pages), New (not accepted), Closed, Closing.
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, source_url, pages, is_draft,
                              submission_scope, coordinator_released_at, cycle_closed_at, created_at) values
  ('aa000000-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000010', 'As Open', 'Al', 'biology', 'html',
   'https://oer.example.test/as/1', '["https://oer.example.test/as/2"]', false, '{organization}', '2026-12-01 09:00+00', null, '2026-12-01 08:00+00'),
  ('aa000000-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000010', 'As New', 'Al', 'biology', 'pdf',
   null, null, false, '{organization}', null, null, '2026-12-01 08:01+00'),
  ('aa000000-0000-0000-0000-000000000003', 'ba000000-0000-0000-0000-000000000010', 'As Closed', 'Al', 'biology', 'pdf',
   null, null, false, '{organization}', '2026-11-01 09:00+00', '2026-12-05 09:00+00', '2026-10-01 08:00+00'),
  ('aa000000-0000-0000-0000-000000000004', 'ba000000-0000-0000-0000-000000000010', 'As Closing', 'Al', 'biology', 'pdf',
   null, null, false, '{organization}', '2026-12-01 09:00+00', null, '2026-12-01 08:02+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('aa000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('aa000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001'),
  ('aa000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001'),
  ('aa000000-0000-0000-0000-000000000004', 'a0000002-0000-0000-0000-000000000002'),
  ('aa000000-0000-0000-0000-000000000004', 'a0000003-0000-0000-0000-000000000003');

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, accepted_at, due_at, page_scope, created_at) values
  -- Ria Three works on A of Open.
  ('9a000000-0000-0000-0000-000000000003', 'aa000000-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000013',
   'ba000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 09:00+00', '2099-02-01',
   '{https://oer.example.test/as/2}', '2026-12-02 08:00+00'),
  -- Ria Two: an old whole-book row on Open (covers A and C), not answered.
  ('9a000000-0000-0000-0000-000000000002', 'aa000000-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000012',
   'ba000000-0000-0000-0000-000000000001', null, null, null, null, '2026-12-02 08:01+00'),
  -- Closing: Ria One released A; Ria Two submitted C; nobody on R.
  ('9a000000-0000-0000-0000-000000000011', 'aa000000-0000-0000-0000-000000000004', 'ba000000-0000-0000-0000-000000000011',
   'ba000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 09:00+00', null, null, '2026-12-02 08:02+00'),
  ('9a000000-0000-0000-0000-000000000012', 'aa000000-0000-0000-0000-000000000004', 'ba000000-0000-0000-0000-000000000012',
   'ba000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', '2026-12-02 09:00+00', null, null, '2026-12-02 08:03+00');

-- Ria Nowhere: asked for C of Open on the old page, then declined the book there.
insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, created_at) values
  ('9a000000-0000-0000-0000-000000000005', 'aa000000-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000015',
   'ba000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', '2026-12-02 08:05+00');
-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at) values
  ('aa000000-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000015', 'Busy', '2026-12-03 08:00+00');
set local session_replication_role = origin;

-- Ria Three's review was moved from another console onto the old path; the
-- notes count as work.
insert into public.reviews (document_id, rubric_id, reviewer_id, status, notes, coordinator_approval, coordinator_decided_at, submitted_at) values
  ('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000013', 'in_progress', 'Half done', null, null, null),
  ('aa000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011', 'submitted', 'Done', 'approved', '2026-12-04 09:00+00', '2026-12-03 09:00+00'),
  ('aa000000-0000-0000-0000-000000000004', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000012', 'submitted', 'Done', 'pending', null, '2026-12-03 09:00+00');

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

-- The newest entry for one rubric of a book and one person (id or email), as the dashboard reads it.
create function pg_temp.entry(doc text, rubric text, who text) returns jsonb language sql security definer as $$
  select a from jsonb_array_elements(public.coordinator_assignments_json(array[doc::uuid])) a
   where a ->> 'rubricId' = rubric and (a -> 'reviewer' ->> 'userId' = who or lower(a -> 'reviewer' ->> 'email') = lower(who))
   order by a ->> 'assignedAt' desc, a ->> 'state' in ('declined', 'removed', 'cancelled')
   limit 1;
$$;

create function pg_temp.details(doc text, kind text) returns jsonb language sql security definer as $$
  select details from public.coordinator_events where document_id = doc::uuid and type = kind;
$$;

create function pg_temp.events(doc text, kind text) returns bigint language sql security definer as $$
  select count(*) from public.coordinator_events where document_id = doc::uuid and type = kind;
$$;

-- Shorthands for the calls: (book, rubric, pages, due, reviewer, name, email, college, paidBy, approved).
create function pg_temp.assign(doc text, rubric text, who text, paid text default null, ok boolean default false,
  pages text[] default null, due date default '2099-01-01') returns text language sql as $$
  select pg_temp.err(format('select public.coordinator_assign_reviewer(%L, %L, %L, %L, %L, null, null, null, %L, %L)',
                            doc, rubric, pages, due, who, paid, ok));
$$;

create function pg_temp.invite(doc text, rubric text, name text, email text, college text, paid text default null) returns text language sql as $$
  select pg_temp.err(format('select public.coordinator_assign_reviewer(%L, %L, null, %L, null, %L, %L, %L, %L, false)',
                            doc, rubric, '2099-01-01', name, email, college, paid));
$$;

-- ── assignReviewer ───────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_assign_reviewer('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001',
  null, null, 'ba000000-0000-0000-0000-000000000011', null, null, null, null, false) $$, '42501', null, 'assign: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('ba000000-0000-0000-0000-000000000002');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011'),
  'FORBIDDEN: Another college manages this book.', 'assign: another college is refused');

select pg_temp.sign_in('ba000000-0000-0000-0000-000000000001');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011'),
  'CONFLICT: Accept the submission first.', 'assign: the book must be accepted');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011'),
  'CONFLICT: This cycle is closed.', 'assign: not on a closed cycle');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000003-0000-0000-0000-000000000003', 'ba000000-0000-0000-0000-000000000011'),
  'NOT_FOUND: This book does not use this rubric.', 'assign: a rubric of the book');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011',
  pages => '{https://oer.example.test/other}'),
  'VALIDATION: Choose at least one page of this book. (pages)', 'assign: pages of the book');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011',
  due => current_date - 1),
  'VALIDATION: Choose today or a later date. (dueAt)', 'assign: the due date is today or later');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000099'),
  'NOT_FOUND: Person not found.', 'assign: an unknown person is not found');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000016'),
  'VALIDATION: This person is not a reviewer. (reviewer)', 'assign: the person must be a reviewer');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000010'),
  'VALIDATION: Authors cannot review their own book. (reviewer)', 'assign: not the author');

select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011',
  pages => '{https://oer.example.test/as/2}'), 'no error', 'assign: a reviewer of the college, for some pages');
select is(pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011')
          - 'id' - 'assignedAt' - 'docId' - 'reviewer' - 'progress' - 'returnCount' - 'creditId',
  jsonb_build_object('rubricId', 'a0000001-0000-0000-0000-000000000001', 'pages', jsonb_build_array('https://oer.example.test/as/2'),
    'dueAt', '2099-01-01', 'compensation', null, 'state', 'awaiting_acceptance', 'acceptedAt', null, 'startedAt', null,
    'submittedAt', null, 'releasedAt', null, 'endedAt', null, 'declineNote', null, 'returnNote', null, 'reviewId', null),
  'assign: waits for the reviewer, with the pages and due date');
select is(pg_temp.events('aa000000-0000-0000-0000-000000000001', 'reviewer_assigned'), 1::bigint, 'assign: recorded in the history');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000011'),
  'no error', 'assign: the same reviewer can take another rubric of the book');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011'),
  'CONFLICT: This person already has, or had, a review for this rubric.', 'assign: not the same rubric twice');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000012'),
  'CONFLICT: This person already has, or had, a review for this rubric.', 'assign: an old whole-book assignment counts');

select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000015', 'unpaid'),
  'no error', 'assign: someone who declined on the old page can be asked again');

-- Another college: who pays, and the home college's approval.
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000014'),
  'VALIDATION: Choose who pays. (paidBy)', 'assign: a reviewer of another college needs a payer');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000014', 'home_institution'),
  'VALIDATION: Confirm that the home institution approved. (homeApprovalConfirmed)', 'assign: the home college''s approval is confirmed');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000014', 'home_institution', true),
  'no error', 'assign: a reviewer of another college, paid and approved');
select is(pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000014') #>> '{compensation,homeApproval,confirmedByName}',
  'Ana Coord', 'assign: the approval keeps who confirmed it');
select is(pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000014') ->> 'creditId',
  'ca000000-0000-0000-0000-000000000002', 'assign: the work counts for the reviewer''s college');

-- Someone without an account.
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'X', 'as-r1@example.test', null, 'unpaid'),
  'VALIDATION: This person already has an account. Choose them from the list. (email)', 'invite: not an email with an account');
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', ' ', 'new@example.test', null, 'unpaid'),
  'VALIDATION: Enter a name. (name)', 'invite: a name');
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'New', 'not-an-email', null, 'unpaid'),
  'VALIDATION: Enter a valid email. (email)', 'invite: a valid email');
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'New', 'new@example.test', null),
  'VALIDATION: Choose who pays. (paidBy)', 'invite: an unknown college needs a payer');
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'New', 'new@example.test', 'ca000000-0000-0000-0000-000000000099'),
  'VALIDATION: Choose a college from the list. (institutionId)', 'invite: a college that exists');
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', ' New Person ', ' New@Example.test ', null, 'unpaid'),
  'no error', 'invite: someone without an account');
select is(pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'new@example.test') -> 'reviewer',
  '{"name": "New Person", "email": "new@example.test", "userId": null, "institutionId": null}'::jsonb, 'invite: the name and email are kept');
select is(pg_temp.invite('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'New', 'NEW@example.test', null, 'unpaid'),
  'CONFLICT: This person already has, or had, a review for this rubric.', 'invite: not the same email twice');

-- ── removeReviewer ───────────────────────────────────────────

select is(pg_temp.err(format('select public.coordinator_remove_reviewer(%L)',
  pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000011') ->> 'id')),
  'no error', 'remove: someone who has not started');
select is(pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000011') ->> 'state',
  'removed', 'remove: the work shows as removed');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000011'),
  'no error', 'remove: someone removed before starting can be assigned again');
select is(pg_temp.err($$ select public.coordinator_remove_reviewer('9a000000-0000-0000-0000-000000000003') $$),
  'CONFLICT: This reviewer has started. Reassign the work instead.', 'remove: not once the reviewer has started');
select is(pg_temp.err($$ select public.coordinator_remove_reviewer('9a000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001') $$),
  'no error', 'remove: one rubric of an old whole-book assignment');
select is(array[pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000012') ->> 'state',
                pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000012') ->> 'state'],
  array['removed', 'awaiting_acceptance'], 'remove: the old assignment''s other rubric stays');
select is(pg_temp.events('aa000000-0000-0000-0000-000000000001', 'reviewer_removed'), 2::bigint, 'remove: recorded in the history');

-- ── reassign ─────────────────────────────────────────────────

select is(pg_temp.err($$ select public.coordinator_reassign('9a000000-0000-0000-0000-000000000003', 'ba000000-0000-0000-0000-000000000012', null, null, null, null, false) $$),
  'no error', 'reassign: unfinished work to another reviewer');
select is(array[pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000013') ->> 'state',
                pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000012') ->> 'state'],
  array['removed', 'awaiting_acceptance'], 'reassign: the old reviewer is removed and the new one asked');
select is((select jsonb_build_object('pages', a -> 'pages', 'dueAt', a -> 'dueAt')
             from (select pg_temp.entry('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000012') a) x),
  '{"pages": ["https://oer.example.test/as/2"], "dueAt": "2099-02-01"}'::jsonb, 'reassign: same pages and due date');
select is(pg_temp.details('aa000000-0000-0000-0000-000000000001', 'reviewer_reassigned'),
  '{"to": "Ria Two", "from": "Ria Three", "field": "reviewer"}'::jsonb, 'reassign: recorded with both names');
select is(pg_temp.assign('aa000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000013'),
  'CONFLICT: This person already has, or had, a review for this rubric.', 'reassign: the old reviewer''s draft cannot be replaced');
select is(pg_temp.err($$ select public.coordinator_reassign('9a000000-0000-0000-0000-000000000012', 'ba000000-0000-0000-0000-000000000013', null, null, null, null, false) $$),
  'CONFLICT: Only unfinished work can be reassigned.', 'reassign: not submitted work');

-- ── closeCycle ───────────────────────────────────────────────

select is(pg_temp.err($$ select public.coordinator_close_cycle('aa000000-0000-0000-0000-000000000004', false) $$),
  'CONFLICT: Some work is not finished. ({"assignments": 1, "submittedReviews": 1})', 'close: says what would be cancelled');
select is(pg_temp.err($$ select public.coordinator_close_cycle('aa000000-0000-0000-0000-000000000004', true) $$),
  'no error', 'close: cancels unfinished work when asked');
select is(array[pg_temp.entry('aa000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001', 'ba000000-0000-0000-0000-000000000011') ->> 'state',
                pg_temp.entry('aa000000-0000-0000-0000-000000000004', 'a0000002-0000-0000-0000-000000000002', 'ba000000-0000-0000-0000-000000000012') ->> 'state'],
  array['released', 'cancelled'], 'close: released work stays released');
select is(array[pg_temp.events('aa000000-0000-0000-0000-000000000004', 'assignment_cancelled'), pg_temp.events('aa000000-0000-0000-0000-000000000004', 'cycle_closed')],
  array[1::bigint, 1::bigint], 'close: recorded in the history');
select is(pg_temp.err($$ select public.coordinator_close_cycle('aa000000-0000-0000-0000-000000000004', true) $$),
  'CONFLICT: This cycle is closed.', 'close: once only');

select * from finish();
rollback;
