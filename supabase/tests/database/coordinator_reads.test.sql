-- Coordinator API, step 3: the remaining reads.
--   coordinator_book_history(book)         getHistory
--   coordinator_reviewer_search(book)      searchReviewers
--   coordinator_home_reviewer_work(college) listHomeReviewerWork
-- Each returns one college's data for the views in lib/coordinator/views.ts,
-- plus what that read needs. Clients can call them directly, so the raw
-- answer is checked: workload as totals, other colleges' work without detail.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- Books here are sent to their author's college, as the submission form does.
alter table public.documents alter column submission_scope set default '{organization}';

-- ── Fixtures ─────────────────────────────────────────────────
-- Alpha and Beta are in one district; Gamma is in none.
-- Rubric A = Accessibility, C = Copy Editing.

insert into public.districts (id, name) values
  ('d2000000-0000-0000-0000-000000000001', 'Read District');

insert into public.institutions (id, name, district_id) values
  ('c2000000-0000-0000-0000-000000000001', 'Read Alpha', 'd2000000-0000-0000-0000-000000000001'),
  ('c2000000-0000-0000-0000-000000000002', 'Read Beta',  'd2000000-0000-0000-0000-000000000001'),
  ('c2000000-0000-0000-0000-000000000003', 'Read Gamma', null);

insert into auth.users (id, email) values
  ('b2000000-0000-0000-0000-000000000001', 'read-coord-a@example.test'),
  ('b2000000-0000-0000-0000-000000000002', 'read-coord-b@example.test'),
  ('b2000000-0000-0000-0000-000000000003', 'read-district@example.test'),
  ('b2000000-0000-0000-0000-000000000004', 'read-outsider@example.test'),
  ('b2000000-0000-0000-0000-000000000010', 'read-author@example.test'),
  ('b2000000-0000-0000-0000-000000000011', 'read-ra1@example.test'),
  ('b2000000-0000-0000-0000-000000000012', 'read-ra2@example.test'),
  ('b2000000-0000-0000-0000-000000000013', 'read-rb1@example.test'),
  ('b2000000-0000-0000-0000-000000000014', 'read-rg1@example.test'),
  ('b2000000-0000-0000-0000-000000000020', 'read-author-b@example.test'),
  ('b2000000-0000-0000-0000-000000000021', 'read-author-g@example.test');

update public.users u set
  display_name = v.name, institution = v.college, roles = v.roles, reviewer_type = v.kind,
  primary_discipline = v.discipline, expertise_tags = v.tags, rubric_specializations = v.specs
from (values
  ('b2000000-0000-0000-0000-000000000001'::uuid, 'Ada Coord',   'Read Alpha', '{coordinator}'::text[], null, null, '{}'::text[], '{}'::text[]),
  ('b2000000-0000-0000-0000-000000000002'::uuid, 'Ben Coord',   'Read Beta',  '{coordinator}', null, null, '{}', '{}'),
  ('b2000000-0000-0000-0000-000000000003'::uuid, 'Dee District', null,        '{}', null, null, '{}', '{}'),
  ('b2000000-0000-0000-0000-000000000004'::uuid, 'Out Sider',   'Read Alpha', '{reviewer}', 'academic_peer', null, '{}', '{}'),
  -- The author is also a reviewer: search must leave them out of their own book.
  ('b2000000-0000-0000-0000-000000000010'::uuid, 'Al Author',   'Read Alpha', '{author,reviewer}', 'academic_peer', 'biology', '{}', '{}'),
  -- Specializations hold rubric ids; anything else is dropped.
  ('b2000000-0000-0000-0000-000000000011'::uuid, 'Rae A1',      'Read Alpha', '{reviewer}', 'academic_peer', 'biology', '{biology,Ecology}',
   '{a0000001-0000-0000-0000-000000000001,not-a-rubric,a0000009-0000-0000-0000-000000000099}'),
  -- Students are not a reviewer type in the contract.
  ('b2000000-0000-0000-0000-000000000012'::uuid, 'Rae A2',      'Read Alpha', '{reviewer}', 'student', '  ', null, null),
  ('b2000000-0000-0000-0000-000000000013'::uuid, 'Rae B1',      'Read Beta',  '{reviewer}', 'industry_expert', 'history', '{}', '{}'),
  ('b2000000-0000-0000-0000-000000000014'::uuid, 'Rae G1',      'Read Gamma', '{reviewer}', 'academic_peer', 'chemistry', '{}', '{}'),
  ('b2000000-0000-0000-0000-000000000020'::uuid, 'Bo Author',   'Read Beta',  '{author}', null, null, '{}', '{}'),
  ('b2000000-0000-0000-0000-000000000021'::uuid, 'Gil Author',  'Read Gamma', '{author}', null, null, '{}', '{}')
) as v(id, name, college, roles, kind, discipline, tags, specs)
where u.id = v.id;

insert into public.access_grants (user_id, district_id) values
  ('b2000000-0000-0000-0000-000000000003', 'd2000000-0000-0000-0000-000000000001');

insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, created_at) values
  ('a2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000010', 'Alpha Book', 'Al Author', 'biology', 'pdf', false, '2026-11-30 09:00+00'),
  ('a2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000020', 'Beta Book',  'Bo Author', 'history', 'pdf', false, '2026-12-01 09:00+00'),
  ('a2000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000021', 'Gamma Book', 'Gil Author', 'chemistry', 'pdf', false, '2026-12-02 09:00+00'),
  ('a2000000-0000-0000-0000-000000000004', 'b2000000-0000-0000-0000-000000000001', 'Ada Draft',  'Ada Coord', 'biology', 'pdf', true, '2026-12-03 09:00+00');

update public.documents set author_email = 'read-author-g@example.test'
 where id = 'a2000000-0000-0000-0000-000000000003';

insert into public.document_rubrics (document_id, rubric_id) values
  ('a2000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a2000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-000000000003', 'a0000002-0000-0000-0000-000000000002');

-- The college credited is the reviewer's college when assigned (set by trigger).
insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, accepted_at, removed_at, due_at, paid_by, home_approval_confirmed_at, home_approval_confirmed_by, created_at) values
  -- Rae A1: released on Alpha Book A; working on Beta Book A and Gamma Book C.
  ('92000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000011', 'b2000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-01 10:00+00', null, null, null, null, null, '2026-12-01 09:00+00'),
  ('92000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000011', 'b2000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 10:00+00', null, '2026-12-20', 'home_institution', '2026-12-02 11:00+00', 'b2000000-0000-0000-0000-000000000001', '2026-12-02 09:00+00'),
  ('92000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000011', 'b2000000-0000-0000-0000-000000000021', 'a0000002-0000-0000-0000-000000000002', null, null, '2026-12-18', 'unpaid', null, null, '2026-12-03 09:00+00'),
  -- Rae A2 was removed from Beta Book: not current, so not listed.
  ('92000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000012', 'b2000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001', null, '2026-12-04 09:00+00', null, 'unpaid', null, null, '2026-12-02 09:30+00'),
  -- Rae B1 (Beta) works on Gamma Book: credited to Beta, so not Alpha's.
  ('92000000-0000-0000-0000-000000000005', 'a2000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000013', 'b2000000-0000-0000-0000-000000000021', 'a0000002-0000-0000-0000-000000000002', '2026-12-03 10:00+00', null, '2026-12-15', 'managing_institution', null, null, '2026-12-03 09:30+00');

-- Rae A1's review on Alpha Book is released. Rae B1's Gamma review was returned with a note.
insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, coordinator_approval, coordinator_note, coordinator_decided_at, notes) values
  ('82000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000011', 'submitted', 'approved', null, '2026-12-05 09:00+00', null),
  ('82000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000003', 'a0000002-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000013', 'in_progress', 'changes_requested', 'SECRET return note', '2026-12-06 09:00+00', 'SECRET notes');

-- Rae G1 opened Alpha Book in the old console and rated one criterion, with no
-- assignment. Rae A1's Alpha review has a criterion she rated, then cleared.
insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, notes) values
  ('82000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000014', 'in_progress', 'SECRET g notes');
insert into public.review_scores (review_id, rubric_item_id, criterion_scores, score, created_at, updated_at) values
  ('82000000-0000-0000-0000-000000000003', '40fa4bd9-9289-4f30-a600-320d22c41cf1', '{exceeds}', null, '2026-12-04 10:00+00', '2026-12-04 10:00+00'),
  ('82000000-0000-0000-0000-000000000001', '13b858b9-f996-448b-a2e2-96664847a774', '{exceeds}', null, '2026-11-29 10:00+00', '2026-11-29 10:00+00');
insert into public.reviews (id, document_id, rubric_id, reviewer_id, status) values
  ('82000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000011', 'in_progress');
insert into public.review_scores (review_id, rubric_item_id, criterion_scores, score, created_at, updated_at) values
  ('82000000-0000-0000-0000-000000000004', '13b858b9-f996-448b-a2e2-96664847a774', '{}', null, '2026-12-01 10:00+00', '2026-12-01 10:00+00');

insert into public.reviewer_training (user_id, kind, rubric_id, completed_on) values
  ('b2000000-0000-0000-0000-000000000011', 'hub', null, '2026-10-01'),
  ('b2000000-0000-0000-0000-000000000011', 'rubric', 'a0000001-0000-0000-0000-000000000001', '2026-10-02'),
  ('b2000000-0000-0000-0000-000000000014', 'hub', null, '2026-10-03');

-- History of Alpha Book, one row of Beta Book, and a stored "received" row,
-- which the views make from the book itself.
insert into public.coordinator_events (id, document_id, assignment_id, rubric_id, actor_id, type, details, at) values
  ('e2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', null, null, 'b2000000-0000-0000-0000-000000000001', 'submission_accepted', null, '2026-12-01 08:00+00'),
  ('e2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'due_date_changed',
   '{"field": "dueAt", "from": "2026-12-10", "to": "2026-12-12"}', '2026-12-02 08:00+00'),
  ('e2000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000001', null, null, null, 'submission_received', null, '2026-11-30 09:00+00'),
  ('e2000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000002', null, null, 'b2000000-0000-0000-0000-000000000002', 'submission_accepted', null, '2026-12-01 08:00+00');

-- ── Helpers ──────────────────────────────────────────────────

create function pg_temp.err(q text) returns text language plpgsql as $$
declare m text; d text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail;
  return m || ': ' || coalesce(d, '');
end;
$$;

create temp table snap (who text primary key, body jsonb);
grant select, insert on snap to anon, authenticated;

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

-- ── getHistory ───────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_book_history('a2000000-0000-0000-0000-000000000001') $$, '42501', null,
  'history: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b2000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_book_history('a2000000-0000-0000-0000-000000000099') $$),
  'NOT_FOUND: Book not found.', 'history: an unknown book is not found');
select is(pg_temp.err($$ select public.coordinator_book_history('a2000000-0000-0000-0000-000000000004') $$),
  'NOT_FOUND: Book not found.', 'history: a draft is not found');
select is(pg_temp.err($$ select public.coordinator_book_history('a2000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: Another college manages this book.', 'history: another college''s book is refused');
insert into snap values ('history-a', public.coordinator_book_history('a2000000-0000-0000-0000-000000000001'));

select pg_temp.sign_in('b2000000-0000-0000-0000-000000000004');
select is(pg_temp.err($$ select public.coordinator_book_history('a2000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: Another college manages this book.', 'history: a reviewer without a grant is refused');

select pg_temp.sign_in('b2000000-0000-0000-0000-000000000003');
insert into snap values ('history-district', public.coordinator_book_history('a2000000-0000-0000-0000-000000000002'));

reset role;

select is((select body ->> 'institutionId' from snap where who = 'history-a'), 'c2000000-0000-0000-0000-000000000001',
  'history: returns the book''s college');
select is((select body -> 'data' -> 'docs' -> 0 ->> 'title' from snap where who = 'history-a'), 'Alpha Book',
  'history: includes the college''s books');
select is(
  (select jsonb_agg(e ->> 'type' order by e ->> 'at') from snap, jsonb_array_elements(body -> 'data' -> 'events') e where who = 'history-a'),
  '["submission_accepted", "due_date_changed"]',
  'history: this book''s records only, without the stored "received" row');
select is(
  (select e from snap, jsonb_array_elements(body -> 'data' -> 'events') e where who = 'history-a' and e ->> 'type' = 'due_date_changed'),
  jsonb_build_object(
    'id', 'e2000000-0000-0000-0000-000000000002', 'docId', 'a2000000-0000-0000-0000-000000000001',
    'at', '2026-12-02T08:00:00.000Z', 'actorName', 'Ada Coord', 'type', 'due_date_changed',
    'rubric', jsonb_build_object('id', 'a0000001-0000-0000-0000-000000000001', 'title', (select title from public.rubrics where id = 'a0000001-0000-0000-0000-000000000001')),
    'reviewerName', 'Rae A1',
    'change', jsonb_build_object('field', 'dueAt', 'from', '2026-12-10', 'to', '2026-12-12')),
  'history: a record in the contract''s shape');
select is(
  (select e -> 'rubric' is null or e -> 'rubric' = 'null' from snap, jsonb_array_elements(body -> 'data' -> 'events') e where who = 'history-a' and e ->> 'type' = 'submission_accepted'),
  true, 'history: a record about the book has no rubric');
select is(
  (select jsonb_agg(e ->> 'docId') from snap, jsonb_array_elements(body -> 'data' -> 'events') e where who = 'history-district'),
  '["a2000000-0000-0000-0000-000000000002"]', 'history: a district account reads a book in its district');

-- ── searchReviewers ──────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_reviewer_search('a2000000-0000-0000-0000-000000000001') $$, '42501', null,
  'search: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b2000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_reviewer_search('a2000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: Another college manages this book.', 'search: another college''s book is refused');
select is(pg_temp.err($$ select public.coordinator_reviewer_search('a2000000-0000-0000-0000-000000000099') $$),
  'NOT_FOUND: Book not found.', 'search: an unknown book is not found');

select pg_temp.sign_in('b2000000-0000-0000-0000-000000000001');
insert into snap values ('search-a', public.coordinator_reviewer_search('a2000000-0000-0000-0000-000000000001'));

reset role;

select is(
  (select jsonb_agg(u ->> 'name' order by u ->> 'name') from snap, jsonb_array_elements(body -> 'data' -> 'users') u
    where who = 'search-a' and u -> 'roles' ? 'reviewer' and u ->> 'email' like 'read-%'),
  '["Al Author", "Out Sider", "Rae A1", "Rae A2", "Rae B1", "Rae G1"]',
  'search: reviewers at every college, once each (the views leave out the author)');
select is(
  (select count(*) from snap, jsonb_array_elements(body -> 'data' -> 'users') u where who = 'search-a')::int,
  (select count(distinct u ->> 'id') from snap, jsonb_array_elements(body -> 'data' -> 'users') u where who = 'search-a')::int,
  'search: no one is listed twice');
select is(
  (select u - 'id' - 'institutionId' from snap, jsonb_array_elements(body -> 'data' -> 'users') u where who = 'search-a' and u ->> 'name' = 'Rae A1'),
  '{"name": "Rae A1", "email": "read-ra1@example.test", "roles": ["reviewer"], "reviewerType": "academic_peer",
    "discipline": "biology", "expertise": ["biology", "Ecology"], "specializations": ["a0000001-0000-0000-0000-000000000001"]}',
  'search: the reviewer profile, with only real rubric ids as specializations');
select is(
  (select jsonb_build_array(u -> 'reviewerType', u -> 'discipline', u -> 'expertise') from snap, jsonb_array_elements(body -> 'data' -> 'users') u
    where who = 'search-a' and u ->> 'name' = 'Rae A2'),
  '[null, null, []]', 'search: a student, a blank discipline and no tags read as empty');
select is(
  (select w from snap, jsonb_array_elements(body -> 'data' -> 'workload') w
    where who = 'search-a' and w ->> 'userId' = 'b2000000-0000-0000-0000-000000000011'),
  '{"userId": "b2000000-0000-0000-0000-000000000011", "activeCount": 2, "nextDueAt": "2026-12-18",
    "completed": [{"rubricId": "a0000001-0000-0000-0000-000000000001", "count": 1}]}',
  'search: Rae A1''s workload at every college, as totals');
select is(
  (select count(*) from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'search-a' and a ->> 'docId' <> 'a2000000-0000-0000-0000-000000000001')::int,
  0, 'search: no single piece of work at other colleges');
select is(
  (select jsonb_agg(t ->> 'reviewerId' order by t ->> 'reviewerId', t ->> 'rubricId') from snap, jsonb_array_elements(body -> 'data' -> 'training') t where who = 'search-a'),
  '["b2000000-0000-0000-0000-000000000011", "b2000000-0000-0000-0000-000000000011", "b2000000-0000-0000-0000-000000000014"]',
  'search: training of reviewers at every college');
select is((select position('SECRET' in body::text) from snap where who = 'search-a'), 0,
  'search: no review text, notes or return notes');

-- ── listHomeReviewerWork ─────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_home_reviewer_work(null) $$, '42501', null,
  'home work: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b2000000-0000-0000-0000-000000000004');
select is(pg_temp.err($$ select public.coordinator_home_reviewer_work(null) $$),
  'FORBIDDEN: You do not have coordinator access.', 'home work: a reviewer without a grant is refused');

select pg_temp.sign_in('b2000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_home_reviewer_work('c2000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: You do not have access to this college.', 'home work: another college''s coordinator is refused');

select pg_temp.sign_in('b2000000-0000-0000-0000-000000000001');
insert into snap values ('home-a', public.coordinator_home_reviewer_work(null));

select pg_temp.sign_in('b2000000-0000-0000-0000-000000000003');
insert into snap values ('home-district', public.coordinator_home_reviewer_work(null));

reset role;

select is((select body ->> 'institutionId' from snap where who = 'home-a'), 'c2000000-0000-0000-0000-000000000001',
  'home work: the caller''s own college by default');
select is((select body ->> 'institutionId' from snap where who = 'home-district'), 'c2000000-0000-0000-0000-000000000001',
  'home work: a district account gets the first college by name');
select is(
  (select jsonb_agg(a ->> 'id' order by a ->> 'id') from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'home-a' and a ->> 'docId' <> 'a2000000-0000-0000-0000-000000000001'),
  '["92000000-0000-0000-0000-000000000002", "92000000-0000-0000-0000-000000000003"]',
  'home work: current work credited to Alpha at other colleges, not the removed one');
select is(
  (select a - 'id' - 'docId' - 'assignedAt' from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'home-a' and a ->> 'id' = '92000000-0000-0000-0000-000000000002'),
  '{"rubricId": "a0000001-0000-0000-0000-000000000001", "pages": null, "dueAt": null,
    "reviewer": {"userId": "b2000000-0000-0000-0000-000000000011", "name": "Rae A1", "email": "read-ra1@example.test", "institutionId": "c2000000-0000-0000-0000-000000000001"},
    "creditId": "c2000000-0000-0000-0000-000000000001",
    "compensation": {"paidBy": "home_institution", "homeApproval": {"confirmedAt": "2026-12-02T11:00:00.000Z", "confirmedByName": "Ada Coord"}},
    "state": "in_progress", "acceptedAt": null, "startedAt": null, "submittedAt": null, "releasedAt": null, "endedAt": null,
    "declineNote": null, "returnCount": 0, "returnNote": null, "reviewId": null, "progress": null}',
  'home work: the reviewer, pay and dates the contract shows, nothing more');
select is(
  (select jsonb_agg(d order by d ->> 'title') from snap, jsonb_array_elements(body -> 'data' -> 'docs') d
    where who = 'home-a' and d ->> 'managingId' <> 'c2000000-0000-0000-0000-000000000001'),
  '[{"id": "a2000000-0000-0000-0000-000000000002", "title": "Beta Book", "managingId": "c2000000-0000-0000-0000-000000000002"},
    {"id": "a2000000-0000-0000-0000-000000000003", "title": "Gamma Book", "managingId": "c2000000-0000-0000-0000-000000000003"}]',
  'home work: other colleges'' books with their title and college only');
select is(
  (select count(*) from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'home-a' and a -> 'reviewer' ->> 'userId' = 'b2000000-0000-0000-0000-000000000013')::int,
  0, 'home work: another college''s reviewer at the same book is not included');
select is((select position('SECRET' in body::text) from snap where who = 'home-a'), 0,
  'home work: no review text, notes or return notes');

-- ── Old data, read right ─────────────────────────────────────

select is(public.coordinator_pages('OLI Torus', 'https://t.example.test/1', '["https://t.example.test/2"]'), '[]'::jsonb,
  'pages: an OLI Torus book is assigned whole, whatever screenshots it has');
select is(public.coordinator_pages('OpenStax', 'https://o.example.test/m',
    '[{"url": null}, {"url": "https://o.example.test/m"}, "https://o.example.test/a", {"url": "https://o.example.test/a"}, {"x": 1}, 5, " "]'),
  '[{"url": "https://o.example.test/m", "title": null}, {"url": "https://o.example.test/a", "title": null}]',
  'pages: entries without a link are skipped, and each link appears once');
select is(
  (select a -> 'progress' ->> 'criteriaRated' from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'history-a' and a ->> 'id' = '92000000-0000-0000-0000-000000000001'),
  '0', 'progress: a criterion whose latest save is empty is not rated');
select is(
  (select jsonb_build_object('state', a ->> 'state', 'reviewer', a -> 'reviewer' ->> 'name', 'reviewId', a -> 'reviewId', 'rated', a -> 'progress' -> 'criteriaRated')
     from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'history-a' and a -> 'reviewer' ->> 'userId' = 'b2000000-0000-0000-0000-000000000014'
      and a ->> 'docId' = 'a2000000-0000-0000-0000-000000000001' and a ->> 'rubricId' = 'a0000002-0000-0000-0000-000000000002'),
  '{"state": "in_progress", "reviewer": "Rae G1", "reviewId": null, "rated": 1}',
  'work begun without an assignment is shown, with no review id before it is submitted');
select is(
  (select a ->> 'returnCount' from jsonb_array_elements(public.coordinator_assignments_json(array['a2000000-0000-0000-0000-000000000003'::uuid])) a
    where a ->> 'id' = '92000000-0000-0000-0000-000000000005'),
  '1', 'a review returned on the old screen counts as returned once');
update public.reviews set overall_comment = 'SECRET general' where id = '82000000-0000-0000-0000-000000000003';
select is(
  (select a -> 'progress' ->> 'lastActivityAt' from jsonb_array_elements(public.coordinator_assignments_json(array['a2000000-0000-0000-0000-000000000001'::uuid])) a
    where a -> 'reviewer' ->> 'userId' = 'b2000000-0000-0000-0000-000000000014' and a ->> 'rubricId' = 'a0000002-0000-0000-0000-000000000002'),
  public.coordinator_iso(now()), 'progress: saving only the general comments counts as activity');

-- ── Who may call ─────────────────────────────────────────────

select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'coordinator\_%'
      and has_function_privilege('authenticated', p.oid, 'execute')),
  array['coordinator_accept_document', 'coordinator_accept_submission', 'coordinator_approve_review',
        'coordinator_assign_reviewer', 'coordinator_book_history', 'coordinator_close_cycle',
        'coordinator_dashboard_snapshot', 'coordinator_decline_document', 'coordinator_district_overview',
        'coordinator_grant_access', 'coordinator_home_reviewer_work', 'coordinator_log_contact',
        'coordinator_my_assignments', 'coordinator_reassign', 'coordinator_record_training',
        'coordinator_register_submission', 'coordinator_remove_reviewer', 'coordinator_return_review',
        'coordinator_reviewer_search', 'coordinator_revoke_access', 'coordinator_set_due_date',
        'coordinator_update_submission'],
  'signed-in users can call the API functions and no helper');
select is(
  (select count(*) from pg_proc p
    where p.proname in ('coordinator_book_history', 'coordinator_reviewer_search', 'coordinator_home_reviewer_work')
      and p.prosecdef and 'search_path=""' = any (p.proconfig))::int,
  3, 'the new reads run as owner with an empty search path');
select is(
  (select count(*) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'coordinator\_%'
      and has_function_privilege('anon', p.oid, 'execute'))::int,
  0, 'signed-out users can call none of them');

select * from finish();
rollback;
